/**
 * Régression : la disponibilité ComfyUI doit suivre l'état réel du backend
 * (arrêt → démarrage → arrêt) sans redémarrer le MCP, avec un cache de 30 s.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createTools } from '../src/tools.mjs'

function fakeComfy() {
  return {
    reachable: true,
    checkpoints: [],
    inventoryCalls: [],
    async status() {
      return {
        reachable: this.reachable,
        base_url: 'http://test',
        host: '127.0.0.1',
        port: 1,
        version: this.reachable ? '0.48.0' : null,
        devices: [],
        queue: { running: 0, pending: 0 },
        error: this.reachable ? null : 'injoignable',
      }
    },
    async inventory(options = {}) {
      this.inventoryCalls.push(options)
      if (!this.reachable) return null
      return { checkpoints: this.checkpoints, unets: [], clips: [], vaes: [], loras: [] }
    },
  }
}

const record = () => ({
  model_id: 'm1',
  name: 'M1',
  family: 'SDXL',
  architecture: 'sdxl_checkpoint',
  quantization: null,
  comfy_name: 'a.safetensors',
  primary_weight: null,
  availability: 'unknown',
  capabilities: ['text-to-image'],
  workflow_ids: [],
  in_ai_lab: false,
  intelligence: {},
  memory: {},
  limits: [],
})

describe('disponibilité dynamique', () => {
  it('suit ComfyUI arrêté → démarré → arrêté, sans redémarrage du MCP, cache 30 s respecté', async () => {
    const realNow = Date.now
    let offset = 0
    Date.now = () => realNow() + offset
    try {
      const comfy = fakeComfy()
      const records = [record()]
      const tools = createTools({
        config: { output: { root: null, tempRoot: null }, models: {}, comfy: {}, execution: { maxConcurrentJobs: 1 } },
        comfy,
        workflows: [],
        records,
        aiLab: null,
        jobs: { runningCount: 0, jobs: new Map() },
      })
      const list = async () => (await tools.call('list_models', {})).models[0].availability

      // Backend joignable, poids absent : « missing », pas « unknown ».
      assert.equal(await list(), 'missing')
      // L'inventaire est relu sans le cache /object_info du processus.
      assert.deepEqual(comfy.inventoryCalls.at(-1), { force: true })

      // Dans la fenêtre de 30 s, aucun nouvel appel à ComfyUI.
      const callsBefore = comfy.inventoryCalls.length
      assert.equal(await list(), 'missing')
      assert.equal(comfy.inventoryCalls.length, callsBefore)

      // Le poids devient visible après un rafraîchissement.
      comfy.checkpoints = ['a.safetensors']
      offset += 31_000
      assert.equal(await list(), 'available')

      // ComfyUI s'arrête : plus jamais un « available » périmé.
      comfy.reachable = false
      offset += 31_000
      assert.equal(await list(), 'unknown')

      // ComfyUI redémarre : détecté de nouveau.
      comfy.reachable = true
      offset += 31_000
      assert.equal(await list(), 'available')
    } finally {
      Date.now = realNow
    }
  })
})

describe('profil AI-Lab du catalogue', () => {
  it('résout le profil par ai_lab_profile (et non par model_id) dans get_model_info et get_model_intelligence', async () => {
    const comfy = fakeComfy()
    const tools = createTools({
      config: { output: { root: null, tempRoot: null }, models: {}, comfy: {}, execution: { maxConcurrentJobs: 1 } },
      comfy,
      workflows: [],
      records: [{ ...record(), model_id: 'juggernaut-xl-v9', ai_lab_profile: 'Juggernaut_XL_v9' }],
      aiLab: {
        profiles: { Juggernaut_XL_v9: { model_name: 'Juggernaut XL v9', global: { score: 6.8, rank: 1 }, technical: {} } },
        categories: new Map([['Juggernaut_XL_v9', [{ id: 'D01', name: 'Photorealism', measured: true, appreciation: 'FORT' }]]]),
      },
      jobs: { runningCount: 0, jobs: new Map() },
    })
    const info = await tools.call('get_model_info', { model_id: 'juggernaut-xl-v9' })
    assert.equal(info.ai_lab_profile?.display_name, 'Juggernaut XL v9')
    const intelligence = await tools.call('get_model_intelligence', { model_id: 'juggernaut-xl-v9' })
    assert.equal(intelligence.intelligence.score, 6.8)
    assert.equal(intelligence.categories[0].id, 'D01')
    assert.equal(intelligence.nsfw.not_measured, true)
  })
})
