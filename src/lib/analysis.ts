import type { Trade } from './types'
import { computeStats, net, type Stats, type StatsBasis } from './stats'

export const pnlOf = (basis: StatsBasis) => (basis === 'gross' ? (t: Trade) => t.pnl : net)

/** A way to split trades into groups (instrument, weekday, hour…). `order` keeps groups in a natural order. */
export interface Dimension {
  id: DimensionId
  name: string
  key: (t: Trade) => string
  label?: (key: string) => string
  /** Fixed list of keys in display order; groups not listed go at the end, sorted by name. */
  order?: string[]
}

export type DimensionId = 'root' | 'weekday' | 'hour' | 'session' | 'duration' | 'side' | 'month' | 'account' | 'qty'

const WEEKDAYS = ['Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota', 'Niedziela']
export const WEEKDAY_SHORT = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd']

/** 0 = Monday … 6 = Sunday, local time of entry */
export const weekdayOf = (ms: number) => (new Date(ms).getDay() + 6) % 7

const DURATIONS: [number, string][] = [
  [60, '< 1 min'],
  [5 * 60, '1–5 min'],
  [15 * 60, '5–15 min'],
  [30 * 60, '15–30 min'],
  [60 * 60, '30–60 min'],
  [2 * 3600, '1–2 h'],
  [Infinity, '> 2 h'],
]
export function durationBucket(t: Trade): string {
  const s = (t.exitTime - t.entryTime) / 1000
  return DURATIONS.find(([max]) => s < max)![1]
}

const nyHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
/** Futures session of the entry, by New York time (so it doesn't shift with Polish/US DST differences). */
export function sessionOf(ms: number): string {
  const parts = nyHour.formatToParts(new Date(ms))
  const h = Number(parts.find((p) => p.type === 'hour')!.value)
  const m = Number(parts.find((p) => p.type === 'minute')!.value)
  const x = h + m / 60
  if (x >= 9.5 && x < 16) return 'Nowy Jork (RTH)'
  if (x >= 3 && x < 9.5) return 'Londyn'
  if (x >= 18 || x < 3) return 'Azja'
  return 'Po sesji'
}
const SESSIONS = ['Azja', 'Londyn', 'Nowy Jork (RTH)', 'Po sesji']

const pad = (n: number) => String(n).padStart(2, '0')

