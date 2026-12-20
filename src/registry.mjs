/**
 * Model registry: merges AI-Lab intelligence, the optional local registry and
 * the models ComfyUI actually lists. Nothing is invented: unknown values stay
 * null and availability stays "unknown" when ComfyUI cannot be reached.
 */
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export function readJson(path) {
  if (!path || !existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

/** Stable model id from a ComfyUI file name (only when AI-Lab has none). */
export function modelIdFromFile(file) {
  return basename(file).replace(/\.(safetensors|ckpt|pt|gguf|bin)$/i, '').replace(/[^\w.-]+/g, '_')
}

/** AI-Lab model_id -> profile, from MODEL_INTELLIGENCE.json. */
export function aiLabProfiles(aiLabDataPath) {
  const data = readJson(aiLabDataPath ? join(aiLabDataPath, 'MODEL_INTELLIGENCE.json') : null)
  return data?.models ?? {}
}

/** ComfyUI weight basename -> AI-Lab model_id, from AI_LAB_MODEL_MAPPING.json. */
export function aiLabMapping(aiLabDataPath) {
  const data = readJson(aiLabDataPath ? join(aiLabDataPath, 'AI_LAB_MODEL_MAPPING.json') : null)
  const map = new Map()
  for (const entry of data?.models ?? []) {
    if (entry.status === 'matched' && entry.comfy_name) map.set(entry.comfy_name, entry.model_id)
  }
  return map
}

/** AI-Lab model_id -> the 8 competence categories (COMPETENCE_MATRIX.json). */
export function aiLabCategories(aiLabDataPath) {
  const data = readJson(aiLabDataPath ? join(aiLabDataPath, 'COMPETENCE_MATRIX.json') : null)
  const byModel = new Map()
  for (const p of data?.profiles ?? []) {
    if (!byModel.has(p.model_id)) byModel.set(p.model_id, [])
    byModel.get(p.model_id).push({
      id: p.category,
      name: p.category_name,
      appreciation: p.appreciation,
      confidence: p.confidence,
      indicator: p.metrics?.median_campaign_mean ?? null,
      campaigns: Object.fromEntries(
        Object.entries(p.campaigns ?? {}).map(([c, s]) => [c, { n: s.n ?? null, mean: s.mean ?? null }]),
      ),
      reason: p.metrics?.reason ?? null,
      measured: p.appreciation !== 'DONNÉES INSUFFISANTES',
    })
  }
  for (const list of byModel.values()) list.sort((a, b) => a.id.localeCompare(b.id))
  return byModel
}

/** Optional local registry (AI_MODELS_REGISTRY_PATH). */
export function loadLocalRegistry(path) {
  const data = readJson(path)
  const models = Array.isArray(data?.models) ? data.models : []
  return { version: data?.version ?? null, models, workflows: data?.workflows ?? [] }
}

function unique(list) {
  return [...new Set(list.filter(Boolean))]
}

/**
 * Build one record per known model.
 *
 * @param {object} input
 * @param {Record<string, object>} input.profiles     AI-Lab MODEL_INTELLIGENCE.models
 * @param {Map<string,string>}    input.mapping       ComfyUI basename -> model_id
 * @param {Map<string,object[]>}  input.categories    model_id -> competence categories
 * @param {object[]}             input.localModels    entries of the local registry
 * @param {{checkpoints:string[],unets:string[],clips:string[],vaes:string[],loras:string[]}|null} input.comfyInventory
 * @param {object[]}             input.workflows      loaded workflow manifests
 */
export function buildModelRecords({
  profiles = {},
  mapping = new Map(),
  categories = new Map(),
  localModels = [],
  comfyInventory = null,
  workflows = [],
}) {
  const records = new Map()
  const comfyWeights = comfyInventory
    ? unique([...(comfyInventory.checkpoints ?? []), ...(comfyInventory.unets ?? [])])
    : null

  const workflowIdsFor = (modelId, comfyName, family) => workflows
    .filter((w) => (w.models ?? []).includes(modelId)
      || (w.models ?? []).includes(comfyName)
      || (w.families ?? []).includes(family))
    .map((w) => w.id)

  const availabilityOf = (comfyName) => {
    if (!comfyWeights) return 'unknown'
    if (!comfyName) return 'unknown'
    return comfyWeights.includes(comfyName) ? 'available' : 'missing'
  }

  for (const [modelId, profile] of Object.entries(profiles)) {
    const mapped = [...mapping.entries()].find(([, id]) => id === modelId)?.[0] ?? null
    const cats = categories.get(modelId) ?? []
    const record = {
      model_id: modelId,
      name: profile.model_name ?? modelId,
      family: profile.family ?? null,
      architecture: profile.architecture ?? null,
      quantization: null,
      primary_weight: null,
      comfy_name: mapped,
      availability: availabilityOf(mapped),
      in_ai_lab: true,
      capabilities: [],
      workflow_ids: workflowIdsFor(modelId, mapped, profile.family),
      requirements: { text_encoder: [], vae: [], lora: [] },
      memory: {
        vram_max_mib: profile.technical?.vram_max_mib ?? null,
        ram_max_mib: profile.technical?.ram_max_mib ?? null,
        mean_seconds: profile.technical?.mean_seconds ?? null,
        median_seconds: profile.technical?.median_seconds ?? null,
      },
      intelligence: {
        score: profile.global?.score ?? null,
        rank: profile.global?.rank ?? null,
        confidence: profile.global?.confidence ?? null,
        qualitative: profile.global?.qualitative ?? null,
      },
      limits: cats.filter((c) => !c.measured || c.appreciation === 'FAIBLE').map((c) => `${c.id} ${c.name}`),
      source: ['ai-lab'],
    }
    records.set(modelId, record)
  }

  for (const local of localModels) {
    if (!local?.model_id) continue
    const record = records.get(local.model_id) ?? {
      model_id: local.model_id,
      name: local.name ?? local.model_id,
      family: null,
      architecture: null,
      quantization: null,
      primary_weight: null,
      comfy_name: null,
      availability: 'unknown',
      in_ai_lab: false,
      capabilities: [],
      workflow_ids: [],
      requirements: { text_encoder: [], vae: [], lora: [] },
      memory: { vram_max_mib: null, ram_max_mib: null, mean_seconds: null, median_seconds: null },
      intelligence: { score: null, rank: null, confidence: null, qualitative: null },
      limits: [],
      source: [],
    }
    Object.assign(record, {
      name: local.name ?? record.name,
      family: local.family ?? record.family,
      architecture: local.architecture ?? record.architecture,
      quantization: local.quantization ?? record.quantization,
      primary_weight: local.primary_weight ?? record.primary_weight,
      comfy_name: local.comfy_name ?? record.comfy_name,
      capabilities: unique([...(record.capabilities ?? []), ...(local.capabilities ?? [])]),
      workflow_ids: unique([...(record.workflow_ids ?? []), ...(local.workflow_ids ?? [])]),
      requirements: {
        text_encoder: unique([...(record.requirements?.text_encoder ?? []), ...(local.requirements?.text_encoder ?? [])]),
        vae: unique([...(record.requirements?.vae ?? []), ...(local.requirements?.vae ?? [])]),
        lora: unique([...(record.requirements?.lora ?? []), ...(local.requirements?.lora ?? [])]),
      },
      limits: unique([...(record.limits ?? []), ...(local.limits ?? [])]),
      source: unique([...(record.source ?? []), 'local-registry']),
    })
    record.availability = availabilityOf(record.comfy_name)
    records.set(record.model_id, record)
  }

  // ComfyUI models that AI-Lab does not know are still discoverable.
  for (const file of comfyWeights ?? []) {
    if (mapping.has(file)) continue
    const id = modelIdFromFile(file)
    if (records.has(id)) continue
    records.set(id, {
      model_id: id,
      name: id.replace(/_/g, ' '),
      family: null,
      architecture: null,
      quantization: null,
      primary_weight: file,
      comfy_name: file,
      availability: 'available',
      in_ai_lab: false,
      capabilities: [],
      workflow_ids: workflowIdsFor(id, file, null),
      requirements: { text_encoder: [], vae: [], lora: [] },
      memory: { vram_max_mib: null, ram_max_mib: null, mean_seconds: null, median_seconds: null },
      intelligence: { score: null, rank: null, confidence: null, qualitative: null },
      limits: ['Pas de profil AI-Lab pour ce modèle.'],
      source: ['comfyui'],
    })
  }

  const list = [...records.values()]
  for (const record of list) {
    // A workflow is what makes generation possible; never claim it otherwise.
    if (record.workflow_ids.length > 0 && !record.capabilities.includes('generation')) {
      record.capabilities.push('generation')
    }
    if (record.workflow_ids.length === 0) {
      record.limits = unique([...record.limits, 'Aucun workflow compatible enregistré.'])
    }
  }
  return list.sort((a, b) => (a.intelligence.rank ?? 99) - (b.intelligence.rank ?? 99) || a.model_id.localeCompare(b.model_id))
}

/** Compact list row for the list_models tool. */
export function toListRow(record) {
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
