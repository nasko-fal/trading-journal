export type DateOrder = 'auto' | 'mdy' | 'dmy'

/** Parse "$1,234.50", "$(25.00)", "(25.00)", "-25", "1 234,50" into a number. */
export function parseMoney(v: unknown): number {
  if (typeof v === 'number') return v
  if (v == null) return NaN
  let s = String(v).trim()
  if (!s) return NaN
  let neg = false
  if (/^\(.*\)$/.test(s.replace(/[$\s]/g, '')) || s.includes('(')) neg = true
  if (s.startsWith('-') || s.startsWith('$-')) neg = true
  s = s.replace(/[$€£()\s-]/g, '')
  // European decimal comma: "1.234,50" or "25,00"
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else s = s.replace(/,/g, '')
  const n = parseFloat(s)
  return neg ? -n : n
}

export function parseNum(v: unknown): number {
  if (typeof v === 'number') return v
  if (v == null) return NaN
  const s = String(v).trim().replace(/\s/g, '')
  if (/^-?\d+,\d+$/.test(s)) return parseFloat(s.replace(',', '.'))
  return parseFloat(s.replace(/,/g, ''))
}

/**
 * Parse a platform timestamp into unix ms, interpreted in the browser's local time zone.
 * Supports ISO, "MM/DD/YYYY HH:mm[:ss] [AM|PM]", "DD.MM.YYYY HH:mm:ss", "YYYY-MM-DD HH:mm:ss".
 */
export function parseDate(v: unknown, order: DateOrder = 'auto'): number {
  if (v == null) return NaN
  const s = String(v).trim()
  if (!s) return NaN
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return Date.parse(s)
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T]?(\d{1,2})?:?(\d{2})?:?(\d{2})?(?:\.\d+)?$/)
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)).getTime()
  m = s.match(/^(\d{1,2})([/.-])(\d{1,2})\2(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(AM|PM)?$/i)
  if (!m) m = s.match(/^(\d{1,2})([/.-])(\d{1,2})\2(\d{2,4})()()()()$/)
  if (m) {
    let a = +m[1], b = +m[3]
    let year = +m[4]
    if (year < 100) year += 2000
    let dmy = order === 'dmy' || (order === 'auto' && (m[2] === '.' || a > 12))
    if (order === 'auto' && b > 12) dmy = false
    const month = dmy ? b : a
    const day = dmy ? a : b
    let h = +(m[5] || 0)
    const ampm = m[8]?.toUpperCase()
    if (ampm === 'PM' && h < 12) h += 12
    if (ampm === 'AM' && h === 12) h = 0
    return new Date(year, month - 1, day, h, +(m[6] || 0), +(m[7] || 0)).getTime()
  }
  return Date.parse(s)
}

/** Find a column by trying several header names, case/space-insensitive. */
export function col(row: Record<string, string>, ...names: string[]): string | undefined {
  const norm = (k: string) => k.toLowerCase().replace(/[\s_.\-/]/g, '')
  const keys = Object.keys(row)
  for (const n of names) {
    const k = keys.find((k) => norm(k) === norm(n))
    if (k !== undefined) return row[k]
  }
  return undefined
}

export function hasCols(headers: string[], ...names: string[]): boolean {
  const norm = (k: string) => k.toLowerCase().replace(/[\s_.\-/]/g, '')
  const set = new Set(headers.map(norm))
  return names.every((n) => set.has(norm(n)))
}

/** Small deterministic string hash (FNV-1a) for trade ids. */
export function hashId(...parts: (string | number)[]): string {
  let h = 0x811c9dc5
  const s = parts.join('|')
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36) + s.length.toString(36)
}
