import type {
  Insight, InsightCategory, InsightFilter, InsightRating, InsightReview, InsightStatus, Rule, Trade, Wellbeing, WellbeingField,
} from './types'
import { computeStats, dailyPnl, dayKey, type Stats, type StatsBasis } from './stats'
import { marketOf } from './thoughts'
import type { StrategyDoc, StrategyElement } from './playbook'

/**
 * Spostrzeżenia: notes to self that aren't about one market moment (that's the notebook), but about how I trade:
 * emotions, ideas, observations, mistakes and rules to test. Each can be checked against the trades,
 * come back after a while to ask if it still holds, and once confirmed become part of the strategy.
 */

export const INSIGHT_CATEGORIES: { id: InsightCategory; label: string; emoji: string; hint: string }[] = [
  { id: 'observation', label: 'Spostrzeżenie', emoji: '🔍', hint: 'Coś, co zauważyłem w swoim tradingu' },
  { id: 'emotion', label: 'Emocje', emoji: '💭', hint: 'Jak się czuję, co mną kieruje' },
  { id: 'idea', label: 'Pomysł', emoji: '💡', hint: 'Coś do sprawdzenia lub zmiany' },
  { id: 'mistake', label: 'Błąd', emoji: '⚠️', hint: 'Czego nie chcę powtarzać' },
  { id: 'hypothesis', label: 'Zasada do przetestowania', emoji: '🧪', hint: 'Kandydat na zasadę strategii' },
]
export const categoryOf = (c: InsightCategory) => INSIGHT_CATEGORIES.find((x) => x.id === c) ?? INSIGHT_CATEGORIES[0]

export const INSIGHT_RATINGS: { id: InsightRating; label: string; emoji: string }[] = [
  { id: 'plus', label: 'Na plus', emoji: '👍' },
  { id: 'neutral', label: 'Neutralnie', emoji: '•' },
  { id: 'minus', label: 'Na minus', emoji: '👎' },
]

export const INSIGHT_STATUS: Record<InsightStatus, { label: string; hint: string }> = {
  todo: { label: 'Do sprawdzenia', hint: 'Jeszcze nie testuję' },
  testing: { label: 'Testuję', hint: 'Sprawdzam w praktyce' },
  confirmed: { label: 'Potwierdzone', hint: 'Działa, można dodać do strategii' },
  rejected: { label: 'Odrzucone', hint: 'Nie działa albo nie ma sensu' },
}
export const STATUS_ORDER: InsightStatus[] = ['todo', 'testing', 'confirmed', 'rejected']

/** Categories that are worth testing, so they get a status. */
export const hasStatus = (c: InsightCategory) => c === 'idea' || c === 'hypothesis'

export const DAY_MS = 86_400_000
export const REMIND_OPTIONS: { days: number; label: string }[] = [
  { days: 0, label: 'Nie przypominaj' },
  { days: 7, label: 'Za tydzień' },
  { days: 14, label: 'Za 2 tygodnie' },
  { days: 30, label: 'Za miesiąc' },
  { days: 90, label: 'Za 3 miesiące' },
]

export const WELLBEING_FIELDS: { id: WellbeingField; label: string; low: string; high: string; emoji: string }[] = [
  { id: 'mood', label: 'Samopoczucie', low: 'fatalnie', high: 'świetnie', emoji: '🙂' },
  { id: 'sleep', label: 'Sen', low: 'słaby sen', high: 'dobry sen', emoji: '😴' },
  { id: 'stress', label: 'Stres', low: 'spokój', high: 'duży stres', emoji: '😬' },
]

