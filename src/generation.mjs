/**
 * Generation runner + output manager.
 *
 * One image per ComfyUI prompt: a multi-image request becomes N sequential
 * prompts with explicit seeds, so each produced file has a real seed in its
 * metadata ("fixed" reuses the same seed for every image).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveWithin, safeFileName } from './paths.mjs'
import { buildPrompt } from './workflows.mjs'
import { buildAdapterPrompt } from './engine.mjs'

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new Error('Annulé.'))
    }, { once: true })
  })
}

/** Seed used for image index `i` of a job (fixed = reproducible, vary = +i). */
export function seedFor(job, index) {
  const base = Number(job?.params?.seed ?? 0)
  return job?.params?.seed_strategy === 'fixed' ? base : base + index
}

async function waitForHistory(comfy, promptId, { signal, pollIntervalMs, timeoutMs }) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (signal.aborted) throw new Error('Annulé.')
    const history = await comfy.history(promptId)
    const entry = history?.[promptId]
    if (entry) {
      const status = entry.status ?? {}
      const messages = status.messages ?? []
      const failed = status.status_str === 'error'
        || messages.some((m) => Array.isArray(m) && m[0] === 'execution_error')
      if (failed) {
        const detail = messages.find((m) => Array.isArray(m) && m[0] === 'execution_error')?.[1]
        throw new Error(`ComfyUI a échoué : ${detail?.exception_message ?? status.status_str ?? 'erreur inconnue'}`)
      }
      return entry
    }
    await sleep(pollIntervalMs, signal)
  }
  throw new Error('Délai dépassé en attendant ComfyUI.')
}

function extractImages(entry, outputNode = null) {
  const outputs = entry?.outputs ?? {}
  const nodes = outputNode ? [outputNode] : Object.keys(outputs)
  const images = []
  for (const nodeId of nodes) {
    for (const img of outputs[nodeId]?.images ?? []) images.push(img)
  }
  return images
}

/**
 * @returns {(job: object, ctx: object) => Promise<{outputs: object[]}>}
 */
export function createGenerationRunner({ comfy, workflows, outputRoot, timeoutMs, pollIntervalMs, log = () => {} }) {
  return async function run(job, ctx) {
    const adapter = job.params.adapter ?? null
    const manifest = adapter ? null : workflows.find((w) => w.id === job.workflow_id)
    if (!adapter && !manifest) throw new Error(`Workflow inconnu : ${job.workflow_id}`)
    if (manifest?.error) throw new Error(`Workflow invalide : ${manifest.error}`)

    const outDir = resolveWithin(outputRoot, job.job_id, 'sortie de génération')
    mkdirSync(outDir, { recursive: true })
    const outputs = []
    const startedAt = Date.now()

    for (let i = 0; i < job.images_total; i += 1) {
      if (ctx.signal.aborted) throw new Error('Annulé.')
      const seed = seedFor(job, i)
      const { prompt, applied, warnings } = adapter
        ? {
            ...buildAdapterPrompt({
              adapter,
              components: job.params.components,
              params: { ...job.params.workflow_params, seed },
              defaults: job.params.defaults ?? {},
            }),
            warnings: [],
          }
        : buildPrompt(manifest, {
            modelFile: job.params.model_file,
            params: { ...job.params.workflow_params, seed, batch_size: 1 },
            jobId: `${job.job_id}_${i}`,
          })
      for (const warning of warnings) log('warn', warning, { job_id: job.job_id })

      const { prompt_id: promptId } = await comfy.submit(prompt, `mcp_${job.job_id}`)
      ctx.setPromptId(promptId)
      try {
        const entry = await waitForHistory(comfy, promptId, {
          signal: ctx.signal,
          pollIntervalMs,
          timeoutMs: Math.max(1_000, timeoutMs - (Date.now() - startedAt)),
        })
        const images = extractImages(entry, manifest?.output_node ?? null)
        if (images.length === 0) throw new Error('ComfyUI a terminé sans produire d\'image.')
        for (const img of images) {
          const buffer = await comfy.view(img)
          const filename = `${String(outputs.length + 1).padStart(2, '0')}_${safeFileName(img.filename, 'image.png')}`
          const path = resolveWithin(outputRoot, join(job.job_id, filename), 'image générée')
          writeFileSync(path, buffer)
          outputs.push({
            index: outputs.length,
            filename,
            path,
            seed,
            subfolder: img.subfolder ?? '',
            model_id: job.model_id,
            workflow_id: job.workflow_id,
            applied_params: applied,
            created_at: new Date().toISOString(),
          })
        }
        ctx.onProgress({ images_done: outputs.length, images_total: job.images_total })
      } finally {
        if (ctx.signal.aborted) {
          // Leave nothing running behind a cancelled MCP call.
          await comfy.interrupt().catch(() => {})
          await comfy.deleteQueued(promptId).catch(() => {})
        }
      }
    }

    const metadata = {
      job_id: job.job_id,
      model_id: job.model_id,
      workflow_id: job.workflow_id,
      params: job.params,
      images_total: job.images_total,
      images: outputs,
      duration_ms: Date.now() - startedAt,
      finished_at: new Date().toISOString(),
    }
    writeFileSync(join(outDir, 'job.json'), JSON.stringify(metadata, null, 2), 'utf8')
    return { outputs }
  }
}
