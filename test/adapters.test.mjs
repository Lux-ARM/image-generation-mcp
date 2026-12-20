import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ADAPTERS, validateAdapter } from '../src/adapters.mjs'
import { buildAdapterPrompt } from '../src/engine.mjs'
import { discoverModels } from '../src/catalog.mjs'

const components = {
  checkpoint: 'demo.safetensors',
  diffusion_model: 'demo.gguf',
  text_encoder: 'enc.gguf',
  vae: 'vae.safetensors',
}
const base = { prompt: 'un chat', negative_prompt: 'flou', seed: 42, width: 512, height: 512, steps: 8, cfg: 1, sampler: 'euler', scheduler: 'normal' }

describe('adaptateurs de génération', () => {
  for (const [name, definition] of Object.entries(ADAPTERS)) {
    it(`${name} : graphe structurellement valide`, () => {
      const { prompt } = buildAdapterPrompt({ adapter: name, components, params: base, defaults: {} })
      const check = validateAdapter(name, prompt)
      assert.equal(check.ok, true, check.errors.join(' · '))
      // Les références de composants sont celles fournies, jamais codées en dur.
      const text = JSON.stringify(prompt)
      for (const role of definition.requires) assert.ok(text.includes(components[role]), role)
    })
  }

  it('refuse un paramètre non supporté', () => {
    assert.throws(() => buildAdapterPrompt({ adapter: 'sdxl', components, params: { ...base, lora: 'x' } }), /non supporté/)
  })

  it('refuse un composant manquant', () => {
    assert.throws(() => buildAdapterPrompt({ adapter: 'sdxl', components: {}, params: base }), /Composant manquant/)
  })

  it('applique les défauts du modèle puis les paramètres de l’agent', () => {
    const { applied } = buildAdapterPrompt({ adapter: 'sdxl', components, params: { prompt: 'x', seed: 1, steps: 12 }, defaults: { steps: 28, cfg: 7, width: 832, height: 1216, sampler: 'dpmpp_2m', scheduler: 'karras' } })
    assert.equal(applied.steps, 12)
    assert.equal(applied.cfg, 7)
  })
})

describe('découverte du catalogue', () => {
  it('distingue INSTALLED, READY et EXECUTABLE sans mentir', () => {
    const root = mkdtempSync(join(tmpdir(), 'lf-catalog-'))
    mkdirSync(join(root, 'checkpoints'), { recursive: true })
    writeFileSync(join(root, 'checkpoints', 'present.safetensors'), 'x')
    const catalogue = {
      models: [
        { id: 'present', name: 'Present', family: 'SDXL', adapter: 'sdxl', execution_validated: true,
          components: { checkpoint: { file: 'checkpoints/present.safetensors', comfy_name: 'present.safetensors' } } },
        { id: 'absent', name: 'Absent', family: 'SDXL', adapter: 'sdxl',
          components: { checkpoint: { file: 'checkpoints/absent.safetensors', comfy_name: 'absent.safetensors' } } },
        { id: 'installed-not-validated', name: 'Installed', family: 'SDXL', adapter: 'sdxl',
          components: { checkpoint: { file: 'checkpoints/present.safetensors', comfy_name: 'present.safetensors' } } },
      ],
    }
    const records = discoverModels({ catalogue, storageRoots: [root] })
    const byId = Object.fromEntries(records.map((r) => [r.model_id, r]))
    assert.deepEqual(byId.present.state, { installed: true, ready: true, executable: true })
    assert.deepEqual(byId.absent.state, { installed: false, ready: false, executable: false })
    assert.ok(byId.absent.missing_components[0].includes('checkpoint'))
    // Installé et prêt, mais jamais validé réellement : pas exécutable.
    assert.deepEqual(byId['installed-not-validated'].state, { installed: true, ready: true, executable: false })
  })
})
