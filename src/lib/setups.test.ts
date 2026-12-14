import { describe, expect, it } from 'vitest'
import { evaluateSetup } from './setups'
import { skippedSetups, planDays, planGroups, tradeGroups } from './notebookStats'
import { hashtags } from './thoughts'
import type { Bar, Thought, Trade } from './types'

const T0 = Date.UTC(2026, 11, 7, 14, 0)
const M = 60_000
/** 1m candles from a list of [low, high] pairs, starting at T0 */
const bars = (ranges: [number, number][]): Bar[] =>
  ranges.map(([low, high], i) => ({ time: (T0 + i * M) / 1000, open: low, high, low, close: high }))

describe('skipped setup check', () => {
  const setup = { time: T0, side: 'long' as const, price: 100, stop: 95, target: 110 }

  it('fills at the level, then counts the first of SL / TP', () => {
    const win = evaluateSetup(setup, bars([[103, 106], [99, 104], [101, 108], [105, 111]]))
    expect(win).toMatchObject({ status: 'win', points: 10, r: 2, fillTime: T0 + M })
    const loss = evaluateSetup(setup, bars([[99, 102], [94, 101], [101, 120]]))
    expect(loss).toMatchObject({ status: 'loss', points: -5, r: -1 })
  })

  it('counts SL when both are hit in one candle, and works for shorts', () => {
    expect(evaluateSetup(setup, bars([[99, 101], [90, 115]])).status).toBe('loss')
    const short = { time: T0, side: 'short' as const, price: 100, stop: 104, target: 92 }
    expect(evaluateSetup(short, bars([[99, 101], [95, 100], [91, 96]]))).toMatchObject({ status: 'win', points: 8, r: 2 })
  })

  it('tells apart no fill, no SL/TP hit and no candles', () => {
    expect(evaluateSetup(setup, bars([[101, 104], [102, 106]])).status).toBe('nofill')
    const open = evaluateSetup({ time: T0, side: 'long', price: 100 }, bars([[99, 101], [100, 107], [98, 104]]))
    expect(open).toMatchObject({ status: 'open', mfe: 7, mae: -2 })
    expect(evaluateSetup(setup, []).status).toBe('nodata')
    expect(evaluateSetup({ ...setup, time: T0 + 3600_000 }, bars([[99, 101]])).status).toBe('nodata')
  })

  it('sums skipped setups', () => {
    const th = (id: string, extra: Partial<Thought>): Thought => ({ id, time: T0, root: 'NQ', text: '', kind: 'pass', updatedAt: 0, ...extra })
    const candles = bars([[99, 101], [100, 111]])
    const s = skippedSetups([th('a', setup), th('b', { ...setup, side: 'short', stop: 103, target: 90 }), th('c', {})], (root) => (root === 'NQ' ? candles : []))
    expect(s).toMatchObject({ passes: 3, setups: 2, wins: 1, losses: 1, sumR: 1 })
  })
})

describe('notebook statistics', () => {
  const trade = (id: string, entry: number, pnl: number): Trade =>
    ({ id, account: 'A', symbol: 'MNQZ6', root: 'MNQ', side: 'long', qty: 1, entryPrice: 1, exitPrice: 2, entryTime: entry, exitTime: entry + 10 * M,
      pnl, fees: 0, source: 'ninjatrader-auto', importedAt: 0, rules: {}, notes: '', tags: [] }) as Trade
  const trades = [trade('planned', T0, 100), trade('impulse', T0 + 60 * M, -50)]
  const notes: Thought[] = [
    { id: '1', time: T0 - 5 * M, root: 'NQ', text: 'Plan na retest #VWAP', kind: 'plan', updatedAt: 0 },
    { id: '2', time: T0 + 55 * M, root: 'MNQ', text: 'Ucieka mi #FOMO', kind: 'emotion', updatedAt: 0 },
  ]

  it('splits trades by plan, emotions and tags before entry', () => {
    const g = tradeGroups(trades, notes, 'net')
    expect(g.process.map((x) => [x.label, x.stats.count, x.stats.net])).toEqual([
      ['Z planem przed wejściem', 1, 100],
      ['Bez planu', 1, -50],
      ['Z jakimkolwiek wpisem przed wejściem', 2, 50],
      ['Bez wpisów', 0, 0],
    ])
    expect(g.emotion[0].stats.net).toBe(-50)
    expect(g.tags.map((x) => [x.label, x.stats.net])).toEqual([['#vwap', 100], ['#fomo', -50]])
  })

  it('compares days with and without a plan', () => {
    const day = new Date(T0)
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    const rows = planDays(trades, [{ day: key, maxLoss: 20, followed: 'no', updatedAt: 0 }, { day: '2026-01-01', updatedAt: 0 }])
    expect(rows.find((r) => r.day === key)).toMatchObject({ pnl: 50, trades: 2, overMax: false })
    const g = planGroups(rows)
    expect(g.find((x) => x.label === 'Dni z planem')).toMatchObject({ days: 1, pnl: 50 })
    expect(g.find((x) => x.label === 'Plan nie wyszedł')?.days).toBe(1)
  })
})

describe('hashtags', () => {
  it('finds tags with Polish letters and ignores e-mails and single letters', () => {
    expect(hashtags('Przed #FOMC, #otwarcie i #źle_wszedłem; mail a#b, #x, #FOMC')).toEqual(['fomc', 'otwarcie', 'źle_wszedłem'])
  })
})
