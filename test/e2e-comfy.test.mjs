/**
 * Real end-to-end test against a running ComfyUI.
 *
 * Disabled by default; run it explicitly once ComfyUI is up:
 *
 *   $env:COMFYUI_E2E='1'
 *   $env:COMFYUI_PORT='8191'
 *   $env:AI_LAB_DATA_PATH='...\AI_LAB\04_MASTER_REPORT'
 *   $env:AI_WORKFLOWS_ROOT='...\Image Generation MCP\workflows'
 *   $env:AI_OUTPUT_ROOT='...\Image Generation MCP\outputs'
 *   $env:AI_TEMP_ROOT='...\Image Generation MCP\.state'
 *   node --test test/e2e-comfy.test.mjs
 *
 * It generates ONE small SDXL image (512x512, 8 steps) - not a benchmark.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const ENABLED = process.env.COMFYUI_E2E === '1'

function startServer() {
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
  const nextMessage = () => (queue.length > 0 ? Promise.resolve(queue.shift()) : new Promise((resolve) => waiters.push(resolve)))
  let nextId = 0
  const request = async (method, params = {}) => {
    const id = ++nextId
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    const message = await nextMessage()
    assert.equal(message.id, id)
    return message
  }
  return {
    request,
    callTool: async (name, args = {}) => (await request('tools/call', { name, arguments: args })).result,
    stop: () => new Promise((resolve) => { child.once('exit', resolve); child.stdin.end() }),
  }
}

const parse = (result) => JSON.parse(result.content[0].text)

describe('bout en bout avec ComfyUI réel', { skip: !ENABLED }, () => {
  it('découvre, recommande, génère une image et la récupère', async () => {
    const server = startServer()
    try {
      await server.request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'e2e', version: '0' },
      })

      const status = parse(await server.callTool('get_backend_status'))
      assert.equal(status.reachable, true, `ComfyUI injoignable : ${status.error}`)

      const list = parse(await server.callTool('list_models', { available_only: true }))
      assert.ok(list.count > 0, 'aucun modèle disponible dans ComfyUI')

      const recommendation = parse(await server.callTool('recommend_model', { quality: 'balanced', available_only: true }))
      assert.ok(recommendation.recommendations.length > 0, 'aucune recommandation')
      const modelId = recommendation.recommendations[0].model_id

      const submitted = parse(await server.callTool('generate_image', {
        model_id: modelId,
        prompt: 'a red apple on a wooden table, soft light',
        negative_prompt: 'blurry',
        number_of_images: 1,
        seed: 1234,
        seed_strategy: 'fixed',
        width: 512,
        height: 512,
        steps: 8,
      }))
      assert.ok(submitted.job_id)

      let job = null
      const deadline = Date.now() + 300_000
      while (Date.now() < deadline) {
        job = parse(await server.callTool('get_job_status', { job_id: submitted.job_id }))
        if (['completed', 'failed', 'cancelled'].includes(job.status)) break
        await new Promise((resolve) => setTimeout(resolve, 2_000))
      }
      assert.equal(job?.status, 'completed', `job ${job?.status} : ${job?.error ?? ''}`)

      const result = parse(await server.callTool('get_job_result', { job_id: submitted.job_id }))
      assert.ok(result.outputs.length >= 1)
      assert.ok(existsSync(result.outputs[0].path))
      assert.equal(result.outputs[0].seed, 1234)

      const image = await server.callTool('get_generated_image', { job_id: submitted.job_id, index: 0 })
      assert.equal(image.content[0].type, 'image')
      assert.equal(image.content[0].mimeType, 'image/png')
    } finally {
      await server.stop()
    }
  })

  it('génère plusieurs images avec des seeds différentes sans requêtes manuelles', async () => {
    const server = startServer()
    try {
      await server.request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'e2e-multi', version: '0' },
      })
      const list = parse(await server.callTool('list_models', { available_only: true, task: 'generation' }))
      assert.ok(list.count > 0, 'aucun modèle générable disponible')
      const modelId = list.models[0].model_id

      const submitted = parse(await server.callTool('generate_image', {
        model_id: modelId,
        prompt: 'a blue ceramic mug on a shelf',
        number_of_images: 2,
        seed: 100,
        seed_strategy: 'vary',
        width: 512,
        height: 512,
        steps: 6,
      }))

      let job = null
      const deadline = Date.now() + 420_000
      while (Date.now() < deadline) {
        job = parse(await server.callTool('get_job_status', { job_id: submitted.job_id }))
        if (['completed', 'failed', 'cancelled'].includes(job.status)) break
        await new Promise((resolve) => setTimeout(resolve, 2_000))
      }
      assert.equal(job?.status, 'completed', `job ${job?.status} : ${job?.error ?? ''}`)

      const result = parse(await server.callTool('get_job_result', { job_id: submitted.job_id }))
      assert.equal(result.outputs.length, 2)
      assert.deepEqual(result.outputs.map((o) => o.seed), [100, 101])
      assert.notEqual(result.outputs[0].path, result.outputs[1].path)
    } finally {
      await server.stop()
    }
  })
})
