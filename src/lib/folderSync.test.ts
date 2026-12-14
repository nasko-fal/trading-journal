import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from './db'
import { savePendingReview, syncFolder } from './folderSync'
import { getSetting } from './db'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })

const FILLS = `journal_fill,account,instrument,side,qty,price,time,executionId,commission
1,MFFUEVBLDR1,MNQ 12-26,buy,1,27458,2026-12-03 16:15:34.120,e1,0.52
1,MFFUEVBLDR1,MNQ 12-26,sell,1,27459.5,2026-12-03 16:21:06.400,e2,0.52
1,MFFUEVBLDR1,MNQ 12-26,sell,2,27470,2026-12-03 17:00:00.000,e3,1.04
`
const FILLS2 = `journal_fill,account,instrument,side,qty,price,time,executionId,commission
1,MFFUEVBLDR1,MNQ 12-26,buy,2,27460,2026-12-04 00:05:00.000,e4,1.04
`
const BARS = `time,open,high,low,close,volume
2026-12-03 16:15:00,27450,27460,27449,27458,100
2026-12-03 16:16:00,27458,27462,27455,27460,80
`

function folder(files: Record<string, { text: string; lastModified: number }>) {
  return {
    name: 'journal',
    async *values() {
      for (const [name, f] of Object.entries(files))
        yield { kind: 'file', name, getFile: async () => ({ text: async () => f.text, lastModified: f.lastModified }) }
    },
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
  } as never
}

describe('folder sync', () => {
  beforeEach(async () => {
    await Promise.all([db.trades.clear(), db.bars.clear(), db.settings.clear()])
  })

  it('imports AddOn fills across files, candles, and does not duplicate on re-sync', async () => {
    const files = {
      'fills-2026-12-03.csv': { text: FILLS, lastModified: 1 },
      'fills-2026-12-04.csv': { text: FILLS2, lastModified: 1 },
      'bars-MNQ-2026-12-03.csv': { text: BARS, lastModified: 1 },
    }
    const r = await syncFolder(folder(files))
    expect(r).toMatchObject({ newTrades: 2, barFiles: 1, errors: [] })
    const trades = await db.trades.orderBy('entryTime').toArray()
    expect(trades[0]).toMatchObject({ side: 'long', qty: 1, pnl: 3, fees: 1.04, root: 'MNQ', source: 'ninjatrader-auto' })
    // short opened on 12-03 and closed after midnight in the next file
    expect(trades[1]).toMatchObject({ side: 'short', qty: 2, entryPrice: 27470, exitPrice: 27460, pnl: 40, fees: 2.08 })
    expect((await db.bars.get('MNQ'))?.bars).toHaveLength(2)

    const again = await syncFolder(folder(files))
    expect(again.newTrades).toBe(0)
    expect(again.barFiles).toBe(0)
    expect(await db.trades.count()).toBe(2)
  })

  it('reads the screenshot list written by the AddOn and does not import it as trades', async () => {
    const shots = `journal_shot,account,instrument,time,kind,file,chart
1,MFFUEVBLDR1,MNQ 12-26,2026-12-03 16:15:34.120,entry,zrzuty/a.png,1 Minute
`
    const r = await syncFolder(folder({ 'fills-2026-12-03.csv': { text: FILLS, lastModified: 1 }, 'zrzuty.csv': { text: shots, lastModified: 1 } }))
    expect(r).toMatchObject({ newTrades: 1, otherFiles: 0, errors: [] })
    expect(await getSetting<{ file: string }[]>('chartShots', [])).toMatchObject([{ file: 'zrzuty/a.png', kind: 'entry' }])
  })

  it('keeps journal fields when a trade is seen again', async () => {
    const files = { 'fills-2026-12-03.csv': { text: FILLS, lastModified: 1 } }
    await syncFolder(folder(files))
    const [t] = await db.trades.toArray()
    await db.trades.update(t.id, { notes: 'moja notatka', rules: { vwap: true } })
    await syncFolder(folder({ 'fills-2026-12-03.csv': { text: FILLS + '1,MFFUEVBLDR1,MES 12-26,buy,1,6000,2026-12-03 18:00:00.000,e9,0.3\n', lastModified: 2 } }))
    expect((await db.trades.get(t.id))?.notes).toBe('moja notatka')
  })
  it('shows an open position and attaches rules ticked during it to the closed trade', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 3, 17, 5), toFake: ['Date'] })
    const open = FILLS.split('\n').slice(0, 2).join('\n') + '\n'
    const r1 = await syncFolder(folder({ 'fills-2026-12-03.csv': { text: open, lastModified: 1 } }))
    expect(r1.newTrades).toBe(0)
    const positions = await getSetting<{ key: string }[]>('openPositions', [])
    expect(positions).toHaveLength(1)
    await savePendingReview(positions[0].key, { rules: { vwap: true, structure: false }, notes: 'wejście na VWAP' })
    const r2 = await syncFolder(folder({ 'fills-2026-12-03.csv': { text: FILLS, lastModified: 2 } }))
    expect(r2.newTrades).toBe(1)
    const t = (await db.trades.toArray())[0]
    expect(t.rules).toEqual({ vwap: true, structure: false })
    expect(t.notes).toBe('wejście na VWAP')
    expect(await getSetting('openPositions', [1])).toHaveLength(1) // the short from 17:00 is still open
    vi.useRealTimers()
  })

  it('reads account balances written by the AddOn', async () => {
    const h = folder({ 'accounts.csv': { text: 'journal_account,account,cashValue,realizedPnl,updated\n1,MFFUEVBLDR1,50440.74,0,2026-12-04 22:00:00\n', lastModified: 1 } })
    const res = await syncFolder(h)
    expect(res.otherFiles).toBe(0)
    expect(res.errors).toEqual([])
    const rep = await getSetting<Record<string, { cash: number }>>('accountReported', {})
    expect(rep.MFFUEVBLDR1.cash).toBe(50440.74)
  })
})
