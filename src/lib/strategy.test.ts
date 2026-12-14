import { describe, expect, it } from 'vitest'
import { DEFAULT_STRATEGY, autoChecks, withDefaults, entryContext, pivotsFor, sessionKey, sessionVwap, traditionalPivots } from './strategy'
import { compliance } from './stats'
import type { Rule, Trade } from './types'

const trade = (p: Partial<Trade>): Trade => ({
  id: 't', account: 'A', symbol: 'MNQZ6', root: 'MNQ', side: 'long', qty: 1, entryPrice: 100, exitPrice: 101,
  entryTime: Date.UTC(2026, 11, 3, 15, 0), exitTime: Date.UTC(2026, 11, 3, 15, 10), pnl: 50, fees: 1,
  source: 'ninjatrader', importedAt: 0, rules: {}, notes: '', tags: [], ...p,
})
const byId = (t: Trade) => Object.fromEntries(autoChecks(t, DEFAULT_STRATEGY).map((a) => [a.id, a.ok]))

describe('autoChecks', () => {
  it('flags a loss above the limit', () => {
    expect(byId(trade({ pnl: -200 }))['auto-maxloss']).toBe(true)
    expect(byId(trade({ pnl: -230 }))['auto-maxloss']).toBe(false)
  })
  it('allows a 20 USD buffer over the max loss for slippage', () => {
    expect(byId(trade({ pnl: -219.99 }))['auto-maxloss']).toBe(true)
    expect(byId(trade({ pnl: -220.01 }))['auto-maxloss']).toBe(false)
    const noBuffer = autoChecks(trade({ pnl: -210 }), { ...DEFAULT_STRATEGY, maxLossBufferUsd: 0 })
    expect(noBuffer.find((a) => a.id === 'auto-maxloss')!.ok).toBe(false)
  })
  it('flags entries in the first 15 min after the US open, across DST', () => {
    // 3 Dec 2026: NY is UTC-5, so 9:30 NY = 14:30 UTC (15:30 in Poland)
    expect(byId(trade({ entryTime: Date.UTC(2026, 11, 3, 14, 40) }))['auto-open-us']).toBe(false)
    expect(byId(trade({ entryTime: Date.UTC(2026, 11, 3, 14, 45) }))['auto-open-us']).toBe(true)
    // 3 Jul 2026: NY is UTC-4
    expect(byId(trade({ entryTime: Date.UTC(2026, 6, 2, 13, 31) }))['auto-open-us']).toBe(false)
    // weekend: no open
    expect(byId(trade({ entryTime: Date.UTC(2026, 11, 5, 14, 40) }))['auto-open-us']).toBe(true)
  })
  it('flags entries right after the European open', () => {
    // 9:00 Frankfurt = 8:00 UTC in winter
    expect(byId(trade({ entryTime: Date.UTC(2026, 11, 3, 8, 5) }))['auto-open-eu']).toBe(false)
    expect(byId(trade({ entryTime: Date.UTC(2026, 11, 3, 7, 59) }))['auto-open-eu']).toBe(true)
  })
  it('breaks compliance even when all manual rules are ticked', () => {
    const rules: Rule[] = [{ id: 'zone', name: 'z', active: true, order: 0 }]
    expect(compliance(trade({ rules: { zone: true } }), rules, null, DEFAULT_STRATEGY)).toBe('ok')
    expect(compliance(trade({ rules: { zone: true }, pnl: -300 }), rules, null, DEFAULT_STRATEGY)).toBe('broken')
    // trades before the review cut-off are not penalised
    expect(compliance(trade({ pnl: -300 }), rules, Date.UTC(2027, 0, 1), DEFAULT_STRATEGY)).toBe('skipped')
  })
})

describe('indicators', () => {
  it('starts the CME session at 18:00 New York', () => {
    expect(sessionKey(Date.UTC(2026, 11, 3, 22, 59) / 1000)).toBe('2026-12-03')
    expect(sessionKey(Date.UTC(2026, 11, 3, 23, 0) / 1000)).toBe('2026-12-04')
  })
  it('computes VWAP with standard deviation', () => {
    const t = Date.UTC(2026, 11, 3, 15, 0) / 1000
    const pts = sessionVwap([
      { time: t, open: 10, high: 10, low: 10, close: 10, volume: 1 },
      { time: t + 60, open: 12, high: 12, low: 12, close: 12, volume: 1 },
    ])
    expect(pts[1].value).toBe(11)
    expect(pts[1].sd).toBeCloseTo(1)
  })
  it('builds traditional pivots from the previous session', () => {
    const p = traditionalPivots(110, 90, 100)
    expect(p).toMatchObject({ P: 100, R1: 110, S1: 90, R2: 120, S2: 80, R3: 130, S3: 70 })
    const prev = Date.UTC(2026, 11, 2, 15, 0) / 1000
    const cur = Date.UTC(2026, 11, 3, 15, 0) / 1000
    const bars = [
      { time: prev, open: 100, high: 110, low: 95, close: 98 },
      { time: prev + 60, open: 98, high: 99, low: 90, close: 100 },
      { time: cur, open: 100, high: 101, low: 99, close: 100 },
    ]
    expect(pivotsFor(bars, cur)?.P).toBe(100)
    const ctx = entryContext(trade({ entryTime: cur * 1000 + 30_000, entryPrice: 100.5 }), bars)
    expect(ctx?.pivot?.name).toBe('P')
  })
})

describe('editable strategy lists', () => {
  it('keeps default confirmations for old settings and user lists when saved', () => {
    expect(withDefaults({ maxLossUsd: 100 }).confirmations.map((c) => c.id)).toContain('vwap')
    expect(withDefaults({ confirmations: [{ id: 'ob', name: 'Order block', active: true }] }).confirmations).toHaveLength(1)
  })
  it('checks a custom no-trade window in its own time zone and skips 0-minute ones', () => {
    const s = { ...DEFAULT_STRATEGY, openWindows: [
      { id: 'cpi', name: 'Dane 8:30', tz: 'America/New_York', time: '08:30', minutes: 5, active: true },
      { id: 'zero', name: 'Zero', tz: 'America/New_York', time: '08:30', minutes: 0, active: true },
    ] }
    const at = (h: number, m: number) => autoChecks(trade({ entryTime: Date.UTC(2026, 11, 3, h, m) }), s)
    expect(at(13, 32).find((a) => a.id === 'auto-open-cpi')!.ok).toBe(false)
    expect(at(13, 36).find((a) => a.id === 'auto-open-cpi')!.ok).toBe(true)
    expect(at(13, 32).some((a) => a.id === 'auto-open-zero')).toBe(false)
  })
})
