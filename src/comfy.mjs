/**
 * Minimal ComfyUI HTTP client (no WebSocket, no dependency).
 *
 * Progress and results are read from /history and /queue by polling; the
 * gateway never assumes that a submission succeeded without a prompt_id.
 */

export class ComfyError extends Error {
  constructor(message, { status = null, body = null } = {}) {
    super(message)
    this.name = 'ComfyError'
    this.status = status
    this.body = body
  }
}

async function request(fetchImpl, url, { method = 'GET', body = null, timeoutMs = 15_000 } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, {
      method,
      signal: controller.signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw new ComfyError(`ComfyUI ${method} ${url} -> HTTP ${response.status}`, { status: response.status, body: text.slice(0, 2_000) })
    }
    if (response.status === 204) return null
    const contentType = response.headers.get('content-type') ?? ''
    return contentType.includes('application/json') ? response.json() : response.arrayBuffer()
  } finally {
    clearTimeout(timer)
  }
}

export function createComfyClient(comfyConfig, { fetchImpl = globalThis.fetch } = {}) {
  const base = comfyConfig.baseUrl
  let objectInfoCache = null

  const url = (path) => `${base}${path}`

  return {
    baseUrl: base,

    /** Honest backend state: reachable or not, version, queue, memory. */
    async status({ timeoutMs = 2_500 } = {}) {
      const out = {
        reachable: false,
        base_url: base,
        host: comfyConfig.host,
        port: comfyConfig.port,
        version: null,
        devices: [],
        queue: { running: 0, pending: 0 },
        error: null,
      }
      try {
        const stats = await request(fetchImpl, url('/system_stats'), { timeoutMs })
        out.reachable = true
        out.version = stats?.system?.comfyui_version ?? null
        out.devices = (stats?.devices ?? []).map((d) => ({
          name: d.name,
          type: d.type,
          vram_total_mib: d.vram_total ? Math.round(d.vram_total / 1024 / 1024) : null,
          vram_free_mib: d.vram_free ? Math.round(d.vram_free / 1024 / 1024) : null,
        }))
        try {
          const queue = await request(fetchImpl, url('/queue'), { timeoutMs })
          out.queue = {
            running: (queue?.queue_running ?? []).length,
            pending: (queue?.queue_pending ?? []).length,
          }
        } catch {
          // Queue is optional; a reachable ComfyUI without it is still reported.
        }
      } catch (err) {
        out.error = err instanceof Error ? err.message : String(err)
      }
      return out
    },

    /** Raw /object_info, cached for the life of the process unless forced. */
    async objectInfo({ force = false } = {}) {
      if (objectInfoCache && !force) return objectInfoCache
      objectInfoCache = await request(fetchImpl, url('/object_info'), { timeoutMs: 30_000 })
      return objectInfoCache
    },

    /** Model files actually installed in ComfyUI (from /object_info). */
    async inventory({ force = false } = {}) {
      let info
      try {
        info = await this.objectInfo({ force })
      } catch {
        return null
      }
      const enumOf = (node, input) => {
        const spec = info?.[node]?.input?.required?.[input]
        return Array.isArray(spec?.[0]) ? spec[0] : []
      }
      return {
        checkpoints: enumOf('CheckpointLoaderSimple', 'ckpt_name'),
        // Les GGUF passent par UnetLoaderGGUF (ComfyUI-GGUF), pas par UNETLoader.
        unets: [...new Set([
          ...enumOf('UNETLoader', 'unet_name'),
          ...enumOf('UnetLoaderGGUF', 'unet_name'),
        ])],
        clips: enumOf('CLIPLoader', 'clip_name'),
        vaes: enumOf('VAELoader', 'vae_name'),
        loras: enumOf('LoraLoader', 'lora_name'),
      }
    },

    /** Queue a prompt. Returns the prompt_id ComfyUI assigned. */
    async submit(prompt, clientId) {
      const answer = await request(fetchImpl, url('/prompt'), {
        method: 'POST',
        body: { prompt, client_id: clientId },
        timeoutMs: 30_000,
      })
      if (!answer?.prompt_id) {
        throw new ComfyError('ComfyUI a accepté la requête sans prompt_id.', { body: JSON.stringify(answer).slice(0, 2_000) })
      }
      if (answer.node_errors && Object.keys(answer.node_errors).length > 0) {
        throw new ComfyError('ComfyUI a signalé des erreurs de nœuds.', { body: JSON.stringify(answer.node_errors).slice(0, 4_000) })
      }
      return { prompt_id: answer.prompt_id, number: answer.number ?? null }
    },

    async history(promptId) {
      return request(fetchImpl, url(`/history/${encodeURIComponent(promptId)}`), { timeoutMs: 15_000 })
    },

    async queue() {
      return request(fetchImpl, url('/queue'), { timeoutMs: 15_000 })
    },

    async interrupt() {
      return request(fetchImpl, url('/interrupt'), { method: 'POST', timeoutMs: 10_000 })
    },

    async deleteQueued(promptId) {
      return request(fetchImpl, url('/queue'), { method: 'POST', body: { delete: [promptId] }, timeoutMs: 10_000 })
    },

    /** Ask ComfyUI to release models/memory (supported since 2024). */
    async free({ unloadModels = true, freeMemory = true } = {}) {
      return request(fetchImpl, url('/free'), {
        method: 'POST',
        body: { unload_models: unloadModels, free_memory: freeMemory },
        timeoutMs: 15_000,
      })
    },

    /** Fetch one produced image (constrained to ComfyUI's own output listing). */
    async view({ filename, subfolder = '', type = 'output' }) {
      const query = new URLSearchParams({ filename, subfolder, type })
      const buffer = await request(fetchImpl, url(`/view?${query.toString()}`), { timeoutMs: 60_000 })
      return Buffer.from(buffer)
    },
  }
}
