import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { buildPrompt, loadWorkflows, validateManifest, workflowForModel } from '../src/workflows.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const WORKFLOWS = join(HERE, 'fixtures', 'workflows')

describe('workflows', () => {
  const [manifest] = loadWorkflows(WORKFLOWS)

  it('charge le manifeste et son graphe', () => {
    assert.equal(manifest.error, null)
    assert.equal(manifest.id, 'demo')
    assert.deepEqual(validateManifest(manifest), [])
  })

  it('trouve le workflow par famille', () => {
    assert.equal(workflowForModel([manifest], { model_id: 'X', family: 'SDXL' })?.id, 'demo')
    assert.equal(workflowForModel([manifest], { model_id: 'X', family: 'SD1.5' }), null)
  })

  it('injecte les paramètres validés sans muter le modèle', () => {
    const { prompt, applied, warnings } = buildPrompt(manifest, {
      modelFile: 'demo-a.safetensors',
      params: { prompt: 'un chat', negative_prompt: 'flou', seed: 42, steps: 99, width: 128 },
      jobId: 'job_1',
    })
    assert.equal(prompt['4'].inputs.text, 'un chat')
    assert.equal(prompt['5'].inputs.text, 'flou')
    assert.equal(prompt['1'].inputs.seed, 42)
    assert.equal(prompt['1'].inputs.steps, 40) // borné au max du manifeste
    assert.equal(prompt['6'].inputs.width, 256) // borné au min du manifeste
    assert.equal(prompt['3'].inputs.ckpt_name, 'demo-a.safetensors')
    assert.equal(prompt['2'].inputs.filename_prefix, 'test/demo/job_1')
    assert.equal(applied.steps, 40)
    assert.equal(warnings.length, 2)
    // Le manifeste chargé n'est pas modifié.
    assert.equal(manifest.workflow['1'].inputs.steps, 20)
  })

  it('refuse un paramètre non supporté au lieu de l’ignorer', () => {
    assert.throws(
      () => buildPrompt(manifest, { params: { prompt: 'x', seed: 1, lora: 'nope' } }),
      /Paramètre non supporté/,
    )
  })

  it('refuse un paramètre obligatoire manquant', () => {
    assert.throws(() => buildPrompt(manifest, { params: { seed: 1 } }), /obligatoire manquant : prompt/)
  })

  it('signale un manifeste qui pointe un nœud absent', () => {
    const broken = structuredClone(manifest)
    broken.parameters.seed.node = '99'
    assert.ok(validateManifest(broken).some((e) => e.includes('nœud 99 absent')))
    assert.throws(() => buildPrompt(broken, { params: { prompt: 'x', seed: 1 } }), /Nœud 99 absent/)
  })
})
