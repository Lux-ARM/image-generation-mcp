/**
 * MCP tools: discovery, AI-Lab intelligence, recommendation, generation jobs,
 * backend control and prompt enhancement.
 *
 * Every tool validates its input, stays inside configured roots and reports
 * uncertainty instead of asserting it away.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { resolveWithin } from './paths.mjs'
import { buildPrompt, validateManifest, workflowForModel } from './workflows.mjs'
import { buildAdapterPrompt } from './engine.mjs'
import { recommendModels } from './recommend.mjs'
import { nsfwIntelligence } from './catalog.mjs'
import { enhancePrompt } from './prompt.mjs'

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }

class ToolError extends Error {
  constructor(message, details = null) {
    super(message)
    this.name = 'ToolError'
    this.details = details
  }
}

function baseName(file) {
  const parts = String(file ?? '').split(/[\\/]/)
  return parts[parts.length - 1] || String(file ?? '')
}

function findModel(records, id) {
  if (!id) return null
  const wanted = baseName(id)
  return records.find((r) => r.model_id === id)
    ?? records.find((r) => r.comfy_name === wanted)
    ?? records.find((r) => r.model_id.toLowerCase() === String(id).toLowerCase())
    ?? null
}

function compactModel(record) {
  return {
    model_id: record.model_id,
    name: record.name,
    family: record.family,
    architecture: record.architecture,
    quantization: record.quantization,
    primary_weight: record.primary_weight ?? record.comfy_name,
    availability: record.availability,
    capabilities: record.capabilities,
    workflow_ids: record.workflow_ids,
    in_ai_lab: record.in_ai_lab,
    score: record.intelligence.score,
    rank: record.intelligence.rank,
    vram_max_mib: record.memory.vram_max_mib,
    ram_max_mib: record.memory.ram_max_mib,
    limits: record.limits,
  }
}

function modelParamsSchema(manifest) {
  return Object.fromEntries(Object.entries(manifest?.parameters ?? {}).map(([key, spec]) => [key, {
    node: spec.node,
    input: spec.input,
    required: Boolean(spec.required),
    min: spec.min ?? null,
    max: spec.max ?? null,
  }]))
}

export function createTools({ config, comfy, workflows, records, aiLab, jobs, nsfwResults = null, log = () => {} }) {
  const tools = new Map()
  let managedBackend = null
  const add = (name, description, inputSchema, handler) => {
    tools.set(name, { name, description, inputSchema, handler })
  }

  const requireComfy = async () => {
    const status = await comfy.status()
    if (!status.reachable) {
      throw new ToolError(`ComfyUI est injoignable sur ${status.base_url}.`, { error: status.error })
    }
    return status
  }

  // Disponibilité dynamique : l'inventaire ComfyUI n'est plus figé au démarrage.
  // Cache court (30 s) pour ne pas interroger ComfyUI à chaque appel. Un backend
  // arrêté donne « unknown » (jamais un « available » périmé) ; quand il répond,
  // l'inventaire est relu sans le cache /object_info du processus.
  let availabilityAt = 0
  const refreshAvailability = async () => {
    if (Date.now() - availabilityAt < 30_000) return
    const reachable = await comfy.status().then((s) => s.reachable).catch(() => false)
    const inventory = reachable ? await comfy.inventory({ force: true }).catch(() => null) : null
    availabilityAt = Date.now()
    const weights = inventory
      ? new Set([...(inventory.checkpoints ?? []), ...(inventory.unets ?? [])])
      : null
    for (const record of records) {
      if (!record.comfy_name) continue
      record.availability = weights ? (weights.has(record.comfy_name) ? 'available' : 'missing') : 'unknown'
    }
  }

  const requireOutput = () => {
    if (!config.output.root || !config.output.tempRoot) {
      throw new ToolError('AI_OUTPUT_ROOT et AI_TEMP_ROOT doivent être configurés pour générer des images.')
    }
    return config.output
  }

  const modelOrThrow = (modelId) => {
    const record = findModel(records, modelId)
    if (!record) throw new ToolError(`Modèle inconnu : ${modelId}`, { hint: 'Appelez list_models pour découvrir les modèles disponibles.' })
    return record
  }

  const profileKey = (record) => record.ai_lab_profile ?? record.model_id
  const profileOf = (record) => aiLab?.profiles?.[profileKey(record)] ?? null

  // ── Découverte ────────────────────────────────────────────────────────────
  add('list_models', 'Liste les modèles disponibles (AI-Lab, registre local et inventaire ComfyUI) avec leurs capacités et leur statut.', {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Filtre texte sur le nom ou l\'identifiant.' },
      family: { type: 'string', description: 'Famille exacte (SDXL, SD1.5, DiT, Qwen…).' },
      task: { type: 'string', description: 'Ne garder que les modèles capables de cette tâche (generation, edit, inpaint).' },
      available_only: { type: 'boolean', description: 'Ne garder que les modèles présents dans ComfyUI.', default: false },
    },
  }, async ({ query = null, family = null, task = null, available_only = false } = {}) => {
    await refreshAvailability()
    const q = String(query ?? '').toLowerCase()
    const list = records
      .filter((r) => !family || r.family === family)
      .filter((r) => !task || r.capabilities.includes(task))
      .filter((r) => !available_only || r.availability === 'available')
      .filter((r) => !q || `${r.model_id} ${r.name} ${r.comfy_name ?? ''}`.toLowerCase().includes(q))
      .map(compactModel)
    return { count: list.length, models: list }
  })

  add('get_model_info', 'Fiche complète d\'un modèle : identité, disponibilité, mémoire, intelligence AI-Lab, workflows. (Ancien nom : get_model_details, encore accepté comme alias.)', {
    type: 'object',
    properties: { model_id: { type: 'string' } },
    required: ['model_id'],
  }, async ({ model_id }) => {
    await refreshAvailability()
    const record = modelOrThrow(model_id)
    const profile = profileOf(record)
    return {
      ...record,
      ai_lab_profile: profile ? {
        display_name: profile.model_name,
        global: profile.global,
        technical: profile.technical,
        hall_of_fame: profile.hall_of_fame ?? null,
      } : null,
      workflows: workflows
        .filter((w) => record.workflow_ids.includes(w.id))
        .map((w) => ({ id: w.id, name: w.name, tasks: w.tasks, error: w.error })),
    }
  })

  add('get_model_capabilities', 'Tâches réellement supportées par un modèle et paramètres utilisables de ses workflows.', {
    type: 'object',
    properties: { model_id: { type: 'string' } },
    required: ['model_id'],
  }, async ({ model_id }) => {
    const record = modelOrThrow(model_id)
    const matching = workflows.filter((w) => record.workflow_ids.includes(w.id) && !w.error)
    return {
      model_id: record.model_id,
      tasks: record.capabilities,
      workflows: matching.map((w) => ({
        id: w.id,
        name: w.name,
        tasks: w.tasks,
        parameters: modelParamsSchema(w),
        requirements: w.requirements ?? {},
        limits: w.limits ?? {},
      })),
      requirements: record.requirements,
      limitations: record.limits,
      unknown: matching.length === 0 ? ['Aucun workflow compatible : la génération n\'est pas possible pour ce modèle.'] : [],
    }
  })

  add('get_model_intelligence', 'Résultats AI-Lab consolidés d\'un modèle : score, rang, confiance, 8 catégories, limites, temps et mémoire.', {
    type: 'object',
    properties: { model_id: { type: 'string' } },
    required: ['model_id'],
  }, async ({ model_id }) => {
    const record = modelOrThrow(model_id)
    const profile = profileOf(record)
    if (!profile) throw new ToolError(`Pas de profil AI-Lab pour ${record.model_id}.`)
    const cats = aiLab?.categories?.get(profileKey(record)) ?? []
    return {
      model_id: record.model_id,
      display_name: profile.model_name,
      family: profile.family ?? null,
      architecture: profile.architecture ?? null,
      intelligence: {
        score: profile.global?.score ?? null,
        rank: profile.global?.rank ?? null,
        confidence: profile.global?.confidence ?? null,
        qualitative: profile.global?.qualitative ?? null,
        components: profile.global?.components ?? null,
      },
      technical: profile.technical ?? null,
      categories: cats,
      nsfw: nsfwIntelligence(record.ai_lab_profile ?? record.model_id, nsfwResults),
      documented_limits: cats.filter((c) => !c.measured || c.appreciation === 'FAIBLE')
        .map((c) => ({ category: c.name, appreciation: c.appreciation, reason: c.reason })),
      scale: { min: 0, max: 10, missing: 'Non mesurée' },
    }
  })

  add('recommend_model', 'Recommande des modèles selon la catégorie visée, la tâche, la qualité et les contraintes VRAM/RAM.', {
    type: 'object',
    properties: {
      category: { type: 'string', description: 'D01-D08 ou nom (photorealism, anime, typography…).' },
      task: { type: 'string', enum: ['generation', 'edit', 'inpaint'], default: 'generation' },
      quality: { type: 'string', enum: ['best', 'balanced', 'fast'], default: 'balanced' },
      max_vram_mib: { type: 'integer' },
      max_ram_mib: { type: 'integer' },
      available_only: { type: 'boolean', default: true },
      limit: { type: 'integer', minimum: 1, maximum: 10, default: 3 },
    },
  }, async (args = {}) => recommendModels(records, args, aiLab?.categories ?? new Map()))

  // ── Génération ────────────────────────────────────────────────────────────
  add('generate_image', 'Soumet une génération d\'image à ComfyUI et retourne immédiatement un job_id.', {
    type: 'object',
    properties: {
      model_id: { type: 'string' },
      workflow_id: { type: 'string', description: 'Workflow explicite (sinon celui de la famille du modèle).' },
      prompt: { type: 'string' },
      negative_prompt: { type: 'string' },
      number_of_images: { type: 'integer', minimum: 1, maximum: 8, default: 1 },
      seed: { type: 'integer' },
      seed_strategy: { type: 'string', enum: ['fixed', 'vary'], default: 'vary' },
      width: { type: 'integer' },
      height: { type: 'integer' },
      steps: { type: 'integer' },
      cfg: { type: 'number' },
      sampler: { type: 'string' },
      scheduler: { type: 'string' },
      denoise: { type: 'number' },
      timeout_ms: { type: 'integer' },
    },
    required: ['model_id', 'prompt'],
  }, async (args = {}) => {
    requireOutput()
    const record = modelOrThrow(args.model_id)
    if (record.availability === 'missing') {
      throw new ToolError(`Le poids de ${record.model_id} n'est pas présent dans ComfyUI.`)
    }
    const adapterName = args.workflow_id ? null : record.adapter ?? null
    const manifest = adapterName
      ? null
      : args.workflow_id
        ? workflows.find((w) => w.id === args.workflow_id)
        : workflowForModel(workflows, record, 'generation')
    if (!adapterName && !manifest) {
      throw new ToolError(`Aucun adaptateur ni workflow compatible pour ${record.model_id}.`, { known_workflows: workflows.map((w) => w.id) })
    }
    if (manifest?.error) throw new ToolError(`Workflow invalide (${manifest.id}) : ${manifest.error}`)
    const maxImages = config.execution.maxImagesPerRequest
    const images = Math.min(Math.max(Number(args.number_of_images ?? 1), 1), maxImages, 8)
    const baseSeed = Number.isInteger(args.seed) ? args.seed : Math.floor(Math.random() * 2_147_483_647)
    const workflowParams = Object.fromEntries(
      ['width', 'height', 'steps', 'cfg', 'sampler', 'scheduler', 'denoise', 'negative_prompt']
        .filter((key) => args[key] !== undefined)
        .map((key) => [key, args[key]]),
    )
    workflowParams.prompt = args.prompt
    const components = Object.fromEntries(
      Object.entries(record.components ?? {})
        .filter(([, component]) => component.present)
        .map(([role, component]) => [role, component.comfy_name]),
    )
    // Pre-validation: an unsupported parameter fails now, not inside the job.
    if (adapterName) {
      buildAdapterPrompt({
        adapter: adapterName,
        components,
        params: { ...workflowParams, seed: baseSeed },
        defaults: record.defaults ?? {},
      })
    } else {
      buildPrompt(manifest, {
        modelFile: record.comfy_name ?? baseName(record.primary_weight),
        params: { ...workflowParams, seed: baseSeed, batch_size: 1 },
        jobId: 'prevalidation',
      })
    }

    await requireComfy()
    const job = jobs.submit({
      model_id: record.model_id,
      workflow_id: manifest?.id ?? adapterName,
      images_total: images,
      timeout_ms: args.timeout_ms ?? null,
      params: {
        model_file: record.comfy_name ?? baseName(record.primary_weight),
        adapter: adapterName,
        components,
        defaults: record.defaults ?? {},
        workflow_params: workflowParams,
        seed: baseSeed,
        seed_strategy: args.seed_strategy ?? 'vary',
        prompt: args.prompt,
        negative_prompt: args.negative_prompt ?? null,
      },
    })
    return {
      job_id: job.job_id,
      status: job.status,
      model_id: job.model_id,
      workflow_id: job.workflow_id,
      images_total: job.images_total,
      seed: baseSeed,
      seed_strategy: job.params.seed_strategy,
      next: 'Suivez le job avec get_job_status, récupérez les images avec get_job_result.',
    }
  })

  add('get_job_status', 'État, progression, modèle, paramètres et erreurs d\'un job de génération.', {
    type: 'object',
    properties: { job_id: { type: 'string' } },
    required: ['job_id'],
  }, async ({ job_id }) => {
    const job = jobs.get(job_id)
    if (!job) throw new ToolError(`Job inconnu : ${job_id}`)
    const queue = await comfy.status().then((s) => s.queue).catch(() => null)
    return {
      job_id: job.job_id,
      status: job.status,
      progress: job.progress,
      model_id: job.model_id,
      workflow_id: job.workflow_id,
      images_total: job.images_total,
      images_done: job.images_done,
      prompt_id: job.prompt_id,
      params: job.params,
      error: job.error,
      created_at: job.created_at,
      started_at: job.started_at,
      finished_at: job.finished_at,
      comfy_queue: queue,
    }
  })

  add('list_jobs', 'Liste les générations récentes, filtrables par état.', {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['queued', 'running', 'completed', 'failed', 'cancelled'] },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
    },
  }, async ({ status = null, limit = 20 } = {}) => ({ jobs: jobs.list({ status, limit }) }))

  add('cancel_job', 'Annule un job en file, ou demande l\'interruption d\'un job en cours dans ComfyUI.', {
    type: 'object',
    properties: { job_id: { type: 'string' } },
    required: ['job_id'],
  }, async ({ job_id }) => {
    const result = await jobs.cancel(job_id)
    if (!result.cancelled) throw new ToolError(`Impossible d'annuler ${job_id} : ${result.reason}`)
    return { job_id, ...result }
  })

  add('get_job_result', 'Résultat d\'un job terminé : chemins des images, seeds et métadonnées.', {
    type: 'object',
    properties: { job_id: { type: 'string' } },
    required: ['job_id'],
  }, async ({ job_id }) => {
    const job = jobs.get(job_id)
    if (!job) throw new ToolError(`Job inconnu : ${job_id}`)
    return {
      job_id: job.job_id,
      status: job.status,
      error: job.error,
      images_total: job.images_total,
      images_done: job.images_done,
      outputs: job.outputs,
      ready: job.status === 'completed',
      hint: job.status === 'completed' ? 'Utilisez get_generated_image avec job_id et index pour voir une image.' : 'Le job n\'est pas terminé.',
    }
  })

  add('get_generated_image', 'Retourne une image produite (contenu) à partir d\'un job et d\'un index, ou d\'un chemin sous AI_OUTPUT_ROOT.', {
    type: 'object',
    properties: {
      job_id: { type: 'string' },
      index: { type: 'integer', minimum: 0, default: 0 },
      path: { type: 'string', description: 'Chemin absolu ou relatif sous AI_OUTPUT_ROOT.' },
    },
  }, async ({ job_id = null, index = 0, path = null } = {}) => {
    const output = requireOutput()
    let resolved = null
    let metadata = null
    if (job_id) {
      const job = jobs.get(job_id)
      if (!job) throw new ToolError(`Job inconnu : ${job_id}`)
      const item = job.outputs[index]
      if (!item) throw new ToolError(`Aucune image à l'index ${index} pour ${job_id} (${job.outputs.length} disponible(s)).`)
      resolved = resolveWithin(output.root, item.filename ? join(job_id, item.filename) : item.path, 'image générée')
      metadata = item
    } else if (path) {
      resolved = resolveWithin(output.root, path, 'image demandée')
    } else {
      throw new ToolError('Fournissez job_id (+ index) ou path.')
    }
    if (!existsSync(resolved) || !statSync(resolved).isFile()) {
      throw new ToolError(`Image introuvable : ${resolved}`)
    }
    const ext = extname(resolved).toLowerCase()
    const mimeType = MIME[ext]
    if (!mimeType) throw new ToolError(`Format non image : ${ext}`)
    return {
      __image: { mimeType, data: readFileSync(resolved).toString('base64') },
      metadata: { path: resolved, ...metadata },
    }
  })

  // ── Backend ComfyUI ───────────────────────────────────────────────────────
  add('get_backend_status', 'État de ComfyUI (joignable, URL, version, file, mémoire), de la configuration et des jobs.', {
    type: 'object',
    properties: {},
  }, async () => {
    await refreshAvailability()
    const status = await comfy.status()
    const validation = { errors: [], warnings: [] }
    if (!config.models.aiLabDataPath) validation.warnings.push('AI_LAB_DATA_PATH absent.')
    if (!config.models.workflowsRoot) validation.warnings.push('AI_WORKFLOWS_ROOT absent.')
    if (!config.output.root) validation.warnings.push('AI_OUTPUT_ROOT absent.')
    return {
      ...status,
      managed_by_mcp: managedBackend ? { pid: managedBackend.pid, started_at: managedBackend.started_at } : null,
      autostart_allowed: config.comfy.autostart && Boolean(config.comfy.executablePath),
      loaded_model: null,
      loaded_model_note: 'ComfyUI n\'expose pas le modèle actuellement chargé : l\'état est volontairement null plutôt que deviné.',
      workflows: workflows.map((w) => ({ id: w.id, name: w.name, tasks: w.tasks, error: w.error })),
      models_known: records.length,
      jobs: { running: jobs.runningCount, tracked: jobs.jobs.size },
      config: {
        ai_lab_data: config.models.aiLabDataPath,
        workflows_root: config.models.workflowsRoot,
        output_root: config.output.root,
        max_concurrent_jobs: config.execution.maxConcurrentJobs,
        ...validation,
      },
    }
  })

  add('start_backend', 'Démarre ComfyUI uniquement si COMFYUI_AUTOSTART=true et un exécutable est configuré.', {
    type: 'object',
    properties: {},
  }, async () => {
    if (managedBackend) return { started: false, pid: managedBackend.pid, note: 'Déjà démarré par le MCP.' }
    if (!config.comfy.autostart || !config.comfy.executablePath) {
      throw new ToolError('Démarrage refusé : COMFYUI_AUTOSTART et COMFYUI_EXECUTABLE_PATH doivent être configurés.')
    }
    if (!existsSync(config.comfy.executablePath)) {
      throw new ToolError(`Exécutable introuvable : ${config.comfy.executablePath}`)
    }
    const child = spawn(config.comfy.executablePath, config.comfy.args ?? [], {
      cwd: config.comfy.installPath ?? undefined,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      shell: /\.(bat|cmd)$/i.test(config.comfy.executablePath),
    })
    child.unref()
    managedBackend = { pid: child.pid, started_at: new Date().toISOString(), child }
    log('info', 'ComfyUI démarré par le MCP', { pid: child.pid })
    return { started: true, pid: child.pid, note: 'ComfyUI peut mettre plusieurs minutes à écouter sur son port.' }
  })

  add('stop_backend', 'Arrête uniquement le processus ComfyUI démarré par ce MCP (jamais une instance externe).', {
    type: 'object',
    properties: {},
  }, async () => {
    if (!managedBackend) {
      throw new ToolError('Aucun processus ComfyUI géré par ce MCP : arrêt refusé pour ne pas tuer une instance externe.')
    }
    const { pid } = managedBackend
    managedBackend = null
    try {
      process.kill(pid)
      return { stopped: true, pid }
    } catch (err) {
      throw new ToolError(`Arrêt impossible du PID ${pid} : ${err instanceof Error ? err.message : String(err)}`)
    }
  })

  add('load_model', 'Demande le chargement d\'un modèle. ComfyUI ne fournit pas d\'API de préchargement fiable : l\'état honnête est retourné.', {
    type: 'object',
    properties: { model_id: { type: 'string' } },
    required: ['model_id'],
  }, async ({ model_id }) => {
    const record = modelOrThrow(model_id)
    const inventory = await comfy.inventory().catch(() => null)
    const weight = record.comfy_name ?? baseName(record.primary_weight ?? '')
    const present = inventory
      ? [...(inventory.checkpoints ?? []), ...(inventory.unets ?? [])].includes(weight)
      : null
    return {
      model_id: record.model_id,
      weight,
      present_in_comfyui: present,
      loaded: false,
      supported: false,
      note: 'ComfyUI charge le modèle au moment de l\'exécution ; il n\'expose pas de préchargement fiable. Lancez une génération, le chargement y sera fait.',
    }
  })

  add('unload_model', 'Demande à ComfyUI de libérer les modèles et la mémoire (POST /free) et mesure la VRAM avant/après.', {
    type: 'object',
    properties: {},
  }, async () => {
    const before = await comfy.status()
    if (!before.reachable) throw new ToolError('ComfyUI injoignable : rien à décharger.')
    await comfy.free({ unloadModels: true, freeMemory: true })
    const after = await comfy.status()
    return {
      requested: true,
      confirmed_model: null,
      note: 'ComfyUI ne confirme pas quel modèle a été déchargé ; seules les mesures de mémoire sont rapportées.',
      vram_free_mib_before: before.devices[0]?.vram_free_mib ?? null,
      vram_free_mib_after: after.devices[0]?.vram_free_mib ?? null,
    }
  })

  // ── Prompt ────────────────────────────────────────────────────────────────
  add('enhance_prompt', 'Améliore un prompt par gabarit local (sans LLM ni service externe). Le prompt original est conservé.', {
    type: 'object',
    properties: {
      prompt: { type: 'string' },
      model_id: { type: 'string' },
      image_type: { type: 'string' },
      style: { type: 'string' },
      composition: { type: 'string' },
      lighting: { type: 'string' },
      details: { type: 'string' },
      negative: { type: 'string' },
    },
    required: ['prompt'],
  }, async (args = {}) => {
    const record = args.model_id ? findModel(records, args.model_id) : null
    return enhancePrompt({ ...args, family: record?.family ?? null })
  })

  return {
    definitions: () => [...tools.values()].map(({ handler: _handler, ...definition }) => definition),
    names: () => [...tools.keys()],
    call: async (name, args) => {
      // Alias de compatibilité : les clients existants gardent get_model_details.
      const resolved = name === 'get_model_details' ? 'get_model_info' : name
      const tool = tools.get(resolved)
      if (!tool) throw new ToolError(`Outil inconnu : ${name}`)
      return tool.handler(args ?? {})
    },
    validateWorkflows: () => workflows.flatMap((w) => validateManifest(w).map((e) => `${w.id}: ${e}`)),
  }
}
