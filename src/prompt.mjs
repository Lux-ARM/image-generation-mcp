/**
 * Optional, offline prompt enhancement.
 *
 * It is a deterministic template, NOT an LLM: no cloud call, no hidden model.
 * The original prompt is always returned untouched next to the enhanced one.
 */

const FAMILY_HINTS = {
  SDXL: 'high detail, sharp focus, balanced composition',
  'SD1.5': 'detailed, crisp, centered composition',
  DiT: 'clean composition, precise subject',
  Qwen: 'natural language description, precise details',
}

export function enhancePrompt({
  prompt,
  family = null,
  image_type = null,
  style = null,
  composition = null,
  lighting = null,
  details = null,
  negative = null,
} = {}) {
  const original = String(prompt ?? '').trim()
  if (!original) throw new Error('prompt vide')

  const segments = [original]
  const changes = []
  const add = (label, value) => {
    const v = String(value ?? '').trim()
    if (!v) return
    if (original.toLowerCase().includes(v.toLowerCase())) return
    segments.push(v)
    changes.push({ part: label, added: v })
  }

  add('type', image_type)
  add('style', style)
  add('composition', composition)
  add('lighting', lighting)
  add('details', details)
  const hint = family ? FAMILY_HINTS[family] : null
  if (hint && !original.toLowerCase().includes(hint.split(',')[0])) {
    segments.push(hint)
    changes.push({ part: 'qualité', added: hint })
  }

  const negatives = String(negative ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  return {
    original,
    enhanced: segments.join(', '),
    negative_prompt: negatives.length > 0 ? negatives.join(', ') : null,
    changes,
    engine: 'local-template',
    note: 'Amélioration déterministe, sans LLM ni service externe. Le prompt original est conservé.',
  }
}
