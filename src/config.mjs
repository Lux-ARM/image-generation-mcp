/**
 * External configuration for the MCP gateway.
 *
 * No user path is hard-coded: everything comes from environment variables
 * (optionally completed by a .env file). Real environment variables always
 * win over the file. Missing variables are reported, never guessed.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** Parse a .env file: KEY=VALUE, # comments, optional quotes. */
export function parseDotEnv(text) {
  const out = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    out[key] = value
  }
  return out
}

/** Merge a .env file under the real environment (real env wins). */
export function withDotEnv(env = process.env, filePath = env.AI_MCP_ENV_FILE || '.env') {
  if (!filePath || !existsSync(filePath)) return { ...env }
  try {
    const fileValues = parseDotEnv(readFileSync(filePath, 'utf8'))
    return { ...fileValues, ...env }
  } catch {
    return { ...env }
  }
}

function asInt(value, fallback, min = 0) {
  const n = Number.parseInt(value ?? '', 10)
  return Number.isFinite(n) && n >= min ? n : fallback
}

function asBool(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value ?? '').toLowerCase())
}

function asPath(value) {
  const trimmed = String(value ?? '').trim()
  return trimmed ? resolve(trimmed) : null
}

/**
 * AI_LAB_DATA_PATH may point either at the AI_LAB folder or directly at
 * 04_MASTER_REPORT. Both are accepted; the folder that really holds
 * MODEL_INTELLIGENCE.json is the one used.
 */
export function resolveAiLabDataDir(raw) {
  const base = asPath(raw)
  if (!base) return null
  if (existsSync(join(base, 'MODEL_INTELLIGENCE.json'))) return base
  const nested = join(base, '04_MASTER_REPORT')
  if (existsSync(join(nested, 'MODEL_INTELLIGENCE.json'))) return nested
  return base
}

export function loadConfig(env = process.env) {
  const host = env.COMFYUI_HOST?.trim() || '127.0.0.1'
  const port = asInt(env.COMFYUI_PORT, 8188, 1)
  const baseUrl = env.COMFYUI_BASE_URL?.trim() || `http://${host}:${port}`
  return {
    comfy: {
      host,
      port,
      baseUrl: baseUrl.replace(/\/+$/, ''),
      autostart: asBool(env.COMFYUI_AUTOSTART),
      executablePath: asPath(env.COMFYUI_EXECUTABLE_PATH),
      installPath: asPath(env.COMFYUI_INSTALL_PATH),
      args: String(env.COMFYUI_ARGS ?? '').trim() ? String(env.COMFYUI_ARGS).trim().split(/\s+/) : [],
    },
    models: {
      root: asPath(env.AI_MODELS_ROOT),
      extraPaths: String(env.AI_MODELS_EXTRA_PATHS ?? '')
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => resolve(s)),
      registryPath: asPath(env.AI_MODELS_REGISTRY_PATH),
      catalogPath: asPath(env.AI_MODEL_CATALOG_PATH ?? env.MODEL_CATALOG_PATH),
      aiLabDataPath: resolveAiLabDataDir(env.AI_LAB_DATA_PATH),
      workflowsRoot: asPath(env.AI_WORKFLOWS_ROOT),
    },
    output: {
      root: asPath(env.AI_OUTPUT_ROOT),
      tempRoot: asPath(env.AI_TEMP_ROOT),
    },
    execution: {
      maxConcurrentJobs: asInt(env.AI_MAX_CONCURRENT_JOBS, 1, 1),
      defaultTimeoutMs: asInt(env.AI_DEFAULT_TIMEOUT, 600_000, 1_000),
      pollIntervalMs: asInt(env.AI_JOB_POLL_INTERVAL, 2_000, 100),
      maxImagesPerRequest: asInt(env.AI_MAX_IMAGES_PER_REQUEST, 4, 1),
    },
    logLevel: (env.AI_LOG_LEVEL || 'info').toLowerCase(),
  }
}

function readableDir(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * Startup checks. Returns explicit errors/warnings instead of throwing, so the
 * MCP server always starts and each tool can say what is missing.
 */
export function validateConfig(cfg) {
  const errors = []
  const warnings = []

  if (!cfg.models.aiLabDataPath) {
    warnings.push('AI_LAB_DATA_PATH absent : les outils d\'intelligence AI-Lab seront indisponibles.')
  } else if (!existsSync(join(cfg.models.aiLabDataPath, 'MODEL_INTELLIGENCE.json'))) {
    errors.push(`AI_LAB_DATA_PATH ne contient pas MODEL_INTELLIGENCE.json : ${cfg.models.aiLabDataPath}`)
  }
  if (!cfg.models.workflowsRoot) {
    warnings.push('AI_WORKFLOWS_ROOT absent : aucune génération ne sera possible.')
  } else if (!readableDir(cfg.models.workflowsRoot)) {
    errors.push(`AI_WORKFLOWS_ROOT n\'est pas un dossier lisible : ${cfg.models.workflowsRoot}`)
  }
  if (!cfg.output.root) {
    warnings.push('AI_OUTPUT_ROOT absent : les jobs de génération seront refusés.')
  }
  if (!cfg.output.tempRoot) {
    warnings.push('AI_TEMP_ROOT absent : les jobs de génération seront refusés.')
  }
  if (cfg.models.root && !readableDir(cfg.models.root)) {
    warnings.push(`AI_MODELS_ROOT n\'est pas un dossier lisible : ${cfg.models.root}`)
  }
  if (cfg.models.registryPath && !existsSync(cfg.models.registryPath)) {
    warnings.push(`AI_MODELS_REGISTRY_PATH introuvable : ${cfg.models.registryPath}`)
  }
  if (cfg.comfy.autostart && !cfg.comfy.executablePath) {
    warnings.push('COMFYUI_AUTOSTART=true mais COMFYUI_EXECUTABLE_PATH est vide : start_backend restera refusé.')
  }
  return { ok: errors.length === 0, errors, warnings }
}
