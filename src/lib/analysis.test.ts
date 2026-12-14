import { describe, expect, it } from 'vitest'
import { applyFilters, crossTab, dim, distribution, durationBucket, equityAndDrawdown, groupBy, sessionOf, streaks } from './analysis'
import type { Trade } from './types'

let n = 0
const trade = (p: Partial<Trade>): Trade =>
  ({
    id: String(n++), account: 'A', symbol: 'MGC', root: 'MGC', side: 'long', qty: 1, entryPrice: 1, exitPrice: 1,
    entryTime: new Date(2026, 11, 4, 10, 0).getTime(), exitTime: new Date(2026, 11, 4, 10, 3).getTime(),
    pnl: 0, fees: 0, source: 'ninjatrader', importedAt: 0, rules: {}, notes: '', tags: [], ...p,
  }) as Trade

describe('analysis', () => {
  // 4 Dec 2026 is a Friday
  const fri = new Date(2026, 11, 4, 15, 30).getTime()
  const mon = new Date(2026, 11, 7, 9, 5).getTime()
  const trades = [
    trade({ root: 'MGC', entryTime: fri, exitTime: fri + 120_000, pnl: -100, fees: 2 }),
    trade({ root: 'MGC', entryTime: fri + 3_600_000, exitTime: fri + 3_700_000, pnl: -50, fees: 2 }),
    trade({ root: 'MGC', entryTime: mon, exitTime: mon + 60_000, pnl: 80, fees: 2 }),
    trade({ root: 'MNQ', entryTime: fri, exitTime: fri + 30_000, pnl: 40, fees: 1, side: 'short' }),
  ]

  it('groups by weekday in calendar order and shows losing Fridays on gold', () => {
    const g = groupBy(trades.filter((t) => t.root === 'MGC'), dim('weekday'), 'net')
    expect(g.map((x) => x.label)).toEqual(['Poniedziałek', 'Piątek'])
    expect(g[1].stats.net).toBe(-154)
    const x = crossTab(trades, dim('root'), dim('weekday'), 'gross')
    expect(x.rowKeys).toEqual(['MGC', 'MNQ'])
    expect(x.get('MGC', '4')).toEqual({ count: 2, pnl: -150, wins: 0 })
    expect(x.get('MNQ', '0')).toBeUndefined()
  })

  it('filters by dimension and date', () => {
    expect(applyFilters(trades, { root: 'MGC', weekday: '4' })).toHaveLength(2)
    expect(applyFilters(trades, { side: 'short' })).toHaveLength(1)
    expect(applyFilters(trades, { from: '2026-12-05' })).toHaveLength(1)
    expect(applyFilters(trades, { to: '2026-12-04' })).toHaveLength(3)
  })

  it('buckets duration and session', () => {
    expect(durationBucket(trades[3])).toBe('< 1 min')
    expect(durationBucket(trades[0])).toBe('1–5 min')
    expect(durationBucket(trades[1])).toBe('1–5 min')
    expect(durationBucket(trade({ entryTime: 0, exitTime: 5_000_000 }))).toBe('1–2 h')
    expect(sessionOf(Date.UTC(2026, 11, 4, 15, 0))).toBe('Nowy Jork (RTH)') // 10:00 NY
    expect(sessionOf(Date.UTC(2026, 11, 4, 9, 0))).toBe('Londyn') // 04:00 NY
    expect(sessionOf(Date.UTC(2026, 11, 4, 1, 0))).toBe('Azja') // 20:00 NY
    expect(sessionOf(Date.UTC(2026, 11, 4, 22, 0))).toBe('Po sesji') // 17:00 NY
  })

  it('computes drawdown from the running peak and streaks', () => {
    const { equity, drawdown, maxDrawdown } = equityAndDrawdown(trades, 'gross')
    // by exit: MNQ +40, MGC -100, MGC -50, MGC +80
    expect(equity.map((p) => p.value)).toEqual([40, -60, -110, -30])
    expect(drawdown.map((p) => p.value)).toEqual([0, -100, -150, -70])
    expect(maxDrawdown).toBe(-150)
    expect(streaks(trades, 'gross')).toEqual({ wins: 1, losses: 2 })
  })

  it('builds a histogram that covers every trade', () => {
    const d = distribution(trades, 'gross', 5)
    expect(d.reduce((s, b) => s + b.count, 0)).toBe(4)
    expect(d[0].from).toBeLessThanOrEqual(-100)
    expect(d[d.length - 1].to).toBeGreaterThan(80)
  })
})
