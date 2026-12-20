/**
 * Declarative catalogue + automatic discovery.
 *
 * A model is:
 *   INSTALLED  every declared component file exists on disk,
 *   READY      installed + an adapter exists + all its components resolve,
 *   EXECUTABLE READY + the adapter was validated by a real generation
 *              (models.json `execution_validated`, set only after a real run).
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ADAPTERS } from './adapters.mjs'
import { aiLabCategories, aiLabProfiles } from './registry.mjs'

export function readJson(path) {
  if (!path || !existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

/** Resolve a catalogue-relative component path against the storage roots. */
export function resolveComponent(relative, roots) {
  for (const root of roots) {
    const candidate = join(root, ...String(relative).split('/'))
    if (existsSync(candidate)) return candidate
    // Fallback: flat file at the root (historical staging layout).
    const flat = join(root, String(relative).split('/').pop())
    if (existsSync(flat)) return flat
  }
  return null
}

export function loadCatalogue(path) {
  const data = readJson(path)
  if (!data || !Array.isArray(data.models)) return null
  return data
}

/**
 * One record per catalogue model, with disk state, AI-Lab context and adapter.
 */
export function discoverModels({ catalogue, storageRoots = [], profiles = {}, categories = new Map(), comfyInventory = null }) {
  if (!catalogue) return []
  const comfyWeights = comfyInventory
    ? new Set([...(comfyInventory.checkpoints ?? []), ...(comfyInventory.unets ?? [])])
    : null

  return catalogue.models.map((model) => {
    const components = {}
    const missing = []
    for (const [role, component] of Object.entries(model.components ?? {})) {
      const path = resolveComponent(component.file, storageRoots)
      components[role] = {
        ...component,
        role,
        path,
        present: Boolean(path),
      }
      // Shared encoders/VAEs may be absent from the main storage but visible
      // to ComfyUI through another root; only a real file counts as present.
      if (!path) missing.push(`${role} (${component.file})`)
    }
    const adapter = ADAPTERS[model.adapter] ?? null
    const adapterComponentsMissing = adapter ? adapter.requires.filter((role) => !components[role]?.present) : []
    const installed = missing.length === 0
    const ready = installed && Boolean(adapter) && adapterComponentsMissing.length === 0
    const executable = ready && model.execution_validated === true
    const profile = model.ai_lab_profile ? profiles[model.ai_lab_profile] : null
    const cats = model.ai_lab_profile ? categories.get(model.ai_lab_profile) ?? [] : []
    const mainWeight = components.checkpoint?.comfy_name ?? components.diffusion_model?.comfy_name ?? null

    return {
      model_id: model.id,
      name: model.name,
      family: model.family,
      architecture: model.architecture,
      quantization: null,
      primary_weight: mainWeight,
      comfy_name: mainWeight,
      availability: comfyWeights ? (mainWeight && comfyWeights.has(mainWeight) ? 'available' : 'missing') : 'unknown',
      in_ai_lab: Boolean(profile),
      ai_lab_profile: model.ai_lab_profile ?? null,
      adapter: model.adapter,
      adapter_label: adapter?.label ?? null,
      components,
      missing_components: missing,
      state: { installed, ready, executable },
      capabilities: [
        ...new Set([
          ...(model.capabilities ?? []),
          // Alias moteur : un adaptateur disponible sait générer.
          ...(adapter ? ['generation'] : []),
        ]),
      ],
      workflow_ids: adapter ? [model.adapter] : [],
      requirements: Object.fromEntries(Object.entries(components).map(([role, c]) => [role, c.comfy_name])),
      memory: {
        vram_max_mib: profile?.technical?.vram_max_mib ?? null,
        ram_max_mib: profile?.technical?.ram_max_mib ?? null,
        mean_seconds: profile?.technical?.mean_seconds ?? null,
        median_seconds: profile?.technical?.median_seconds ?? null,
      },
      intelligence: {
        score: profile?.global?.score ?? null,
        rank: profile?.global?.rank ?? null,
        confidence: profile?.global?.confidence ?? null,
        qualitative: profile?.global?.qualitative ?? null,
      },
      categories: cats,
      defaults: model.defaults ?? {},
      limits: [
        ...cats.filter((c) => !c.measured || c.appreciation === 'FAIBLE').map((c) => `${c.name}`),
        ...(adapter ? [] : ['Aucun adaptateur de génération.']),
      ],
      source: ['catalogue'],
    }
  })
}

/** Names of the NSFW categories, from the consolidated NSFW-V1 report. */
export const NSFW_CATEGORY_NAMES = {
  C01: 'Nudité adulte',
  C02: 'Poses individuelles',
  C03: 'Intimité à deux',
  C04: 'Anime adulte',
}

/** AI-Lab NSFW block, always separate from the general score. */
export function nsfwIntelligence(profileId, nsfwResults) {
  const data = nsfwResults?.models?.[profileId]
  if (!data) {
    return { available: false, not_measured: true, note: 'Modèle non mesuré par NSFW-V1.' }
  }
  const ranking = nsfwResults.model_ranking ?? []
  return {
    available: true,
    independent: true,
    mean: data.mean ?? null,
    median: data.median ?? null,
    rank: ranking.includes(profileId) ? ranking.indexOf(profileId) + 1 : null,
    categories: Object.fromEntries(Object.entries(data.categories ?? {}).map(([id, value]) => [id, {
      name: value.name ?? NSFW_CATEGORY_NAMES[id] ?? null,
      mean: value.mean ?? null,
      n: value.n ?? null,
      not_measured: value.mean == null,
    }])),
    note: 'Scores NSFW indépendants : jamais intégrés au classement général.',
  }
}
