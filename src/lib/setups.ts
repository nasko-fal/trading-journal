import type { Bar, Side, Thought } from './types'

/** How long after a skipped setup the candles are checked. */
export const SETUP_HORIZON_MS = 8 * 3600_000

export interface SetupOutcome {
  /** nofill: price never came back to the entry level; open: neither SL nor TP hit within the horizon (or none given) */
  status: 'win' | 'loss' | 'open' | 'nofill' | 'nodata'
  fillTime?: number
  exitTime?: number
  /** Result in points (to SL/TP, or to the last candle checked when open) */
  points?: number
  /** Result in R, when a stop was given */
  r?: number
  /** Best and worst move in points after the fill, until SL/TP or the end of the horizon */
  mfe?: number
  mae?: number
}

export const isSetup = (th: Thought) => th.side !== undefined && th.price !== undefined

/**
 * What a setup written in the notebook would have done: entry when price trades at the level after the note,
 * then whichever of SL / TP is hit first (both in one candle counts as SL, to be safe).
 * `bars` are 1-minute candles (unix seconds), sorted.
 */
export function evaluateSetup(th: Pick<Thought, 'time' | 'side' | 'price' | 'stop' | 'target'>, bars: Bar[], horizonMs = SETUP_HORIZON_MS): SetupOutcome {
  if (th.side === undefined || th.price === undefined) return { status: 'nodata' }
  const side: Side = th.side
  const entry = th.price
  const from = th.time / 1000, to = (th.time + horizonMs) / 1000
  const win = bars.filter((b) => b.time + 60 > from && b.time <= to)
  if (!win.length || win[win.length - 1].time * 1000 < th.time) return { status: 'nodata' }
  const fill = win.findIndex((b) => b.low <= entry && b.high >= entry)
  if (fill < 0) return { status: 'nofill' }
  const dir = side === 'long' ? 1 : -1
  const risk = th.stop !== undefined ? (entry - th.stop) * dir : undefined
  const r = (pts: number) => (risk && risk > 0 ? pts / risk : undefined)
  let mfe = 0, mae = 0
  for (let i = fill + 1; i < win.length; i++) {
    const b = win[i]
    const hitStop = th.stop !== undefined && (side === 'long' ? b.low <= th.stop : b.high >= th.stop)
    const hitTarget = th.target !== undefined && (side === 'long' ? b.high >= th.target : b.low <= th.target)
    if (hitStop) {
      const pts = (th.stop! - entry) * dir
      return { status: 'loss', fillTime: win[fill].time * 1000, exitTime: b.time * 1000, points: pts, r: r(pts), mfe, mae: Math.min(mae, pts) }
    }
    mfe = Math.max(mfe, ((side === 'long' ? b.high : b.low) - entry) * dir)
    mae = Math.min(mae, ((side === 'long' ? b.low : b.high) - entry) * dir)
    if (hitTarget) {
      const pts = (th.target! - entry) * dir
      return { status: 'win', fillTime: win[fill].time * 1000, exitTime: b.time * 1000, points: pts, r: r(pts), mfe: Math.max(mfe, pts), mae }
    }
  }
  const last = win[win.length - 1]
  const pts = (last.close - entry) * dir
  return { status: 'open', fillTime: win[fill].time * 1000, points: pts, r: r(pts), mfe, mae }
}

export const OUTCOME_LABEL: Record<SetupOutcome['status'], string> = {
  win: 'zarobiłby (TP)',
  loss: 'stracił (SL)',
  open: 'bez SL/TP w ciągu 8 h',
  nofill: 'cena nie wróciła do poziomu',
  nodata: 'brak świec',
}
