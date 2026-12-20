/**
 * Valide réellement chaque modèle du catalogue : une petite génération
 * text-to-image par modèle, suivie du job et de la récupération du résultat.
 *
 * Met à jour models.json (`execution_validated`, `validation`) UNIQUEMENT pour
 * les modèles dont une image valide a été produite.
 *
 * Usage : node scripts/validate_models.mjs [--only id1,id2]
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const MODELS = join(ROOT, 'models.json')
const only = process.argv.includes('--only')
  ? process.argv[process.argv.indexOf('--only') + 1].split(',')
  : null

const catalogue = JSON.parse(readFileSync(MODELS, 'utf8'))
const ids = catalogue.models.map((m) => m.id).filter((id) => !only || only.includes(id))

const child = spawn(process.execPath, [join(ROOT, 'src', 'server.mjs')], {
  cwd: ROOT,
  env: { ...process.env, AI_LOG_LEVEL: 'error' },
  stdio: ['pipe', 'pipe', 'pipe'],
})
let buffer = ''
const queue = []
const waiters = []
child.stdout.on('data', (chunk) => {
  buffer += chunk.toString()
  let index
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim()
    buffer = buffer.slice(index + 1)
    if (!line) continue
    const message = JSON.parse(line)
    const waiter = waiters.shift()
    if (waiter) waiter(message)
    else queue.push(message)
  }
})
const next = () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((r) => waiters.push(r)))
let id = 0
const request = async (method, params = {}) => {
  const myId = ++id
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: myId, method, params })}\n`)
  const message = await next()
  if (message.id !== myId) throw new Error(`réponse MCP inattendue ${message.id}`)
  return message
}
const call = async (name, args = {}) => {
  const response = await request('tools/call', { name, arguments: args })
  const result = response.result
  if (result.isError) throw new Error(JSON.parse(result.content[0].text).error)
  return JSON.parse(result.content[0].text)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'validate', version: '1' } })
const status = await call('get_backend_status')
if (!status.reachable) {
  console.error('ComfyUI injoignable :', status.error)
  process.exit(1)
}
console.log(`ComfyUI ${status.version} · ${ids.length} modèles à valider`)

const results = []
for (const modelId of ids) {
  const entry = catalogue.models.find((m) => m.id === modelId)
  const started = Date.now()
  try {
    const submitted = await call('generate_image', {
      model_id: modelId,
      prompt: 'a red apple on a wooden table, soft daylight, product photo',
      number_of_images: 1,
      seed: 4242,
      seed_strategy: 'fixed',
      width: 512,
      height: 512,
      steps: 8,
    })
    let job = null
    const deadline = Date.now() + 15 * 60_000
    while (Date.now() < deadline) {
      job = await call('get_job_status', { job_id: submitted.job_id })
      if (['completed', 'failed', 'cancelled'].includes(job.status)) break
      await sleep(3_000)
    }
    if (job?.status !== 'completed') throw new Error(`job ${job?.status} : ${job?.error ?? 'timeout'}`)
    const result = await call('get_job_result', { job_id: submitted.job_id })
    const image = result.outputs[0]
    if (!image || !existsSync(image.path) || statSync(image.path).size < 10_000) throw new Error('image absente ou trop petite')
    entry.execution_validated = true
    entry.validation = {
      date: new Date().toISOString(),
      comfyui: status.version,
      adapter: entry.adapter,
      result: 'passed',
      image: image.path,
      seconds: Math.round((Date.now() - started) / 1000),
    }
    results.push({ model: modelId, ok: true, seconds: entry.validation.seconds, image: image.path })
    console.log(`  OK   ${modelId} (${entry.validation.seconds}s)`)
  } catch (err) {
    entry.execution_validated = false
    entry.validation = {
      date: new Date().toISOString(),
      comfyui: status.version,
      adapter: entry.adapter,
      result: 'failed',
      error: err instanceof Error ? err.message : String(err),
    }
    results.push({ model: modelId, ok: false, error: entry.validation.error })
    console.log(`  ÉCHEC ${modelId} : ${entry.validation.error}`)
  }
  writeFileSync(MODELS, JSON.stringify(catalogue, null, 2) + '\n')
}

child.stdin.end()
const passed = results.filter((r) => r.ok).length
console.log(`\n${passed}/${results.length} modèles validés réellement.`)
writeFileSync(join(ROOT, 'VALIDATION_RESULTS.json'), JSON.stringify({ date: new Date().toISOString(), comfyui: status.version, results }, null, 2))
