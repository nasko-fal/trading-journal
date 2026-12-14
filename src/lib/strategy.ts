import type { Bar, Trade } from './types'

/**
 * The trader's strategy, split in three layers:
 * 1. automatic checks the journal does itself from the trade (max loss, no trading right after market opens),
 * 2. hard rules ticked by hand (stored as normal Rules),
 * 3. optional confirmations (chips) used only for statistics.
 */

export interface OpenWindow {
  id: string
  name: string
  /** IANA time zone of the market, so daylight-saving shifts are handled */
  tz: string
  /** HH:MM local market time */
  time: string
  /** No entries for this many minutes after the open */
  minutes: number
  active: boolean
}

export interface StrategySettings {
  /** Max loss per trade in USD (gross P&L, fees not counted). 0 = off. */
  maxLossUsd: number
  /** Slippage allowed over the max loss before the trade counts as broken (USD). */
  maxLossBufferUsd: number
  openWindows: OpenWindow[]
  /** Confirmation chips shown on every trade; editable in Settings. */
  confirmations: Confirmation[]
}

export interface Confirmation {
  id: string
  name: string
  hint?: string
  /** Hidden from the trade view when false; old marks still count in statistics. */
  active: boolean
}

/** Market time zones offered for no-trade windows (DST handled by Intl). */
export const TIME_ZONES: { tz: string; label: string }[] = [
  { tz: 'America/New_York', label: 'Nowy Jork' },
  { tz: 'America/Chicago', label: 'Chicago' },
  { tz: 'Europe/London', label: 'Londyn' },
  { tz: 'Europe/Berlin', label: 'Frankfurt' },
  { tz: 'Europe/Warsaw', label: 'Warszawa' },
  { tz: 'Asia/Tokyo', label: 'Tokio' },
]
export const tzLabel = (tz: string) => TIME_ZONES.find((z) => z.tz === tz)?.label ?? tz

/** Layer 3: default confirmations the trader saw before entering (the list is editable). */
export const DEFAULT_CONFIRMATIONS: Confirmation[] = [
  { id: 'vwap', name: 'VWAP', hint: 'VWAP sesyjny / wstęgi 1-3σ', active: true },
  { id: 'pivot', name: 'Pivot', hint: 'Pivot points (tradycyjne)', active: true },
  { id: 'svp', name: 'SVP', hint: 'Profil wolumenu dziennego (SVP HD)', active: true },
  { id: 'cvd', name: 'CVD', hint: 'Cumulative Volume Delta', active: true },
  { id: 'delta', name: 'Delta', hint: 'Order Flow Cumulative Delta', active: true },
  { id: 'volume', name: 'Wolumen', hint: 'Zachowanie wolumenu na świecach', active: true },
  { id: 'candles', name: 'Świece', hint: 'Zmiana koloru świec, zamknięcie powyżej / poniżej', active: true },
]

export const DEFAULT_STRATEGY: StrategySettings = {
  maxLossUsd: 200,
  maxLossBufferUsd: 20,
  openWindows: [
    { id: 'us', name: 'USA', tz: 'America/New_York', time: '09:30', minutes: 15, active: true },
    { id: 'eu', name: 'Europa', tz: 'Europe/Berlin', time: '09:00', minutes: 15, active: true },
  ],
  confirmations: DEFAULT_CONFIRMATIONS,
}

export function withDefaults(s?: Partial<StrategySettings> | null): StrategySettings {
  return {
    ...DEFAULT_STRATEGY,
    ...(s ?? {}),
    openWindows: s?.openWindows ?? DEFAULT_STRATEGY.openWindows,
    confirmations: s?.confirmations ?? DEFAULT_STRATEGY.confirmations,
  }
}

export interface AutoCheck {
  id: string
  name: string
  ok: boolean
  detail: string
}

const fmtCache = new Map<string, Intl.DateTimeFormat>()
/** Wall-clock weekday (0 = Sunday) and minutes after midnight in a time zone. */
export function wallClock(ms: number, tz: string): { weekday: number; minutes: number } {
  let f = fmtCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    fmtCache.set(tz, f)
  }
  const parts = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]))
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday)
  return { weekday, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + (m || 0)
}

