import { describe, expect, it } from 'vitest'
import { accountValue, mergeReported, parseAccountsCsv, parseAmount, startFromReported } from './accounts'
import type { Trade } from './types'

const t = (account: string, pnl: number, fees: number) => ({ account, pnl, fees }) as Trade

describe('account value', () => {
  it('is starting balance plus net P&L of the account', () => {
    const trades = [t('A', 300, 10), t('A', -50, 5.74), t('B', 100, 0)]
    const v = accountValue('A', trades, { A: { start: 50000 } }, {})
    expect(v.net).toBe(234.26)
    expect(v.computed).toBe(50234.26)
    expect(v.diff).toBeUndefined()
  })

  it('shows the gap to the platform balance and the start that closes it', () => {
    const trades = [t('A', 234.26, 0)]
    const v = accountValue('A', trades, { A: { start: 50000 } }, { A: { cash: 50440.74, at: 1, source: 'manual' } })
    expect(v.diff).toBe(206.48)
    expect(startFromReported(v)).toBe(50206.48)
  })

  it('parses the AddOn accounts.csv and keeps the newer reading', () => {
    const r = parseAccountsCsv('journal_account,account,cashValue,realizedPnl,updated\n1,MFFUEVBLDR1,50440.74,12.5,2026-12-04 22:00:00\n1,Sim101,0,0,2026-12-04 22:00:00\n')
    expect(Object.keys(r)).toEqual(['MFFUEVBLDR1'])
    expect(r.MFFUEVBLDR1.cash).toBe(50440.74)
    const merged = mergeReported({ MFFUEVBLDR1: { cash: 1, at: Date.now() + 1e9, source: 'manual' } }, r)
    expect(merged.MFFUEVBLDR1.cash).toBe(1)
  })

  it('reads amounts typed the Polish way', () => {
    expect(parseAmount('50 440,74')).toBe(50440.74)
    expect(parseAmount('50.440,74')).toBe(50440.74)
    expect(parseAmount('50,440.74 USD')).toBe(50440.74)
    expect(parseAmount('50000')).toBe(50000)
  })
})
