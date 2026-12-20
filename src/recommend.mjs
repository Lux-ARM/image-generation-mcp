/**
 * Model recommendation from MEASURED competences and technical constraints.
 *
 * The global score alone is never the answer: a requested category weighs
 * more, memory limits exclude, unknown memory is reported as unknown (never
 * as "fits"), and a model without a compatible workflow is not recommended
 * for generation.
 */

export const CATEGORY_NAMES = {
  D01: 'Photorealism',
  D02: 'Landscapes',
  D03: 'Architecture & Interiors',
  D04: 'Anime & Illustration',
  D05: 'Fantasy & Concept Art',
  D06: 'Products & Objects',
  D07: 'Typography',
  D08: 'Anatomy & Interactions',
}

/** Accept "D01", "photorealism", "anime", ... and return a category id. */
export function normalizeCategory(value) {
  if (!value) return null
  const raw = String(value).trim()
  const upper = raw.toUpperCase()
  if (CATEGORY_NAMES[upper]) return upper
  const match = Object.entries(CATEGORY_NAMES).find(([, name]) =>
    name.toLowerCase().includes(raw.toLowerCase()) || raw.toLowerCase().includes(name.toLowerCase()))
  return match ? match[0] : null
}

const round = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null)

/**
 * @param {object[]} records                    from buildModelRecords
 * @param {object} query
 * @param {string} query.category             D01-D08, a name, or null
 * @param {string} query.task                 generation | edit | inpaint
 * @param {string} query.quality              best | balanced | fast
 * @param {number|null} query.max_vram_mib
 * @param {number|null} query.max_ram_mib
 * @param {boolean} query.available_only
 * @param {Map<string, object[]>} categories   model_id -> AI-Lab categories
 * @param {number} limit
 */
export function recommendModels(records, {
  category = null,
  task = 'generation',
  quality = 'balanced',
  max_vram_mib = null,
  max_ram_mib = null,
  available_only = true,
  limit = 3,
} = {}, categories = new Map()) {
  const categoryId = normalizeCategory(category)
  const notes = []
  if (category && !categoryId) notes.push(`Catégorie inconnue « ${category} » : ignorée, recommandation sur le score global.`)

  const rows = []
  for (const record of records) {
    const warnings = []
    if (available_only && record.availability !== 'available') {
      continue
    }
    if (task !== 'generation' && !record.capabilities.includes(task)) {
      continue
    }
    if (task === 'generation' && record.workflow_ids.length === 0) {
      continue
    }

    let fits = 'unknown'
    if (max_vram_mib != null) {
      if (record.memory.vram_max_mib == null) warnings.push('VRAM mesurée inconnue.')
      else if (record.memory.vram_max_mib > max_vram_mib) continue
      else fits = 'yes'
    }
    if (max_ram_mib != null) {
      if (record.memory.ram_max_mib == null) warnings.push('RAM mesurée inconnue.')
      else if (record.memory.ram_max_mib > max_ram_mib) continue
      else if (fits !== 'no') fits = 'yes'
    }

    const cats = categories.get(record.ai_lab_profile ?? record.model_id) ?? []
    const cat = categoryId ? cats.find((c) => c.id === categoryId) : null
    if (categoryId && !cat) warnings.push(`Compétence ${categoryId} non mesurée pour ce modèle.`)
    if (cat && !cat.measured) warnings.push(`${categoryId} non conclue (données insuffisantes) : valeur réelle mais non fiable.`)

    const categoryScore = cat?.measured ? cat.indicator : null
    const globalScore = record.intelligence.score
    const seconds = record.memory.median_seconds
    const basis = quality === 'best'
      ? (categoryScore ?? globalScore)
      : categoryScore != null && globalScore != null
        ? categoryScore * 0.7 + globalScore * 0.3
        : categoryScore ?? globalScore

    rows.push({
      model_id: record.model_id,
      name: record.name,
      score: round(basis),
      global_score: round(globalScore),
      category: categoryId,
      category_name: categoryId ? CATEGORY_NAMES[categoryId] : null,
      category_score: round(categoryScore),
      appreciation: cat?.appreciation ?? null,
      memory_fit: fits,
      vram_max_mib: record.memory.vram_max_mib,
      ram_max_mib: record.memory.ram_max_mib,
      median_seconds: seconds,
      workflow_ids: record.workflow_ids,
      warnings,
      // "fast" means fast: measured median time orders the list, quality only
      // breaks ties. Unknown speed goes last instead of counting as fast.
      rank_key: quality === 'fast' ? -(seconds ?? Number.POSITIVE_INFINITY) : (basis ?? -1),
    })
  }

  rows.sort((a, b) => b.rank_key - a.rank_key || a.model_id.localeCompare(b.model_id))
  const recommendations = rows
    .slice(0, Math.min(Math.max(limit, 1), 10))
    .map(({ rank_key: _rankKey, ...row }) => row)
  if (recommendations.length === 0) notes.push('Aucun modèle ne correspond aux contraintes (ou aucun n\'est disponible dans ComfyUI).')

  return {
    query: { category: categoryId ?? category, task, quality, max_vram_mib, max_ram_mib, available_only },
    recommendations,
    insufficient_data: recommendations.every((r) => r.score == null),
    notes,
  }
}
