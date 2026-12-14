import { describe, expect, it } from 'vitest'
import { checkForTrade, parseChecksCsv, reviewFromCheck, rulesFileText } from './preEntry'
import { DEFAULT_STRATEGY } from './strategy'
import type { Trade } from './types'

const CSV = `journal_check,account,instrument,time,checked,unchecked,confirmations,window
1,MFFUEVBLDR1,MNQ 12-26,2026-12-03 16:15:34.120,zone;context;risk-plan,own-decision,vwap;cvd,
1,MFFUEVBLDR1,MES 12-26,2026-12-03 17:00:00.000,,zone;context,,USA
`

const trade = (p: Partial<Trade>): Trade => ({
  id: 'x', account: 'MFFUEVBLDR1', symbol: 'MNQZ6', root: 'MNQ', side: 'long', qty: 1, entryPrice: 1, exitPrice: 2,
  entryTime: new Date(2026, 11, 3, 16, 15, 34).getTime(), exitTime: new Date(2026, 11, 3, 16, 20, 0).getTime(),
  pnl: 2, fees: 0, source: 'ninjatrader-auto', importedAt: 0, rules: {}, notes: '', tags: [], ...p,
})

describe('pre-entry checklist', () => {
  const checks = parseChecksCsv(CSV)

  it('writes only active rules, confirmations and windows for the AddOn', () => {
    const text = rulesFileText(
      [
        { id: 'b', name: 'Druga', active: true, order: 1 },
        { id: 'a', name: 'Pierwsza\tz tabem', description: 'opis\nw dwóch liniach', active: true, order: 0 },
        { id: 'off', name: 'Wyłączona', active: false, order: 2 },
      ],
      { ...DEFAULT_STRATEGY, confirmations: [{ id: 'vwap', name: 'VWAP', active: true }, { id: 'x', name: 'X', active: false }] },
    )
    const lines = text.trim().split('\n').slice(1)
    expect(lines).toEqual([
      'rule\ta\tPierwsza z tabem\topis w dwóch liniach',
      'rule\tb\tDruga\t',
      'conf\tvwap\tVWAP\t',
      'window\tus\tUSA\tAmerica/New_York\t09:30\t15',
      'window\teu\tEuropa\tEurope/Berlin\t09:00\t15',
      'maxloss\t200\t20',
    ])
  })

  it('parses what was ticked at entry', () => {
    expect(checks).toHaveLength(2)
    expect(checks[0]).toMatchObject({
      instrument: 'MNQ 12-26',
      rules: { zone: true, context: true, 'risk-plan': true, 'own-decision': false },
      confirmations: ['vwap', 'cvd'],
    })
    expect(checks[1].rules).toEqual({ zone: false, context: false })
  })

  it('matches the trade by account, market and entry time rounded to the second', () => {
    expect(checkForTrade(trade({}), checks)?.instrument).toBe('MNQ 12-26')
    expect(checkForTrade(trade({ account: 'OTHER' }), checks)).toBeUndefined()
    expect(checkForTrade(trade({ root: 'MES' }), checks)).toBeUndefined()
  })

  it('fills only trades that are not reviewed yet', () => {
    expect(reviewFromCheck(trade({}), checks)).toEqual({
      rules: { zone: true, context: true, 'risk-plan': true, 'own-decision': false },
      confirmations: ['vwap', 'cvd'],
    })
    expect(reviewFromCheck(trade({ rules: { zone: false } }), checks)).toBeUndefined()
    expect(reviewFromCheck(trade({ confirmations: ['pivot'] }), checks)).toBeUndefined()
  })
})
