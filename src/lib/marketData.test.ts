import { describe, expect, it } from 'vitest'
import { aggregateBars } from './marketData'

describe('aggregateBars', () => {
  const base = new Date(2026, 11, 3, 15, 30).getTime() / 1000
  const bars = Array.from({ length: 12 }, (_, i) => ({ time: base + i * 60, open: 100 + i, high: 101 + i, low: 99 + i, close: 100.5 + i, volume: 10 }))
  it('builds 5m candles aligned to the local clock', () => {
    const out = aggregateBars(bars, '5m')
    expect(out).toHaveLength(3)
    expect(out[0]).toEqual({ time: base, open: 100, high: 105, low: 99, close: 104.5, volume: 50 })
    expect(out[2]).toMatchObject({ time: base + 600, open: 110, close: 111.5, volume: 20 })
  })
  it('builds 3m candles aligned to the local clock', () => {
    const out = aggregateBars(bars, '3m')
    expect(out).toHaveLength(4)
    expect(out[0]).toEqual({ time: base, open: 100, high: 103, low: 99, close: 102.5, volume: 30 })
    expect(out[3]).toMatchObject({ time: base + 540, open: 109, close: 111.5, volume: 30 })
  })
  it('keeps 1m unchanged and builds one daily candle', () => {
    expect(aggregateBars(bars, '1m')).toBe(bars)
    const d = aggregateBars(bars, '1d')
    expect(d).toHaveLength(1)
    expect(d[0].time).toBe(new Date(2026, 11, 3).getTime() / 1000)
  })
})
