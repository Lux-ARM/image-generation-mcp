import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeCategory, recommendModels } from '../src/recommend.mjs'

const base = (over) => ({
  model_id: 'M',
  name: 'M',
  family: 'SDXL',
  capabilities: ['generation'],
  workflow_ids: ['w'],
  availability: 'available',
  memory: { vram_max_mib: 5000, ram_max_mib: 12000, median_seconds: 10 },
  intelligence: { score: 5, rank: 1 },
  ...over,
})

const categories = new Map([
  ['A', [{ id: 'D01', name: 'Photorealism', appreciation: 'FORT', indicator: 8, measured: true }]],
  ['B', [{ id: 'D01', name: 'Photorealism', appreciation: 'FAIBLE', indicator: 4, measured: true }]],
])

describe('recommandation', () => {
  it('normalise une catégorie par identifiant ou par nom', () => {
    assert.equal(normalizeCategory('D01'), 'D01')
    assert.equal(normalizeCategory('anime'), 'D04')
    assert.equal(normalizeCategory('photorealism'), 'D01')
    assert.equal(normalizeCategory('inconnue'), null)
  })

  it('privilégie la compétence mesurée demandée sur le score global', () => {
    const result = recommendModels([base({ model_id: 'A' }), base({ model_id: 'B' })], { category: 'D01' }, categories)
    assert.equal(result.recommendations[0].model_id, 'A')
    assert.equal(result.recommendations[0].category_score, 8)
    assert.equal(result.recommendations[0].category_name, 'Photorealism')
    assert.equal(result.recommendations[1].category_score, 4)
  })

  it('exclut un modèle qui dépasse la VRAM demandée', () => {
    const result = recommendModels(
      [base({ model_id: 'A', memory: { vram_max_mib: 5000 } }), base({ model_id: 'B', memory: { vram_max_mib: 4000 } })],
      { max_vram_mib: 4500, available_only: false },
    )
    assert.deepEqual(result.recommendations.map((r) => r.model_id), ['B'])
  })

  it('ne prétend pas qu’un modèle tient quand la mémoire est inconnue', () => {
    const result = recommendModels(
      [base({ model_id: 'A', memory: { vram_max_mib: null } })],
      { max_vram_mib: 4096, available_only: false },
    )
    assert.equal(result.recommendations[0].memory_fit, 'unknown')
    assert.ok(result.recommendations[0].warnings.some((w) => w.includes('VRAM mesurée inconnue')))
  })

  it('en mode fast, la vitesse mesurée prime sur le score', () => {
    const slow = base({ model_id: 'SLOW', intelligence: { score: 9, rank: 1 }, memory: { vram_max_mib: 5000, ram_max_mib: 12000, median_seconds: 50 } })
    const quick = base({ model_id: 'QUICK', intelligence: { score: 4, rank: 2 }, memory: { vram_max_mib: 5000, ram_max_mib: 12000, median_seconds: 8 } })
    const result = recommendModels([slow, quick], { quality: 'fast', available_only: false })
    assert.deepEqual(result.recommendations.map((r) => r.model_id), ['QUICK', 'SLOW'])
    assert.equal(result.recommendations[0].score, 4) // le score reste la qualité mesurée
    assert.equal(result.recommendations[0].rank_key, undefined)
  })

  it('ne recommande pas un modèle absent quand available_only est vrai', () => {
    const result = recommendModels([base({ model_id: 'A', availability: 'missing' })], {})
    assert.equal(result.recommendations.length, 0)
    assert.ok(result.notes.some((n) => n.includes('Aucun modèle')))
  })

  it('signale une catégorie non mesurée pour un modèle', () => {
    const result = recommendModels([base({ model_id: 'C' })], { category: 'D01' }, categories)
    assert.ok(result.recommendations[0].warnings.some((w) => w.includes('non mesurée')))
  })

  it('retrouve les catégories d’un modèle du catalogue via son profil AI-Lab', () => {
    const result = recommendModels(
      [base({ model_id: 'juggernaut-xl-v9', ai_lab_profile: 'Juggernaut_XL_v9' })],
      { category: 'D01', available_only: false },
      new Map([['Juggernaut_XL_v9', [{ id: 'D01', name: 'Photorealism', appreciation: 'FORT', indicator: 7, measured: true }]]]),
    )
    assert.equal(result.recommendations[0].category_score, 7)
  })
})
