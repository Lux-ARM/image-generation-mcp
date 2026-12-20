/**
 * Real MCP protocol test: spawns the STDIO server and talks JSON-RPC to it,
 * with ComfyUI deliberately unreachable (port 1).
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

function startServer() {
  const temp = mkdtempSync(join(tmpdir(), 'mcp-gw-'))
  const env = {
    ...process.env,
    COMFYUI_HOST: '127.0.0.1',
    COMFYUI_PORT: '1',
    COMFYUI_BASE_URL: '',
    AI_LAB_DATA_PATH: join(HERE, 'fixtures', 'ai-lab'),
    // Chemin inexistant : le test exerce le registre historique, pas le catalogue.
    AI_MODEL_CATALOG_PATH: join(HERE, 'fixtures', 'catalogue-absent.json'),
    AI_WORKFLOWS_ROOT: join(HERE, 'fixtures', 'workflows'),
    AI_MODELS_REGISTRY_PATH: join(HERE, 'fixtures', 'registry.json'),
    AI_OUTPUT_ROOT: join(temp, 'out'),
    AI_TEMP_ROOT: join(temp, 'temp'),
    AI_MAX_CONCURRENT_JOBS: '1',
    AI_JOB_POLL_INTERVAL: '200',
    AI_DEFAULT_TIMEOUT: '20000',
    AI_LOG_LEVEL: 'error',
  }
  const child = spawn(process.execPath, [join(ROOT, 'src', 'server.mjs')], {
    cwd: ROOT,
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let buffer = ''
  let stderr = ''
  const queue = []
  const waiters = []
  child.stderr.on('data', (d) => { stderr += d.toString() })
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString()
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (!line) continue
      const message = JSON.parse(line) // any non-JSON output fails the test here
      const waiter = waiters.shift()
      if (waiter) waiter(message)
      else queue.push(message)
    }
  })
  const nextMessage = () => (queue.length > 0
    ? Promise.resolve(queue.shift())
    : new Promise((resolve) => waiters.push(resolve)))
  let nextId = 0
  const request = async (method, params = {}) => {
    const id = ++nextId
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    const message = await nextMessage()
    assert.equal(message.id, id, `réponse attendue pour ${method}`)
    return message
  }
  const notify = (method, params = {}) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`)
  }
  return {
    request,
    notify,
    stderr: () => stderr,
    stop: () => new Promise((resolve) => {
      child.once('exit', resolve)
      child.stdin.end()
    }),
  }
}

describe('serveur MCP (STDIO, sans ComfyUI)', () => {
  let server
  before(async () => {
    server = startServer()
    const init = await server.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '0.0.0' },
    })
    assert.equal(init.result.protocolVersion, '2025-06-18')
    assert.equal(init.result.serverInfo.name, 'localforge-mcp-gateway')
    assert.deepEqual(init.result.capabilities, { tools: {} })
    server.notify('notifications/initialized')
  })
  after(async () => {
    if (server) await server.stop()
  })

  it('déclare les 17 outils avec un schéma d’entrée', async () => {
    const response = await server.request('tools/list')
    const tools = response.result.tools
    assert.equal(tools.length, 17)
    for (const tool of tools) {
      assert.ok(tool.name)
      assert.ok(tool.description)
      assert.equal(tool.inputSchema.type, 'object')
    }
    const names = tools.map((t) => t.name)
    for (const expected of ['list_models', 'get_model_intelligence', 'recommend_model', 'generate_image', 'get_job_status', 'get_job_result', 'get_backend_status']) {
      assert.ok(names.includes(expected), expected)
    }
  })

  const call = async (name, args = {}) => {
    const response = await server.request('tools/call', { name, arguments: args })
    return response.result
  }
  const json = (result) => JSON.parse(result.content[0].text)

  it('liste les modèles connus avec une disponibilité honnête', async () => {
    const result = await call('list_models')
    assert.equal(result.isError, undefined)
    const data = json(result)
    assert.equal(data.count, 2)
    assert.deepEqual(data.models.map((m) => m.model_id).sort(), ['Model_A', 'Model_B'])
    assert.ok(data.models.every((m) => m.availability === 'unknown'))
  })

  it('expose l’intelligence AI-Lab consolidée', async () => {
    const data = json(await call('get_model_intelligence', { model_id: 'Model_A' }))
    assert.equal(data.intelligence.score, 6.5)
    assert.equal(data.intelligence.rank, 1)
    assert.equal(data.categories.length, 2)
    const d02 = data.categories.find((c) => c.id === 'D02')
    assert.equal(d02.measured, false)
    assert.equal(d02.campaigns.V3.mean, 3)
    assert.ok(data.documented_limits.some((l) => l.category === 'Landscapes'))
  })

  it('recommande à partir des compétences mesurées', async () => {
    const data = json(await call('recommend_model', { category: 'D01', available_only: false }))
    assert.equal(data.recommendations[0].model_id, 'Model_A')
    assert.equal(data.recommendations[0].category_score, 7.5)
  })

  it('décrit un backend injoignable sans mentir sur le modèle chargé', async () => {
    const data = json(await call('get_backend_status'))
    assert.equal(data.reachable, false)
    assert.equal(data.loaded_model, null)
    assert.ok(data.loaded_model_note)
    assert.equal(data.models_known, 2)
  })

  it('refuse proprement une génération quand ComfyUI est injoignable', async () => {
    const result = await call('generate_image', { model_id: 'Model_A', prompt: 'un chat' })
    assert.equal(result.isError, true)
    assert.match(json(result).error, /injoignable/)
  })

  it('refuse un modèle inconnu avec une erreur explicite', async () => {
    const result = await call('get_model_details', { model_id: 'nope' })
    assert.equal(result.isError, true)
    assert.match(json(result).error, /Modèle inconnu/)
  })

  it('n’accepte pas de chemin hors de AI_OUTPUT_ROOT', async () => {
    const result = await call('get_generated_image', { path: '../../secret.png' })
    assert.equal(result.isError, true)
    assert.match(json(result).error, /hors du répertoire autorisé/)
  })

  it('améliore un prompt localement en conservant l’original', async () => {
    const data = json(await call('enhance_prompt', { prompt: 'un chat', style: 'photo', lighting: 'golden hour' }))
    assert.equal(data.original, 'un chat')
    assert.ok(data.enhanced.startsWith('un chat'))
    assert.ok(data.enhanced.includes('golden hour'))
    assert.equal(data.engine, 'local-template')
  })

  it('refuse de démarrer ou arrêter un backend non autorisé', async () => {
    const start = await call('start_backend')
    assert.equal(start.isError, true)
    assert.match(json(start).error, /refusé/)
    const stop = await call('stop_backend')
    assert.equal(stop.isError, true)
    assert.match(json(stop).error, /Aucun processus ComfyUI géré/)
  })

  it('ne prétend pas avoir chargé un modèle', async () => {
    const data = json(await call('load_model', { model_id: 'Model_A' }))
    assert.equal(data.loaded, false)
    assert.equal(data.supported, false)
    assert.ok(data.note.includes('pas de préchargement fiable'))
  })

  it('gère les jobs inconnus sans planter', async () => {
    const list = json(await call('list_jobs'))
    assert.deepEqual(list.jobs, [])
    const status = await call('get_job_status', { job_id: 'job_inconnu' })
    assert.equal(status.isError, true)
    assert.match(json(status).error, /Job inconnu/)
  })

  it('répond aux méthodes inconnues par -32601', async () => {
    const response = await server.request('resources/list')
    assert.equal(response.error.code, -32601)
  })
})
