import { describe, expect, it } from 'vitest'
import {
  describeFilter, dueInsights, guessFilter, matchesFilter, promoteInsight, remindIn, reviewInsight, verifyInsight, wellbeingTable,
} from './insights'
import { emptyStrategy } from './playbook'
import type { Insight, Trade, Wellbeing } from './types'

const day = (d: number, h = 16) => new Date(2026, 10, d, h, 0).getTime()
let n = 0
const trade = (extra: Partial<Trade> = {}): Trade =>
  ({ id: `t${n++}`, account: 'A', symbol: 'MNQZ6', root: 'MNQ', side: 'long', qty: 1, entryPrice: 1, exitPrice: 2,
    entryTime: day(2), exitTime: day(2) + 600_000, pnl: 10, fees: 0, source: 'ninjatrader-auto', importedAt: 0, rules: {}, notes: '', tags: [], ...extra }) as Trade
const insight = (extra: Partial<Insight> = {}): Insight =>
  ({ id: 'abcdef123456', day: '2026-11-10', createdAt: 0, text: 'Lepiej czuję się w pozycjach z SL do 100 USD', category: 'hypothesis', rating: 'plus', updatedAt: 0, ...extra })

describe('insight filter', () => {
  it('guesses "SL do 100 USD" as planned risk ≤ 100', () => {
    expect(guessFilter('lepiej się czuję w pozycjach gdzie SL jest wąski na 100 USD')).toEqual({ riskMax: 100 })
    expect(guessFilter('Szeroki stop powyżej 150$ na shortach')).toEqual({ riskMin: 150, side: 'short' })
    expect(guessFilter('Nie handluję po stracie')).toEqual({})
  })

  it('leaves trades without planned risk out instead of counting them as not matching', () => {
    const f = { riskMax: 100 }
    expect(matchesFilter(trade({ riskUsd: 80 }), f)).toBe(true)
    expect(matchesFilter(trade({ riskUsd: 150 }), f)).toBe(false)
    expect(matchesFilter(trade(), f)).toBeUndefined()
  })

  it('matches market, hours, weekdays and wellbeing of the day', () => {
    const t = trade({ root: 'NQ', entryTime: day(2, 15) + 45 * 60_000 }) // Mon 2 Nov 2026, 15:45
    expect(matchesFilter(t, { market: 'MNQ', hourFrom: 15.5, hourTo: 17, weekdays: [1] })).toBe(true)
    expect(matchesFilter(t, { weekdays: [2, 3] })).toBe(false)
    const wb = new Map<string, Wellbeing>([['2026-11-02', { day: '2026-11-02', sleep: 2, updatedAt: 0 }]])
    expect(matchesFilter(t, { wellbeing: { field: 'sleep', op: 'lte', value: 2 } }, wb)).toBe(true)
    expect(matchesFilter(t, { wellbeing: { field: 'mood', op: 'gte', value: 4 } }, wb)).toBeUndefined()
    expect(describeFilter({ riskMax: 100, side: 'long', weekdays: [1, 5] })).toBe('SL ≤ 100 USD · Long · Pn, Pt')
  })

  it('compares matching trades with the rest and gives a verdict only with enough trades', () => {
    const narrow = Array.from({ length: 12 }, () => trade({ riskUsd: 100, pnl: 40 }))
    const wide = Array.from({ length: 12 }, () => trade({ riskUsd: 200, pnl: -20 }))
    const v = verifyInsight(insight({ filter: { riskMax: 100 } }), [...narrow, ...wide, trade()])!
    expect(v.match.count).toBe(12)
    expect(v.rest.count).toBe(12)
    expect(v.unknown).toBe(1)
    expect(v.verdict).toBe('better')
    expect(verifyInsight(insight({ filter: { riskMax: 100 } }), narrow.slice(0, 3))!.verdict).toBe('few')
    expect(verifyInsight(insight({ filter: {} }), narrow)).toBeUndefined()
    // only trades from the insight's date on
    const since = verifyInsight(insight({ filter: { riskMax: 100, sinceEntry: true } }), [...narrow, trade({ riskUsd: 50, entryTime: day(12) })])!
    expect(since.match.count).toBe(1)
  })
})

describe('reminders', () => {
  it('sets the next reminder at 8:00 and lists due ones', () => {
    const now = day(1, 21)
    const at = remindIn(14, now)!
    expect(new Date(at).getDate()).toBe(15)
    expect(new Date(at).getHours()).toBe(8)
    expect(remindIn(0, now)).toBeUndefined()
    const list = [insight({ id: 'a', remindAt: now - 1 }), insight({ id: 'b', remindAt: now + 1 }), insight({ id: 'c', remindAt: now - 5, deleted: true })]
    expect(dueInsights(list, now).map((i) => i.id)).toEqual(['a'])
    const patch = reviewInsight(list[0], 'yes', 30, now)
    expect(patch.reviews).toEqual([{ at: now, holds: 'yes' }])
    expect(patch.remindAt).toBe(remindIn(30, now))
  })
})

describe('wellbeing vs results', () => {
  it('averages day results by the value given', () => {
    const trades = [trade({ exitTime: day(3), pnl: 100 }), trade({ exitTime: day(3), pnl: -20 }), trade({ exitTime: day(4), pnl: -50 })]
    const wb: Wellbeing[] = [
      { day: '2026-11-03', mood: 4, updatedAt: 0 },
      { day: '2026-11-04', mood: 2, updatedAt: 0 },
      { day: '2026-11-05', mood: 4, updatedAt: 0 },
    ]
    const rows = wellbeingTable('mood', wb, trades)
    expect(rows[3]).toMatchObject({ value: 4, days: 2, tradeDays: 1, pnl: 80, avgPnl: 80, greenDays: 1 })
    expect(rows[1]).toMatchObject({ value: 2, tradeDays: 1, avgPnl: -50 })
  })
})

describe('promotion to strategy', () => {
  it('adds a core element linked to a new hard rule', () => {
    const doc = { ...emptyStrategy('Moja'), id: 'main' }
    const p = promoteInsight(insight(), [doc], { strategyId: 'main', category: 'Ryzyko i prowadzenie pozycji', name: 'SL maks. 100 USD', asRule: true, rules: [{ id: 'zone', name: 'z', active: true, order: 3 }] })
    expect(p.rule).toMatchObject({ id: 'ins-abcdef12', name: 'SL maks. 100 USD', active: true, order: 4 })
    expect(p.docs[0].elements).toHaveLength(1)
    expect(p.docs[0].elements[0]).toMatchObject({ name: 'SL maks. 100 USD', status: 'core', link: { kind: 'rule', id: 'ins-abcdef12' } })
    expect(p.docs[0].elements[0].note).toContain('10.11.2026')
    const noRule = promoteInsight(insight(), [doc], { strategyId: 'main', category: 'Dyscyplina', name: '', asRule: false, rules: [] })
    expect(noRule.rule).toBeUndefined()
    expect(noRule.element.name).toBe('Lepiej czuję się w pozycjach z SL do 100 USD')
  })
})
