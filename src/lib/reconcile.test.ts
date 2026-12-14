import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from './db'
import { parseCsv, tradeId } from './parse'
import { reconcileTrades } from './reconcile'
import { net } from './stats'
import type { Trade } from './types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })

// NinjaTrader Trades grid: Profit already has the fees (Commission + Clearing + Exchange + NFA) taken off
const GRID = `Trade number;Instrument;Account;Strategy;Market pos.;Qty;Entry price;Exit price;Entry time;Exit time;Entry name;Exit name;Profit;Cum. net profit;Commission;Clearing Fee;Exchange Fee;IP Fee;NFA Fee;MAE;MFE;ETD;Bars;
1;MNQ 12-26;ACC1;;Long;1;26742,75;26720,50;24.11.2026 09:30:50;24.11.2026 09:50:08;;;-46,38 $;-46,38 $;0,78 $;0,38 $;0,70 $;0,00 $;0,02 $;44,50 $;44,50 $;90,88 $;0;
2;MGC 12-26;ACC1;;Long;1;3620,3;3608,7;24.11.2026 15:57:00;24.11.2026 16:02:30;;;-118,58 $;-164,96 $;0,78 $;0,38 $;1,40 $;0,00 $;0,02 $;116,00 $;116,00 $;234,58 $;0;
3;MNQ 12-26;ACC1;;Long;1;27458,00;27464,25;3.12.2026 16:15:34;3.12.2026 16:21:03;;;10,62 $;-154,34 $;0,78 $;0,38 $;0,70 $;0,00 $;0,02 $;12,50 $;12,50 $;1,88 $;0;
4;MNQ 12-26;ACC1;;Long;1;27547,50;27459,50;3.12.2026 16:19:08;3.12.2026 16:21:03;;;-177,88 $;-332,22 $;0,78 $;0,38 $;0,70 $;0,00 $;0,02 $;176,00 $;176,00 $;353,88 $;0;
`
// AddOn fills (no commission): one trade that is also in the grid, and the scaled position of rows 3+4 as one trade
const FILLS = `journal_fill,account,instrument,side,qty,price,time,executionId,commission
1,ACC1,MNQ 12-26,buy,1,27445.25,2026-12-03 09:38:02.252,a1,0
1,ACC1,MNQ 12-26,sell,1,27409.75,2026-12-03 09:40:59.899,a2,0
1,ACC1,MNQ 12-26,buy,1,27458,2026-12-03 16:15:34.767,a3,0
1,ACC1,MNQ 12-26,buy,1,27547.5,2026-12-03 16:19:08.142,a4,0
1,ACC1,MNQ 12-26,sell,1,27464.25,2026-12-03 16:21:03.161,a5,0
1,ACC1,MNQ 12-26,sell,1,27459.5,2026-12-03 16:21:03.479,a6,0
`

const store = async (csv: string, extra: Partial<Trade> = {}) => {
  const r = parseCsv(csv, { account: 'x', dateOrder: 'auto' })
  const trades = r.trades.map((t) => ({ ...t, id: tradeId(t), fees: t.fees ?? 0, importedAt: 1, rules: {}, notes: '', tags: [], ...extra }) as Trade)
  const existing = await db.trades.bulkGet(trades.map((t) => t.id))
  await db.trades.bulkPut(trades.filter((_, i) => !existing[i]))
}
const total = async () => Math.round((await db.trades.toArray()).reduce((s, t) => s + net(t), 0) * 100) / 100

describe('NinjaTrader reconcile', () => {
  beforeEach(() => db.trades.clear())

  it('keeps NinjaTrader Profit as net (fees not taken off twice)', async () => {
    const r = parseCsv(GRID, { account: 'x', dateOrder: 'auto' })
    const t = r.trades[0]
    expect(t.pnl).toBe(-44.5)
    expect(t.fees).toBe(1.88)
    expect(r.trades.reduce((s, t) => s + t.pnl - (t.fees ?? 0), 0)).toBeCloseTo(-46.38 - 118.58 + 10.62 - 177.88, 2)
  })

  it('repairs old data: double fees, AddOn duplicates, missing AddOn fees', async () => {
    await store(FILLS)
    await store(GRID)
    // simulate trades saved by the old parser: pnl = NinjaTrader's net Profit
    const old = (await db.trades.toArray()).filter((t) => t.source === 'ninjatrader')
    await db.trades.bulkPut(old.map((t) => ({ ...t, pnl: Math.round((t.pnl - t.fees) * 100) / 100 })))
    await db.trades.update((await db.trades.toArray()).filter((t) => t.source === 'ninjatrader-auto').find((t) => t.qty === 2)!.id, { rules: { zone: true } })

    const res = await reconcileTrades()
    expect(res).toEqual({ fixedPnl: 4, removed: 1, feesSet: 1 })
    const all = await db.trades.toArray()
    expect(all.length).toBe(5)
    // grid net + AddOn-only trade (-71 gross, 1.88 estimated fee)
    expect(await total()).toBe(Math.round((-46.38 - 118.58 + 10.62 - 177.88 - 72.88) * 100) / 100)
    // the review of the removed AddOn trade moved to the export trades
    expect(all.filter((t) => t.rules.zone).length).toBe(2)
    // idempotent
    expect(await reconcileTrades()).toEqual({ fixedPnl: 0, removed: 0, feesSet: 0 })
  })

  it('moves screenshots pasted on an AddOn trade to the export that replaces it', async () => {
    await store(FILLS)
    const auto = (await db.trades.toArray()).find((t) => t.source === 'ninjatrader-auto' && t.qty === 2)!
    await db.trades.update(auto.id, { images: ['data:image/jpeg;base64,AAA'] })
    await store(GRID)
    await reconcileTrades()
    const withImages = (await db.trades.toArray()).filter((t) => t.images?.length)
    expect(withImages.length).toBe(2)
    expect(withImages.every((t) => t.source === 'ninjatrader' && t.images![0] === 'data:image/jpeg;base64,AAA')).toBe(true)
  })
})
