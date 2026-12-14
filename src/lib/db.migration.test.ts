import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'

describe('rules migration', () => {
  it('switches off the first rule set and adds the new hard rules, keeping marks', async () => {
    const old = new Dexie('trading-journal')
    old.version(1).stores({ trades: 'id, account, root, entryTime, exitTime', rules: 'id, order', bars: 'root', settings: 'key' })
    await old.table('rules').bulkAdd([
      { id: 'vwap', name: 'VWAP', active: true, order: 0 },
      { id: 'mine', name: 'Moja zasada', active: true, order: 1 },
    ])
    await old.table('trades').bulkAdd([
      { id: 'live', account: 'MFF', root: 'MNQ', entryTime: 1, exitTime: 2 },
      { id: 'bt', account: 'Backtest (TradingView)', root: 'MNQ', entryTime: 1, exitTime: 2, backtest: true },
    ])
    old.close()
    const { db } = await import('./db')
    const rules = await db.rules.orderBy('order').toArray()
    expect(rules.find((r) => r.id === 'vwap')?.active).toBe(false)
    expect(rules.find((r) => r.id === 'mine')?.active).toBe(true)
    expect(rules.filter((r) => r.active).map((r) => r.id)).toEqual(['zone', 'context', 'risk-plan', 'own-decision', 'mine'])
    // backtest trades from older versions are deleted, live ones stay
    expect((await db.trades.toArray()).map((t) => t.id)).toEqual(['live'])
  })
})
