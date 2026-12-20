import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig, parseDotEnv, resolveAiLabDataDir, validateConfig, withDotEnv } from '../src/config.mjs'

describe('config', () => {
  it('lit un .env simple (commentaires, guillemets)', () => {
    const parsed = parseDotEnv('# commentaire\nA=1\nB="deux mots"\nC=\'x\'\ninvalid\n')
    assert.deepEqual(parsed, { A: '1', B: 'deux mots', C: 'x' })
  })

  it('les variables réelles priment sur le .env', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcp-env-'))
    const file = join(dir, '.env')
    writeFileSync(file, 'COMFYUI_PORT=9999\nAI_LOG_LEVEL=debug\n')
    const merged = withDotEnv({ COMFYUI_PORT: '1234' }, file)
    assert.equal(merged.COMFYUI_PORT, '1234')
    assert.equal(merged.AI_LOG_LEVEL, 'debug')
  })

  it('applique les valeurs par défaut sans aucune variable', () => {
    const cfg = loadConfig({})
    assert.equal(cfg.comfy.baseUrl, 'http://127.0.0.1:8188')
    assert.equal(cfg.execution.maxConcurrentJobs, 1)
    assert.equal(cfg.execution.defaultTimeoutMs, 600000)
    assert.equal(cfg.models.aiLabDataPath, null)
    assert.equal(cfg.output.root, null)
  })

  it('COMFYUI_BASE_URL prend le dessus, sans slash final', () => {
    const cfg = loadConfig({ COMFYUI_BASE_URL: 'http://127.0.0.1:8191///', COMFYUI_PORT: '9999' })
    assert.equal(cfg.comfy.baseUrl, 'http://127.0.0.1:8191')
    assert.equal(cfg.comfy.port, 9999)
  })

  it('résout AI_LAB_DATA_PATH vers AI_LAB ou vers 04_MASTER_REPORT', () => {
    const root = mkdtempSync(join(tmpdir(), 'mcp-ailab-'))
    const master = join(root, '04_MASTER_REPORT')
    mkdirSync(master, { recursive: true })
    writeFileSync(join(master, 'MODEL_INTELLIGENCE.json'), '{}')
    assert.equal(resolveAiLabDataDir(root), master)
    assert.equal(resolveAiLabDataDir(master), master)
  })

  it('signale les variables manquantes sans empêcher le démarrage', () => {
    const check = validateConfig(loadConfig({}))
    assert.equal(check.ok, true)
    assert.ok(check.warnings.some((w) => w.includes('AI_LAB_DATA_PATH')))
    assert.ok(check.warnings.some((w) => w.includes('AI_OUTPUT_ROOT')))
  })

  it('signale un AI_LAB_DATA_PATH invalide comme erreur', () => {
    const cfg = loadConfig({ AI_LAB_DATA_PATH: join(tmpdir(), 'n-existe-pas-404g20') })
    const check = validateConfig(cfg)
    assert.equal(check.ok, false)
    assert.ok(check.errors[0].includes('MODEL_INTELLIGENCE.json'))
  })
})
