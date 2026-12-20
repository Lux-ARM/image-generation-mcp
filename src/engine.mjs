/**
 * Adapter engine: model defaults + agent parameters -> validated ComfyUI API
 * graph. Unknown parameters are rejected, never silently dropped.
 */
import { ADAPTERS } from './adapters.mjs'

const META = ['model_id', 'adapter', 'count', 'workflow_id', 'timeout_ms', 'seed_strategy']

const defined = (object) => Object.fromEntries(Object.entries(object ?? {}).filter(([, v]) => v !== undefined && v !== null))

export function buildAdapterPrompt({ adapter, components, params = {}, defaults = {} }) {
  const definition = ADAPTERS[adapter]
  if (!definition) throw new Error(`Adaptateur inconnu : ${adapter}`)
  for (const key of Object.keys(params)) {
    if (!definition.params.includes(key) && !META.includes(key)) {
      throw new Error(`Paramètre non supporté par ${adapter} : ${key}`, { cause: { supported: definition.params } })
    }
  }
  for (const role of definition.requires) {
    if (!components?.[role]) throw new Error(`Composant manquant pour ${adapter} : ${role}`)
  }
  const resolved = { ...defaults, ...defined(params) }
  if (resolved.seed === undefined) throw new Error('seed manquante')
  const p = {
    ...resolved,
    negative_prompt: resolved.negative_prompt ?? '',
    filename_prefix: resolved.filename_prefix ?? 'image-generation',
  }
  return { prompt: definition.build({ components, p }), applied: p }
}