export const DIMENSIONS: Dimension[] = [
  { id: 'root', name: 'Instrument', key: (t) => t.root },
  { id: 'weekday', name: 'Dzień tygodnia', key: (t) => String(weekdayOf(t.entryTime)), label: (k) => WEEKDAYS[+k], order: ['0', '1', '2', '3', '4', '5', '6'] },
  {
    id: 'hour', name: 'Godzina wejścia', key: (t) => pad(new Date(t.entryTime).getHours()), label: (k) => `${k}:00`,
    order: Array.from({ length: 24 }, (_, i) => pad(i)),
  },
  { id: 'session', name: 'Sesja', key: (t) => sessionOf(t.entryTime), order: SESSIONS },
  { id: 'duration', name: 'Czas trwania', key: durationBucket, order: DURATIONS.map(([, l]) => l) },
  { id: 'side', name: 'Kierunek', key: (t) => t.side, label: (k) => (k === 'long' ? 'Long' : 'Short'), order: ['long', 'short'] },
  { id: 'qty', name: 'Liczba kontraktów', key: (t) => String(t.qty), order: Array.from({ length: 100 }, (_, i) => String(i + 1)) },
  {
    id: 'month', name: 'Miesiąc', key: (t) => { const d = new Date(t.entryTime); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}` },
  },
  { id: 'account', name: 'Konto', key: (t) => t.account },
]
export const dim = (id: DimensionId) => DIMENSIONS.find((d) => d.id === id)!
export const labelOf = (d: Dimension, key: string) => (d.label ? d.label(key) : key)

export interface Group {
  key: string
  label: string
  trades: Trade[]
  stats: Stats
}

/** Split trades by a dimension; only groups that have trades, in the dimension's natural order. */
export function groupBy(trades: Trade[], d: Dimension, basis: StatsBasis): Group[] {
  const m = new Map<string, Trade[]>()
  for (const t of trades) {
    const k = d.key(t)
    const list = m.get(k)
    if (list) list.push(t)
    else m.set(k, [t])
  }
  const rank = (k: string) => {
    const i = d.order?.indexOf(k) ?? -1
    return i < 0 ? Infinity : i
  }
  return [...m.keys()]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'pl', { numeric: true }))
    .map((k) => ({ key: k, label: labelOf(d, k), trades: m.get(k)!, stats: computeStats(m.get(k)!, basis) }))
}

/** Every key the dimension can have among these trades, in order (for heatmap axes and filter lists). */
export function keysOf(trades: Trade[], d: Dimension): string[] {
  return groupBy(trades, d, 'net').map((g) => g.key)
}

export interface Cell {
  count: number
  pnl: number
  wins: number
}
/** Two-dimensional table of P&L, e.g. instrument × weekday. */
export function crossTab(trades: Trade[], rows: Dimension, cols: Dimension, basis: StatsBasis) {
  const val = pnlOf(basis)
  const cells = new Map<string, Cell>()
  for (const t of trades) {
    const k = `${rows.key(t)}\u0000${cols.key(t)}`
    const c = cells.get(k) ?? { count: 0, pnl: 0, wins: 0 }
    const p = val(t)
    c.count++
    c.pnl += p
    if (p > 0) c.wins++
    cells.set(k, c)
  }
  return {
    rowKeys: keysOf(trades, rows),
    colKeys: keysOf(trades, cols),
    get: (r: string, c: string) => cells.get(`${r}\u0000${c}`),
  }
}

/** Filter values per dimension; an empty/missing value means "all". */
export type Filters = Partial<Record<DimensionId, string>> & { from?: string; to?: string }

export function applyFilters(trades: Trade[], f: Filters): Trade[] {
  const active = DIMENSIONS.filter((d) => f[d.id])
  const from = f.from ? new Date(f.from + 'T00:00:00').getTime() : -Infinity
  const to = f.to ? new Date(f.to + 'T23:59:59.999').getTime() : Infinity
  return trades.filter((t) => t.entryTime >= from && t.entryTime <= to && active.every((d) => d.key(t) === f[d.id]))
}

export interface Point {
  time: number
  value: number
}
/** Cumulative P&L after each trade (by exit time) and drawdown from the running peak (≤ 0). */
export function equityAndDrawdown(trades: Trade[], basis: StatsBasis): { equity: Point[]; drawdown: Point[]; maxDrawdown: number } {
  const val = pnlOf(basis)
  const sorted = [...trades].sort((a, b) => a.exitTime - b.exitTime)
  let cum = 0
  let peak = 0
  let maxDd = 0
  const equity: Point[] = []
  const drawdown: Point[] = []
  for (const t of sorted) {
    cum += val(t)
    peak = Math.max(peak, cum)
    const dd = cum - peak
    maxDd = Math.min(maxDd, dd)
    equity.push({ time: t.exitTime, value: cum })
    drawdown.push({ time: t.exitTime, value: dd })
  }
  return { equity, drawdown, maxDrawdown: maxDd }
}

/** Longest runs of consecutive wins and losses (by exit time). */
export function streaks(trades: Trade[], basis: StatsBasis): { wins: number; losses: number } {
  const val = pnlOf(basis)
  let w = 0, l = 0, maxW = 0, maxL = 0
  for (const t of [...trades].sort((a, b) => a.exitTime - b.exitTime)) {
    const p = val(t)
    if (p > 0) { w++; l = 0 } else if (p < 0) { l++; w = 0 } else { w = 0; l = 0 }
    maxW = Math.max(maxW, w)
    maxL = Math.max(maxL, l)
  }
  return { wins: maxW, losses: maxL }
}

/** Histogram of trade results: evenly sized buckets around 0. */
export function distribution(trades: Trade[], basis: StatsBasis, buckets = 15): { from: number; to: number; count: number }[] {
  const vals = trades.map(pnlOf(basis))
  if (!vals.length) return []
  const min = Math.min(...vals, 0), max = Math.max(...vals, 0)
  const raw = (max - min) / buckets || 1
  // round the bucket size to a nice number (1, 2, 2.5, 5 × 10^n)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const size = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!
  const start = Math.floor(min / size) * size
  const n = Math.max(1, Math.ceil((max - start) / size + 1e-9))
  const out = Array.from({ length: n }, (_, i) => ({ from: start + i * size, to: start + (i + 1) * size, count: 0 }))
  for (const v of vals) out[Math.min(n - 1, Math.floor((v - start) / size))].count++
  return out
}
