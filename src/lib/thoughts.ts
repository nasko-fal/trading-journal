import type { Thought, ThoughtKind, Trade } from './types'

/**
 * Notebook: market notes written live while watching an instrument and thinking about a position.
 * A note belongs to the trade that came out of it: automatically by time and market, or by hand.
 */

export const THOUGHT_KINDS: { id: ThoughtKind; label: string; emoji: string }[] = [
  { id: 'observation', label: 'Obserwacja', emoji: '👁' },
  { id: 'plan', label: 'Plan / setup', emoji: '🎯' },
  { id: 'entry', label: 'Decyzja: wchodzę', emoji: '✅' },
  { id: 'pass', label: 'Rezygnuję', emoji: '✋' },
  { id: 'emotion', label: 'Emocje', emoji: '💭' },
]
export const kindOf = (k?: ThoughtKind) => THOUGHT_KINDS.find((x) => x.id === k)
export const thoughtEmoji = (k?: ThoughtKind) => kindOf(k)?.emoji ?? '📝'

/** A note this long before the entry is still part of that trade's decision (same session). */
export const AUTO_LINK_WINDOW_MS = 12 * 3600_000

/** Micro and full-size contracts of the same index/commodity are one market for notes ("Nasdaq" = NQ = MNQ). */
const MICRO: Record<string, string> = { MNQ: 'NQ', MES: 'ES', MYM: 'YM', M2K: 'RTY', MGC: 'GC', MCL: 'CL', SIL: 'SI', MBT: 'BTC', MET: 'ETH' }
export const marketOf = (root: string) => {
  const r = root.trim().toUpperCase()
  return MICRO[r] ?? r
}
export const sameMarket = (a: string, b: string) => marketOf(a) === marketOf(b)

export const newThoughtId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`

/**
 * Time span whose notes lead to this trade: from the exit of the previous trade on the same market
 * (or 12 h before entry, whichever is later) until this trade's exit.
 */
export function autoWindow(trade: Trade, trades: Trade[]): [number, number] {
  let start = trade.entryTime - AUTO_LINK_WINDOW_MS
  for (const t of trades)
    if (t.id !== trade.id && t.exitTime <= trade.entryTime && t.exitTime > start && sameMarket(t.root, trade.root)) start = t.exitTime
  return [start, trade.exitTime]
}

/** Whether a note without a manual link falls into a trade's window. */
function autoMatches(th: Thought, trade: Trade, trades: Trade[]) {
  if (th.tradeId || th.detached || !sameMarket(th.root, trade.root)) return false
  const [a, b] = autoWindow(trade, trades)
  return th.time > a && th.time <= b
}

const live = (th: Thought) => !th.deleted

/** Notes that led to (or were written during) the trade, oldest first. */
export function thoughtsForTrade(trade: Trade, trades: Trade[], thoughts: Thought[]): Thought[] {
  return thoughts
    .filter((th) => live(th) && (th.tradeId === trade.id || autoMatches(th, trade, trades)))
    .sort((a, b) => a.time - b.time)
}

/** Trades a note belongs to (one, or several when the same trade was copied to more accounts). */
export function tradesForThought(th: Thought, trades: Trade[]): Trade[] {
  if (th.detached) return []
  if (th.tradeId) return trades.filter((t) => t.id === th.tradeId)
  return trades.filter((t) => autoMatches(th, t, trades)).sort((a, b) => a.entryTime - b.entryTime)
}

/** "23 min przed wejściem", "w trakcie (5 min po wejściu)", "10 min po wyjściu" */
export function relativeToTrade(time: number, trade: Trade): string {
  const fmt = (ms: number) => {
    const m = Math.round(Math.abs(ms) / 60_000)
    if (m < 1) return '<1 min'
    if (m < 60) return `${m} min`
    return `${Math.floor(m / 60)} h ${m % 60} min`
  }
  if (time < trade.entryTime) return `${fmt(trade.entryTime - time)} przed wejściem`
  if (time <= trade.exitTime) return `w trakcie, ${fmt(time - trade.entryTime)} po wejściu`
  return `${fmt(time - trade.exitTime)} po wyjściu`
}

/** Value for <input type="datetime-local"> in local time. */
export const toLocalInput = (ms: number) => {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
export const fromLocalInput = (v: string) => {
  const ms = new Date(v).getTime()
  return isNaN(ms) ? undefined : ms
}

/** #hashtags in a note, lower-case, without the '#' (Polish letters allowed). */
export function hashtags(text: string): string[] {
  const out = new Set<string>()
  for (const m of text.matchAll(/(?:^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_-]{2,})/gu)) out.add(m[1].toLowerCase())
  return [...out]
}
