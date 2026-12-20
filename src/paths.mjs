/**
 * Path safety: every file the MCP writes or reads on request stays inside an
 * explicitly configured root. No exception, no ".." shortcut.
 */
import { isAbsolute, relative, resolve } from 'node:path'

export function resolveWithin(root, candidate, label = 'chemin') {
  if (!root) throw new Error(`Répertoire autorisé non configuré pour : ${label}`)
  const resolvedRoot = resolve(root)
  const resolved = resolve(resolvedRoot, candidate ?? '')
  const rel = relative(resolvedRoot, resolved)
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`Chemin hors du répertoire autorisé (${label}) : ${candidate}`)
  }
  return resolved
}

export function safeFileName(name, fallback = 'file') {
  const cleaned = String(name ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\.+$/, '')
    .slice(0, 180)
  return cleaned || fallback
}
