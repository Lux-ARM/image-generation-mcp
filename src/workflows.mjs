/**
 * Workflow registry: a manifest declares what a workflow accepts and which
 * models it fits; the workflow file itself is a ComfyUI API-format graph.
 *
 * Nothing is universal: an unknown model or an unsupported parameter is an
 * explicit error, never a silently ignored value.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export class WorkflowError extends Error {
  constructor(message, details = null) {
    super(message)
    this.name = 'WorkflowError'
    this.details = details
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
}

/**
 * Load every `<id>.manifest.json` next to its `<id>.workflow.json`.
 * A broken manifest is kept with an `error` field so it can be reported,
 * instead of disappearing from the list.
 */
export function loadWorkflows(root) {
  if (!root || !existsSync(root)) return []
  const manifests = readdirSync(root).filter((f) => f.endsWith('.manifest.json')).sort()
  return manifests.map((file) => {
    const path = join(root, file)
    try {
      const manifest = readJson(path)
      const workflowPath = join(root, manifest.workflow_file ?? file.replace('.manifest.json', '.workflow.json'))
      if (!existsSync(workflowPath)) throw new Error(`workflow introuvable : ${workflowPath}`)
      return { ...manifest, workflow: readJson(workflowPath), manifest_path: path, error: null }
    } catch (err) {
      return {
        id: file.replace('.manifest.json', ''),
        name: file,
        families: [],
        models: [],
        tasks: [],
        parameters: {},
        workflow: null,
        manifest_path: path,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  })
}

/** The first usable workflow for a model record and a task, or null. */
export function workflowForModel(workflows, record, task = 'generation') {
  if (!record) return null
  const byExplicit = workflows.filter((w) => !w.error
    && ((w.models ?? []).includes(record.model_id) || (w.models ?? []).includes(record.comfy_name)))
  const byFamily = workflows.filter((w) => !w.error
    && record.family && (w.families ?? []).includes(record.family))
  return [...byExplicit, ...byFamily].find((w) => (w.tasks ?? []).includes(task)) ?? null
}

function setAt(prompt, nodeId, input, value) {
  const node = prompt[nodeId]
  if (!node) throw new WorkflowError(`Nœud ${nodeId} absent du workflow.`)
  if (!(input in (node.inputs ?? {}))) {
    throw new WorkflowError(`Entrée ${input} absente du nœud ${nodeId} (${node.class_type}).`)
  }
  node.inputs[input] = value
}

/**
 * Deep clone the workflow and inject the validated parameters.
 *
 * @returns {{prompt: object, applied: object, warnings: string[]}}
 */
export function buildPrompt(manifest, { modelFile = null, params = {}, jobId = 'job' } = {}) {
  if (manifest?.error) throw new WorkflowError(`Workflow invalide : ${manifest.error}`)
  if (!manifest?.workflow) throw new WorkflowError('Workflow manquant.')
  const prompt = structuredClone(manifest.workflow)
  const declared = manifest.parameters ?? {}
  const applied = {}
  const warnings = []

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue
    const target = declared[key]
    if (!target) {
      throw new WorkflowError(`Paramètre non supporté par ce workflow : ${key}`, { supported: Object.keys(declared) })
    }
    const next = target.min != null || target.max != null
      ? Math.min(target.max ?? Number.POSITIVE_INFINITY, Math.max(target.min ?? 0, Number(value)))
      : value
    if (next !== value) warnings.push(`${key} ramené de ${value} à ${next} (bornes du workflow).`)
    setAt(prompt, target.node, target.input, next)
    applied[key] = next
  }

  if (modelFile) {
    const target = declared.model
    if (!target) throw new WorkflowError('Ce workflow n\'accepte pas de sélection de modèle.')
    setAt(prompt, target.node, target.input, modelFile)
    applied.model = modelFile
  }

  const prefix = declared.filename_prefix
  if (prefix) {
    setAt(prompt, prefix.node, prefix.input, `${prefix.value ?? 'mcp'}/${jobId}`)
  }

  for (const [key, target] of Object.entries(declared)) {
    if (!target.required) continue
    if (!(key in applied) && !(key === 'model' && !modelFile)) {
      throw new WorkflowError(`Paramètre obligatoire manquant : ${key}`)
    }
  }

  return { prompt, applied, warnings }
}

/** Cheap structural check used at startup and in tests. */
export function validateManifest(manifest) {
  const errors = []
  if (!manifest.id) errors.push('id manquant')
  if (!manifest.workflow) errors.push('workflow manquant')
  if (!Array.isArray(manifest.tasks) || manifest.tasks.length === 0) errors.push('tasks manquant')
  for (const [key, target] of Object.entries(manifest.parameters ?? {})) {
    if (!target?.node || !target?.input) errors.push(`paramètre ${key} incomplet`)
    else if (manifest.workflow && !manifest.workflow[target.node]) errors.push(`paramètre ${key} : nœud ${target.node} absent`)
  }
  return errors
}