/** Layer 1: checks computed from the trade itself, no clicking needed. */
export function autoChecks(t: Trade, s: StrategySettings): AutoCheck[] {
  const out: AutoCheck[] = []
  if (s.maxLossUsd > 0) {
    const loss = -Math.min(0, t.pnl)
    out.push({
      id: 'auto-maxloss',
      name: `Strata ≤ ${s.maxLossUsd} USD${s.maxLossBufferUsd > 0 ? ` (+${s.maxLossBufferUsd} bufor)` : ''}`,
      ok: loss <= s.maxLossUsd + (s.maxLossBufferUsd || 0) + 0.005,
      detail: loss > 0 ? `strata ${loss.toFixed(2)} USD` : 'bez straty',
    })
  }
  for (const w of s.openWindows.filter((w) => w.active)) {
    const { weekday, minutes } = wallClock(t.entryTime, w.tz)
    const start = toMin(w.time)
    if (w.minutes <= 0) continue
    const inside = weekday >= 1 && weekday <= 5 && minutes >= start && minutes < start + w.minutes
    out.push({
      id: `auto-open-${w.id}`,
      name: `Bez wejścia ${w.minutes} min od ${w.time} (${w.name})`,
      ok: !inside,
      detail: inside ? `wejście ${minutes - start} min po ${w.time}` : 'poza oknem',
    })
  }
  return out
}

// ---------- Context from candles (information only, never pass/fail) ----------

const SIX_H = 6 * 3600
/** CME Globex session the bar belongs to: sessions start at 18:00 New York time, so shift by 6h and take the NY date. */
const sessionFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
export const sessionKey = (unixSec: number) => sessionFmt.format(new Date((unixSec + SIX_H) * 1000))

export interface VwapPoint {
  time: number
  value: number
  sd: number
}

/** Session VWAP on (H+L+C)/3 with standard-deviation bands, reset at each CME session start (18:00 NY). */
export function sessionVwap(bars: Bar[]): VwapPoint[] {
  const out: VwapPoint[] = []
  let key = ''
  let pv = 0, pv2 = 0, vol = 0
  for (const b of bars) {
    const k = sessionKey(b.time)
    if (k !== key) {
      key = k
      pv = pv2 = vol = 0
    }
    const v = b.volume && b.volume > 0 ? b.volume : 1
    const tp = (b.high + b.low + b.close) / 3
    pv += tp * v
    pv2 += tp * tp * v
    vol += v
    const vw = pv / vol
    out.push({ time: b.time, value: vw, sd: Math.sqrt(Math.max(0, pv2 / vol - vw * vw)) })
  }
  return out
}

export interface Pivots {
  P: number
  R1: number
  R2: number
  R3: number
  S1: number
  S2: number
  S3: number
}

/** Traditional daily pivots from the previous session's high, low and close (what "Auto" uses on intraday charts). */
export function traditionalPivots(h: number, l: number, c: number): Pivots {
  const P = (h + l + c) / 3
  return { P, R1: 2 * P - l, S1: 2 * P - h, R2: P + (h - l), S2: P - (h - l), R3: 2 * P + (h - 2 * l), S3: 2 * P - (2 * h - l) }
}

/** Pivots for the session that contains `unixSec`, or undefined if the previous session isn't in the candles. */
export function pivotsFor(bars: Bar[], unixSec: number): Pivots | undefined {
  const cur = sessionKey(unixSec)
  let prev = ''
  let h = -Infinity, l = Infinity, c = NaN
  for (const b of bars) {
    const k = sessionKey(b.time)
    if (k >= cur) break
    if (k !== prev) {
      prev = k
      h = -Infinity
      l = Infinity
    }
    h = Math.max(h, b.high)
    l = Math.min(l, b.low)
    c = b.close
  }
  return prev && isFinite(h) ? traditionalPivots(h, l, c) : undefined
}

export interface EntryContext {
  price: number
  vwap?: { value: number; sigma: number; above: boolean }
  pivot?: { name: string; level: number; dist: number }
  /** Entry candle volume relative to the average of the previous 20 candles */
  volumeRatio?: number
}

/** What the chart looked like at the moment of entry, from the stored candles. */
export function entryContext(t: Trade, bars: Bar[]): EntryContext | undefined {
  if (!bars.length) return undefined
  const sec = t.entryTime / 1000
  let i = -1
  for (let j = 0; j < bars.length && bars[j].time <= sec; j++) i = j
  if (i < 0) return undefined
  const ctx: EntryContext = { price: t.entryPrice }
  const vw = sessionVwap(bars.slice(0, i + 1)).at(-1)
  if (vw) ctx.vwap = { value: vw.value, sigma: vw.sd > 0 ? (t.entryPrice - vw.value) / vw.sd : 0, above: t.entryPrice >= vw.value }
  const pv = pivotsFor(bars, sec)
  if (pv) {
    const [name, level] = Object.entries(pv).reduce((a, b) => (Math.abs(b[1] - t.entryPrice) < Math.abs(a[1] - t.entryPrice) ? b : a))
    ctx.pivot = { name, level, dist: t.entryPrice - level }
  }
  const prev = bars.slice(Math.max(0, i - 20), i).filter((b) => b.volume)
  if (bars[i].volume && prev.length >= 5) {
    const avg = prev.reduce((a, b) => a + b.volume!, 0) / prev.length
    if (avg > 0) ctx.volumeRatio = bars[i].volume! / avg
  }
  return ctx
}
