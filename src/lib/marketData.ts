import type { Bar } from './types'
import { db } from './db'

export type Interval = '1m' | '3m' | '5m' | '15m' | '1h' | '1d'

const DAY = 86400_000

/** Bars the user uploaded from a file (e.g. NinjaTrader historical data export) for this product. */
export async function localBars(root: string, entry: number, exit: number, days = 1): Promise<Bar[]> {
  const set = await db.bars.get(root.toUpperCase())
  if (!set) return []
  const from = (entry - days * DAY) / 1000
  const to = (exit + days * DAY) / 1000
  return set.bars.filter((b) => b.time >= from && b.time <= to)
}

const MINUTES: Record<Interval, number> = { '1m': 1, '3m': 3, '5m': 5, '15m': 15, '1h': 60, '1d': 1440 }

/** Combine 1-minute (or finer) candles into larger ones, aligned to the local clock (days by local date). */
export function aggregateBars(bars: Bar[], interval: Interval): Bar[] {
  const size = MINUTES[interval] * 60
  if (size <= 60) return bars
  const out: Bar[] = []
  let cur: Bar | null = null
  let curKey = NaN
  for (const b of bars) {
    const local = b.time - new Date(b.time * 1000).getTimezoneOffset() * 60
    const key = Math.floor(local / size)
    if (key !== curKey || !cur) {
      if (cur) out.push(cur)
      curKey = key
      // bucket start, back in real unix seconds
      const startLocal = key * size
      cur = { time: b.time - (local - startLocal), open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }
    } else {
      cur.high = Math.max(cur.high, b.high)
      cur.low = Math.min(cur.low, b.low)
      cur.close = b.close
      if (b.volume !== undefined) cur.volume = (cur.volume ?? 0) + b.volume
    }
  }
  if (cur) out.push(cur)
  return out
}

/** How much history around a trade to show for each interval when candles come from a file. */
export const LOCAL_WINDOW_DAYS: Record<Interval, number> = { '1m': 1, '3m': 3, '5m': 3, '15m': 7, '1h': 30, '1d': 3650 }