export const newInsightId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`

/** Start of a local day (YYYY-MM-DD) in ms. */
export const dayStart = (day: string) => new Date(day + 'T00:00:00').getTime()

/** Reminder time for a choice made today: 8:00 local time, `days` from now. */
export function remindIn(days: number, now = Date.now()): number | undefined {
  if (!days) return undefined
  const d = new Date(now + days * DAY_MS)
  d.setHours(8, 0, 0, 0)
  return d.getTime()
}

/** Insights whose reminder is due, oldest reminder first. */
export const dueInsights = (list: Insight[], now = Date.now()) =>
  list.filter((i) => !i.deleted && i.remindAt !== undefined && i.remindAt <= now).sort((a, b) => a.remindAt! - b.remindAt!)

/** Answer to a reminder: stores it and sets the next reminder (or none). */
export function reviewInsight(i: Insight, holds: InsightReview['holds'], nextDays: number, now = Date.now()): Partial<Insight> {
  return { reviews: [...(i.reviews ?? []), { at: now, holds }], remindAt: remindIn(nextDays, now) }
}

// ---------- Checking an insight against the data ----------

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v)

/** Conditions that are set, so an empty filter can be told apart. */
export function filterIsEmpty(f?: InsightFilter): boolean {
  if (!f) return true
  return !(
    num(f.riskMax) || num(f.riskMin) || f.side || f.market || num(f.hourFrom) || num(f.hourTo) || f.weekdays?.length ||
    num(f.qtyMax) || num(f.holdMaxMin) || num(f.holdMinMin) || f.tag || f.confirmation || f.wellbeing
  )
}

/** Plain-language description of a filter, e.g. "SL ≤ 100 USD · Long · 15:30-17:00". */
export function describeFilter(f: InsightFilter): string {
  const out: string[] = []
  if (num(f.riskMin) && num(f.riskMax)) out.push(`SL ${f.riskMin}-${f.riskMax} USD`)
  else if (num(f.riskMax)) out.push(`SL ≤ ${f.riskMax} USD`)
  else if (num(f.riskMin)) out.push(`SL ≥ ${f.riskMin} USD`)
  if (f.side) out.push(f.side === 'long' ? 'Long' : 'Short')
  if (f.market) out.push(f.market)
  if (num(f.hourFrom) || num(f.hourTo)) out.push(`wejście ${f.hourFrom ?? 0}:00-${f.hourTo ?? 24}:00`)
  if (f.weekdays?.length) out.push(f.weekdays.map((d) => WEEKDAYS[d - 1]).join(', '))
  if (num(f.qtyMax)) out.push(`≤ ${f.qtyMax} kontr.`)
  if (num(f.holdMinMin) && num(f.holdMaxMin)) out.push(`w pozycji ${f.holdMinMin}-${f.holdMaxMin} min`)
  else if (num(f.holdMaxMin)) out.push(`w pozycji ≤ ${f.holdMaxMin} min`)
  else if (num(f.holdMinMin)) out.push(`w pozycji ≥ ${f.holdMinMin} min`)
  if (f.tag) out.push(`tag ${f.tag}`)
  if (f.confirmation) out.push(`potwierdzenie ${f.confirmation}`)
  if (f.wellbeing) {
    const w = WELLBEING_FIELDS.find((x) => x.id === f.wellbeing!.field)
    out.push(`${w?.label ?? f.wellbeing.field} ${f.wellbeing.op === 'gte' ? '≥' : '≤'} ${f.wellbeing.value}`)
  }
  return out.join(' · ')
}
export const WEEKDAYS = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt']

/**
 * Whether the trade matches the filter: true / false, or undefined when the trade lacks the data
 * a condition needs (no planned risk, no wellbeing for that day), so it can't be counted either way.
 */
export function matchesFilter(t: Trade, f: InsightFilter, wellbeing?: Map<string, Wellbeing>): boolean | undefined {
  let ok = true
  if (num(f.riskMax) || num(f.riskMin)) {
    if (!t.riskUsd || t.riskUsd <= 0) return undefined
    if (num(f.riskMax) && t.riskUsd > f.riskMax! + 1e-9) ok = false
    if (num(f.riskMin) && t.riskUsd < f.riskMin! - 1e-9) ok = false
  }
  if (f.wellbeing) {
    const v = wellbeing?.get(dayKey(t.entryTime))?.[f.wellbeing.field]
    if (!num(v)) return undefined
    if (f.wellbeing.op === 'gte' ? v! < f.wellbeing.value : v! > f.wellbeing.value) ok = false
  }
  if (f.side && t.side !== f.side) ok = false
  if (f.market && marketOf(t.root) !== marketOf(f.market)) ok = false
  const d = new Date(t.entryTime)
  const hour = d.getHours() + d.getMinutes() / 60
  if (num(f.hourFrom) && hour < f.hourFrom!) ok = false
  if (num(f.hourTo) && hour >= f.hourTo!) ok = false
  if (f.weekdays?.length && !f.weekdays.includes(((d.getDay() + 6) % 7) + 1)) ok = false
  if (num(f.qtyMax) && t.qty > f.qtyMax!) ok = false
  const holdMin = (t.exitTime - t.entryTime) / 60_000
  if (num(f.holdMaxMin) && holdMin > f.holdMaxMin!) ok = false
  if (num(f.holdMinMin) && holdMin < f.holdMinMin!) ok = false
  if (f.tag && !(t.tags ?? []).some((x) => x.toLowerCase() === f.tag!.toLowerCase().replace(/^#/, ''))) ok = false
  if (f.confirmation && !(t.confirmations ?? []).includes(f.confirmation)) ok = false
  return ok
}

export interface Verification {
  match: Stats
  rest: Stats
  /** Trades that couldn't be judged (missing planned risk or wellbeing) */
  unknown: number
  /** Trades considered (after the "since the entry" cut) */
  considered: number
  /** Simple verdict on the average result per trade */
  verdict: 'better' | 'worse' | 'same' | 'few'
}

/** Below this many matching trades the numbers are shown, but no verdict. */
export const MIN_TRADES = 10

/** Trades the insight is about vs all the other ones. */
export function verifyInsight(
  i: Pick<Insight, 'day' | 'filter'>, trades: Trade[], wellbeing: Wellbeing[] = [], basis: StatsBasis = 'net',
): Verification | undefined {
  const f = i.filter
  if (!f || filterIsEmpty(f)) return undefined
  const wb = new Map(wellbeing.map((w) => [w.day, w]))
  const from = f.sinceEntry ? dayStart(i.day) : -Infinity
  const pool = trades.filter((t) => t.entryTime >= from)
  const match: Trade[] = []
  const rest: Trade[] = []
  let unknown = 0
  for (const t of pool) {
    const m = matchesFilter(t, f, wb)
    if (m === undefined) unknown++
    else (m ? match : rest).push(t)
  }
  const a = computeStats(match, basis)
  const b = computeStats(rest, basis)
  let verdict: Verification['verdict'] = 'few'
  if (match.length >= MIN_TRADES && rest.length >= MIN_TRADES) {
    const diff = a.expectancy - b.expectancy
    const scale = Math.max(Math.abs(a.expectancy), Math.abs(b.expectancy), 1)
    verdict = Math.abs(diff) < scale * 0.1 ? 'same' : diff > 0 ? 'better' : 'worse'
  }
  return { match: a, rest: b, unknown, considered: pool.length, verdict }
}

/** A first guess of the filter from the text, e.g. "SL do 100 USD" → planned risk ≤ 100. */
export function guessFilter(text: string): InsightFilter {
  const f: InsightFilter = {}
  const t = text.toLowerCase()
  const sl = t.match(/(?:sl|stop|ryzyk\w*)[^0-9\n]{0,25}(\d{2,5})(?:\s*(?:usd|\$|dol))?/)
  if (sl) {
    const n = Number(sl[1])
    const wide = /szerok|duż|wysok|powyżej|ponad|więcej/.test(t)
    if (wide) f.riskMin = n
    else f.riskMax = n
  }
  if (/\blong/.test(t) && !/\bshort/.test(t)) f.side = 'long'
  if (/\bshort/.test(t) && !/\blong/.test(t)) f.side = 'short'
  return f
}

// ---------- Wellbeing vs results ----------

export interface WellbeingRow {
  value: number
  days: number
  /** Days with trades */
  tradeDays: number
  pnl: number
  avgPnl: number
  greenDays: number
}

/** For each wellbeing field, results of days by the value given (1-5). Only days with a value and trades count. */
export function wellbeingTable(field: WellbeingField, wellbeing: Wellbeing[], trades: Trade[]): WellbeingRow[] {
  const daily = dailyPnl(trades)
  const rows: WellbeingRow[] = [1, 2, 3, 4, 5].map((value) => ({ value, days: 0, tradeDays: 0, pnl: 0, avgPnl: 0, greenDays: 0 }))
  for (const w of wellbeing) {
    const v = w[field]
    if (!num(v) || v! < 1 || v! > 5) continue
    const r = rows[v! - 1]
    r.days++
    const d = daily.get(w.day)
    if (!d) continue
    r.tradeDays++
    r.pnl += d.pnl
    if (d.pnl > 0) r.greenDays++
  }
  for (const r of rows) r.avgPnl = r.tradeDays ? r.pnl / r.tradeDays : 0
  return rows
}

// ---------- Turning a confirmed insight into a strategy rule ----------

/** First line of the text, shortened: a name for an element or a rule. */
export function shortName(text: string, max = 90): string {
  const line = text.trim().split('\n')[0].trim()
  return line.length > max ? line.slice(0, max - 1).trimEnd() + '…' : line
}

export interface Promotion {
  docs: StrategyDoc[]
  element: StrategyElement
  rule?: Rule
}

/**
 * Adds the insight to a strategy as a core element; with `asRule`, also as a hard rule ticked at each trade
 * (the element is linked to it, so the strategy shows how often it's kept and what breaking it costs).
 */
export function promoteInsight(
  i: Insight, docs: StrategyDoc[], opts: { strategyId: string; category: string; name: string; asRule: boolean; rules: Rule[] },
): Promotion {
  const name = opts.name.trim() || shortName(i.text)
  const rule: Rule | undefined = opts.asRule
    ? { id: `ins-${i.id.slice(0, 8)}`, name, description: 'Ze Spostrzeżeń', active: true, order: Math.max(-1, ...opts.rules.map((r) => r.order)) + 1 }
    : undefined
  const date = new Date(i.day + 'T12:00:00').toLocaleDateString('pl-PL')
  const element: StrategyElement = {
    id: newInsightId(),
    category: opts.category,
    name,
    note: `Ze spostrzeżenia z ${date}${i.text.trim() !== name ? `: ${shortName(i.text, 200)}` : ''}`,
    status: 'core',
    link: rule ? { kind: 'rule', id: rule.id } : undefined,
  }
  const docsOut = docs.map((d) => (d.id === opts.strategyId ? { ...d, elements: [...d.elements, element], updatedAt: Date.now() } : d))
  return { docs: docsOut, element, rule }
}

/** Today's local date key. */
export const today = () => dayKey(Date.now())
