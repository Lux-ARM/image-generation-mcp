/**
 * Job manager: an in-memory queue persisted to a JSON file, one GPU job at a
 * time by default.
 *
 * The runner is injected (generation.mjs); this module owns states,
 * serialization, timeout, cancellation and history, so no ghost job survives a
 * crash of a single run.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const KEEP_JOBS = 100

export function newJobId() {
  return `job_${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}_${randomUUID().slice(0, 8)}`
}

export class JobManager {
  /**
   * @param {object} options
   * @param {string|null} options.storePath   JSON persistence file (optional)
   * @param {number} options.maxConcurrent
   * @param {number} options.timeoutMs
   * @param {(job: object, ctx: object) => Promise<object>} options.run
   * @param {(level: string, message: string, data?: object) => void} options.log
   */
  constructor({ storePath = null, maxConcurrent = 1, timeoutMs = 600_000, run, log = () => {} }) {
    this.storePath = storePath
    this.maxConcurrent = Math.max(1, maxConcurrent)
    this.timeoutMs = timeoutMs
    this.run = run
    this.log = log
    this.jobs = new Map()
    this.controllers = new Map()
    this.runningCount = 0
    this._load()
  }

  _load() {
    if (!this.storePath || !existsSync(this.storePath)) return
    try {
      const data = JSON.parse(readFileSync(this.storePath, 'utf8'))
      for (const job of data.jobs ?? []) {
        // A job that was running when the process died is not running now.
        if (job.status === 'running' || job.status === 'queued') {
          job.status = 'failed'
          job.error = 'Interrompu par un arrêt du serveur MCP.'
          job.finished_at = job.finished_at ?? new Date().toISOString()
        }
        this.jobs.set(job.job_id, job)
      }
    } catch (err) {
      this.log('warn', 'Historique des jobs illisible, reparti à vide.', { error: String(err) })
    }
  }

  _save() {
    if (!this.storePath) return
    const jobs = [...this.jobs.values()].slice(-KEEP_JOBS)
    mkdirSync(dirname(this.storePath), { recursive: true })
    const tmp = join(dirname(this.storePath), `.jobs-${process.pid}.tmp`)
    writeFileSync(tmp, JSON.stringify({ version: 1, jobs }, null, 2), 'utf8')
    renameSync(tmp, this.storePath)
  }

  submit({ model_id, workflow_id, params, images_total = 1, timeout_ms = null }) {
    const job = {
      job_id: newJobId(),
      status: 'queued',
      model_id,
      workflow_id,
      params,
      images_total,
      images_done: 0,
      progress: 0,
      prompt_id: null,
      outputs: [],
      error: null,
      created_at: new Date().toISOString(),
      started_at: null,
      finished_at: null,
      timeout_ms: timeout_ms ?? this.timeoutMs,
    }
    this.jobs.set(job.job_id, job)
    this._save()
    this._pump()
    return this.get(job.job_id)
  }

  get(jobId) {
    const job = this.jobs.get(jobId)
    return job ? structuredClone(job) : null
  }

  list({ status = null, limit = 20 } = {}) {
    return [...this.jobs.values()]
      .filter((j) => !status || j.status === status)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, Math.min(Math.max(limit, 1), KEEP_JOBS))
      .map((j) => ({
        job_id: j.job_id,
        status: j.status,
        model_id: j.model_id,
        workflow_id: j.workflow_id,
        images_total: j.images_total,
        images_done: j.images_done,
        progress: j.progress,
        created_at: j.created_at,
        finished_at: j.finished_at,
        error: j.error,
      }))
  }

  async cancel(jobId) {
    const job = this.jobs.get(jobId)
    if (!job) return { cancelled: false, reason: 'job inconnu' }
    if (job.status === 'queued') {
      job.status = 'cancelled'
      job.finished_at = new Date().toISOString()
      this._save()
      return { cancelled: true, state: 'queued' }
    }
    if (job.status !== 'running') return { cancelled: false, reason: `job déjà ${job.status}` }
    const controller = this.controllers.get(jobId)
    controller?.abort()
    return { cancelled: true, state: 'running', note: 'interruption demandée à ComfyUI' }
  }

  _patch(jobId, patch) {
    const job = this.jobs.get(jobId)
    if (!job) return
    Object.assign(job, patch)
    this._save()
  }

  _pump() {
    while (this.runningCount < this.maxConcurrent) {
      const next = [...this.jobs.values()]
        .filter((j) => j.status === 'queued')
        .sort((a, b) => a.created_at.localeCompare(b.created_at))[0]
      if (!next) return
      void this._runJob(next)
    }
  }

  async _runJob(job) {
    this.runningCount += 1
    const controller = new AbortController()
    this.controllers.set(job.job_id, controller)
    this._patch(job.job_id, { status: 'running', started_at: new Date().toISOString() })

    let timer = null
    let timedOut = false
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        controller.abort()
        reject(new Error(`Délai dépassé (${job.timeout_ms} ms).`))
      }, job.timeout_ms)
    })

    try {
      const result = await Promise.race([
        this.run(this.get(job.job_id), {
          signal: controller.signal,
          setPromptId: (promptId) => this._patch(job.job_id, { prompt_id: promptId }),
          onProgress: ({ images_done = 0, images_total = job.images_total } = {}) => {
            this._patch(job.job_id, {
              images_done,
              images_total,
              progress: images_total > 0 ? Math.round((images_done / images_total) * 100) / 100 : 0,
            })
          },
        }),
        timeout,
      ])
      this._patch(job.job_id, {
        status: 'completed',
        outputs: result?.outputs ?? [],
        images_done: result?.outputs?.length ?? this.jobs.get(job.job_id).images_done,
        progress: 1,
        finished_at: new Date().toISOString(),
      })
    } catch (err) {
      const aborted = controller.signal.aborted
      this._patch(job.job_id, {
        status: aborted && !timedOut ? 'cancelled' : 'failed',
        error: timedOut
          ? `Délai dépassé (${job.timeout_ms} ms).`
          : aborted ? 'Annulé.' : (err instanceof Error ? err.message : String(err)),
        finished_at: new Date().toISOString(),
      })
      this.log('warn', `Job ${job.job_id} ${aborted && !timedOut ? 'annulé' : 'échoué'}`, { error: String(err) })
    } finally {
      if (timer) clearTimeout(timer)
      this.controllers.delete(job.job_id)
      this.runningCount -= 1
      this._pump()
    }
  }
}
