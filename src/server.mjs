#!/usr/bin/env node
/**
 * AI-Lab MCP Gateway - STDIO server (JSON-RPC 2.0, one message per line).
 *
 * Protocol: MCP 2024-11-05 / 2025-03-26 / 2025-06-18 (tools only).
 * stdout carries ONLY protocol messages; every log goes to stderr.
 *
 * No dependency, no arbitrary shell tool, no path outside the configured roots.
 */
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import {
  loadConfig, validateConfig, withDotEnv,
} from './config.mjs'
import { createComfyClient } from './comfy.mjs'
import { loadWorkflows } from './workflows.mjs'
import {
  aiLabCategories, aiLabMapping, aiLabProfiles, buildModelRecords, loadLocalRegistry,
} from './registry.mjs'
import { JobManager } from './jobs.mjs'
import { createGenerationRunner } from './generation.mjs'
import { createTools } from './tools.mjs'
import { discoverModels, loadCatalogue, readJson } from './catalog.mjs'

const SERVER_NAME = 'image-generation-mcp'
const SERVER_VERSION = '0.1.0'
const SUPPORTED_PROTOCOLS = ['2024-11-05', '2025-03-26', '2025-06-18']
const LATEST_PROTOCOL = '2025-06-18'

const env = withDotEnv(process.env)
const config = loadConfig(env)
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 }
const log = (level, message, data) => {
  if ((LEVELS[level] ?? 20) < (LEVELS[config.logLevel] ?? 20)) return
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}${data ? ` ${JSON.stringify(data)}` : ''}`
  process.stderr.write(`${line}\n`)
}

const validation = validateConfig(config)
for (const warning of validation.warnings) log('warn', warning)
for (const error of validation.errors) log('error', error)

const comfy = createComfyClient(config.comfy)
const workflows = loadWorkflows(config.models.workflowsRoot)
const localRegistry = loadLocalRegistry(config.models.registryPath)
const aiLab = {
  profiles: aiLabProfiles(config.models.aiLabDataPath),
  categories: aiLabCategories(config.models.aiLabDataPath),
}
const mapping = aiLabMapping(config.models.aiLabDataPath)

// Startup inventory: short race so a stopped ComfyUI never delays the server.
const inventory = await Promise.race([
  comfy.inventory().catch(() => null),
  new Promise((resolve) => setTimeout(() => resolve(null), 2_500)),
])
// Primary path: the declarative catalogue. Legacy registry stays as fallback
// so existing installations and fixtures keep working unchanged.
const catalogue = loadCatalogue(config.models.catalogPath)
const catalogueRecords = discoverModels({
  catalogue,
  storageRoots: [config.models.root, ...config.models.extraPaths].filter(Boolean),
  profiles: aiLab.profiles,
  categories: aiLab.categories,
  comfyInventory: inventory,
})
const records = catalogueRecords.length > 0
  ? catalogueRecords
  : buildModelRecords({
      profiles: aiLab.profiles,
      mapping,
      categories: aiLab.categories,
      localModels: localRegistry.models,
      comfyInventory: inventory,
      workflows,
    })

const jobs = new JobManager({
  storePath: config.output.tempRoot ? join(config.output.tempRoot, 'jobs.json') : null,
  maxConcurrent: config.execution.maxConcurrentJobs,
  timeoutMs: config.execution.defaultTimeoutMs,
  log,
  run: createGenerationRunner({
    comfy,
    workflows,
    outputRoot: config.output.root ?? '',
    timeoutMs: config.execution.defaultTimeoutMs,
    pollIntervalMs: config.execution.pollIntervalMs,
    log,
  }),
})

const nsfwResults = config.models.aiLabDataPath
  ? readJson(join(config.models.aiLabDataPath, 'NSFW_BENCHMARK_V1', '09_REPORTS', 'RESULTS_NSFW_V1.json'))
  : null
const tools = createTools({ config, comfy, workflows, records, aiLab, jobs, nsfwResults, log })
for (const problem of tools.validateWorkflows()) log('warn', `Workflow : ${problem}`)
log('info', `${SERVER_NAME} prêt`, {
  models: records.length,
  workflows: workflows.filter((w) => !w.error).length,
  comfyui: config.comfy.baseUrl,
})

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

function result(id, value) {
  send({ jsonrpc: '2.0', id, result: value })
}

function error(id, code, message, data = undefined) {
  send({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } })
}

function toolContent(value) {
  if (value && typeof value === 'object' && value.__image) {
    return {
      content: [
        { type: 'image', data: value.__image.data, mimeType: value.__image.mimeType },
        { type: 'text', text: JSON.stringify(value.metadata ?? {}, null, 2) },
      ],
    }
  }
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    ...(value && typeof value === 'object' && !Array.isArray(value) ? { structuredContent: value } : {}),
  }
}

async function handleRequest(message) {
  const { id, method, params } = message
  if (method === 'initialize') {
    const requested = params?.protocolVersion
    result(id, {
      protocolVersion: SUPPORTED_PROTOCOLS.includes(requested) ? requested : LATEST_PROTOCOL,
      capabilities: { tools: {} },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      instructions: 'Image Generation MCP : passerelle locale de génération d\'images (et de médias à terme) via ComfyUI - découverte des modèles, intelligence AI-Lab, workflows et jobs asynchrones.',
    })
    return
  }
  if (method === 'ping') return result(id, {})
  if (method === 'tools/list') return result(id, { tools: tools.definitions() })
  if (method === 'tools/call') {
    const name = params?.name
    try {
      const value = await tools.call(name, params?.arguments ?? {})
      return result(id, toolContent(value))
    } catch (err) {
      log('warn', `Outil ${name} en erreur`, { error: err instanceof Error ? err.message : String(err) })
      return result(id, {
        content: [{
          type: 'text',
          text: JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
            ...(err?.details ? { details: err.details } : {}),
          }, null, 2),
        }],
        isError: true,
      })
    }
  }
  return error(id, -32601, `Méthode inconnue : ${method}`)
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
let chain = Promise.resolve()
rl.on('line', (line) => {
  const text = line.trim()
  if (!text) return
  let message
  try {
    message = JSON.parse(text)
  } catch {
    error(null, -32700, 'JSON invalide')
    return
  }
  const messages = Array.isArray(message) ? message : [message]
  for (const m of messages) {
    if (!m || typeof m !== 'object' || !('method' in m)) continue
    if (m.id === undefined || m.id === null) {
      // Notification (initialized, cancelled…): no response by protocol.
      if (m.method === 'notifications/cancelled') log('debug', 'Annulation reçue du client')
      continue
    }
    chain = chain.then(() => handleRequest(m)).catch((err) => {
      log('error', 'Erreur interne du serveur', { error: err instanceof Error ? err.message : String(err) })
      error(m.id, -32603, 'Erreur interne du serveur')
    })
  }
})
rl.on('close', () => {
  void (async () => {
    // Leave nothing running in ComfyUI behind a closed MCP session.
    const running = [...(jobs.controllers?.keys?.() ?? [])]
    if (running.length > 0) await comfy.interrupt().catch(() => {})
    for (const jobId of running) await jobs.cancel(jobId).catch(() => {})
    await chain.catch(() => {})
    process.exit(0)
  })()
})
