import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  aiLabCategories, aiLabMapping, aiLabProfiles, buildModelRecords, loadLocalRegistry, modelIdFromFile,
} from '../src/registry.mjs'
import { loadWorkflows } from '../src/workflows.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const AI_LAB = join(HERE, 'fixtures', 'ai-lab')
const WORKFLOWS = join(HERE, 'fixtures', 'workflows')
const REGISTRY = join(HERE, 'fixtures', 'registry.json')

describe('registre des modèles', () => {
  it('lit les profils, le mapping et les catégories AI-Lab', () => {
    assert.equal(Object.keys(aiLabProfiles(AI_LAB)).length, 2)
    assert.equal(aiLabMapping(AI_LAB).get('demo-a.safetensors'), 'Model_A')
    assert.equal(aiLabCategories(AI_LAB).get('Model_A').length, 2)
  })

  it('dérive un identifiant stable depuis un nom de fichier', () => {
    assert.equal(modelIdFromFile('C:/models/My-Model_v2.safetensors'), 'My-Model_v2')
    assert.equal(modelIdFromFile('z image turbo.Q4.gguf'), 'z_image_turbo.Q4')
  })

  it('fusionne AI-Lab, registre local et inventaire ComfyUI', () => {
    const workflows = loadWorkflows(WORKFLOWS)
    const records = buildModelRecords({
      profiles: aiLabProfiles(AI_LAB),
      mapping: aiLabMapping(AI_LAB),
      categories: aiLabCategories(AI_LAB),
      localModels: loadLocalRegistry(REGISTRY).models,
      comfyInventory: { checkpoints: ['demo-a.safetensors', 'autre.safetensors'], unets: [], clips: [], vaes: [], loras: [] },
      workflows,
    })
    const a = records.find((r) => r.model_id === 'Model_A')
    const b = records.find((r) => r.model_id === 'Model_B')
    assert.equal(records.length, 3) // A, B + autre.safetensors
    assert.equal(a.availability, 'available')
    assert.equal(a.intelligence.score, 6.5)
    assert.deepEqual(a.workflow_ids, ['demo'])
    assert.ok(a.capabilities.includes('generation'))
    assert.ok(a.limits.some((l) => l.includes('D02')))
    assert.equal(b.availability, 'missing')
    assert.ok(b.limits.includes('Aucun workflow compatible enregistré.'))
    const other = records.find((r) => r.model_id === 'autre')
    assert.equal(other.in_ai_lab, false)
    assert.equal(other.intelligence.score, null) // aucune note inventée
  })

  it('disponibilité inconnue quand ComfyUI est injoignable, jamais « absente » par défaut', () => {
    const records = buildModelRecords({
      profiles: aiLabProfiles(AI_LAB),
      mapping: aiLabMapping(AI_LAB),
      categories: aiLabCategories(AI_LAB),
      comfyInventory: null,
      workflows: [],
    })
    assert.equal(records.length, 2)
    assert.ok(records.every((r) => r.availability === 'unknown'))
  })
})
