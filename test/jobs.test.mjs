import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JobManager } from '../src/jobs.mjs'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

describe('file de jobs', () => {
  it('sérialise les générations : jamais plus de AI_MAX_CONCURRENT_JOBS à la fois', async () => {
    let running = 0
    let maxRunning = 0
    const done = []
    const manager = new JobManager({
      maxConcurrent: 1,
      timeoutMs: 10_000,
      run: async (job) => {
        running += 1
        maxRunning = Math.max(maxRunning, running)
        await sleep(30)
        running -= 1
        done.push(job.job_id)
        return { outputs: [{ index: 0, path: `out/${job.job_id}.png`, seed: 1 }] }
      },
    })
    manager.submit({ model_id: 'A', workflow_id: 'w', params: {}, images_total: 1 })
    manager.submit({ model_id: 'B', workflow_id: 'w', params: {}, images_total: 1 })
    manager.submit({ model_id: 'C', workflow_id: 'w', params: {}, images_total: 1 })
    const deadline = Date.now() + 5_000
    while (done.length < 3 && Date.now() < deadline) await sleep(20)
    assert.equal(done.length, 3)
    assert.equal(maxRunning, 1)
  })

  it('annule un job encore en file sans le lancer', async () => {
    const started = []
    const manager = new JobManager({
      maxConcurrent: 1,
      timeoutMs: 5_000,
      run: async (job) => {
        started.push(job.job_id)
        await sleep(50)
        return { outputs: [] }
      },
    })
    const first = manager.submit({ model_id: 'A', workflow_id: 'w', params: {}, images_total: 1 })
    const second = manager.submit({ model_id: 'B', workflow_id: 'w', params: {}, images_total: 1 })
    const result = await manager.cancel(second.job_id)
    assert.equal(result.cancelled, true)
    assert.equal(manager.get(second.job_id).status, 'cancelled')
    await sleep(80)
    assert.deepEqual(started, [first.job_id])
  })

  it('un job « running » au moment d’un crash est marqué échoué au redémarrage', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcp-jobs-'))
    const storePath = join(dir, 'jobs.json')
    const first = new JobManager({
      storePath,
      run: async () => ({ outputs: [] }),
    })
    // Simule un job laissé en cours par un arrêt brutal.
    first.jobs.set('job_x', {
      job_id: 'job_x', status: 'running', model_id: 'A', workflow_id: 'w',
      params: {}, images_total: 1, images_done: 0, progress: 0, prompt_id: null,
      outputs: [], error: null, created_at: '2026-01-01T00:00:00Z',
      started_at: '2026-01-01T00:00:01Z', finished_at: null, timeout_ms: 1000,
    })
    first._save()
    const second = new JobManager({ storePath, run: async () => ({ outputs: [] }) })
    const job = second.get('job_x')
    assert.equal(job.status, 'failed')
    assert.match(job.error, /arrêt du serveur/)
  })

  it('marque un timeout comme échec, pas comme annulation', async () => {
    const manager = new JobManager({
      maxConcurrent: 1,
      timeoutMs: 40,
      run: () => new Promise(() => {}), // ne se termine jamais
    })
    const job = manager.submit({ model_id: 'A', workflow_id: 'w', params: {}, images_total: 1 })
    await sleep(120)
    const after = manager.get(job.job_id)
    assert.equal(after.status, 'failed')
    assert.match(after.error, /Délai dépassé/)
  })
})
