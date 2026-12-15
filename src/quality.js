export function qualityLabel(count, expected, stale = false) {
  if (stale) return 'Stale data'
  if (count < 5) return 'Limited sample'
  if (count < expected) return 'Partial coverage'
  return 'Complete coverage'
}

export function selectionQuality(stats, expected, weighted, stale) {
  const count = weighted ? stats.rows.reduce((n, t) => n + (t.reserve > 0 ? 1 : 0), 0) : stats.all.total
  return qualityLabel(count, expected, stale)
}
