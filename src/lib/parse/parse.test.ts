import { describe, expect, it } from 'vitest'
import { parseCsv, tradeId } from './index'
import { parseDate, parseMoney } from './util'
import { rootOf } from '../contracts'
import { parseBars } from './bars'

const opts = { account: 'MFFU-1', dateOrder: 'auto' as const }

describe('utils', () => {
  it('parses money', () => {
    expect(parseMoney('$12.50')).toBe(12.5)
    expect(parseMoney('$(25.00)')).toBe(-25)
    expect(parseMoney('($1,250.00)')).toBe(-1250)
    expect(parseMoney('-37,50')).toBe(-37.5)
  })
  it('parses dates', () => {
    expect(parseDate('12/02/2026 15:31:05')).toBe(new Date(2026, 11, 2, 15, 31, 5).getTime())
    expect(parseDate('02.12.2026 15:31:05')).toBe(new Date(2026, 11, 2, 15, 31, 5).getTime())
    expect(parseDate('12/2/2026 3:31:05 PM')).toBe(new Date(2026, 11, 2, 15, 31, 5).getTime())
    expect(parseDate('25/11/2026 09:00:00')).toBe(new Date(2026, 10, 25, 9).getTime())
  })
  it('extracts roots', () => {
    expect(rootOf('MESZ6')).toBe('MES')
    expect(rootOf('NQH27')).toBe('NQ')
    expect(rootOf('MNQ DEC26')).toBe('MNQ')
    expect(rootOf('ES 12-26')).toBe('ES')
    expect(rootOf('M2KZ6')).toBe('M2K')
  })
})

describe('Tradovate Performance', () => {
  const csv = `symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration
MESZ6,-2,0,0.25,101,102,1,6000.00,6004.00,$20.00,12/02/2026 15:30:00,12/02/2026 15:35:00,5min
MESZ6,-2,0,0.25,103,105,1,6001.00,6003.00,$10.00,12/02/2026 15:40:00,12/02/2026 15:50:00,10min
MESZ6,-2,0,0.25,104,105,1,6002.00,6003.00,$5.00,12/02/2026 15:45:00,12/02/2026 15:50:00,5min
MNQZ6,-2,0,0.25,201,200,2,21010.00,21000.00,$(40.00),12/02/2026 16:10:00,12/02/2026 16:00:00,10min`
  const r = parseCsv(csv, opts)
  it('detects the format', () => expect(r.format).toBe('tradovate-performance'))
  it('groups scale-ins into one trade and keeps platform P&L', () => {
    expect(r.trades).toHaveLength(3)
    const [a, b, c] = r.trades
    expect(a).toMatchObject({ side: 'long', qty: 1, entryPrice: 6000, exitPrice: 6004, pnl: 20, account: 'MFFU-1', root: 'MES' })
    expect(b).toMatchObject({ side: 'long', qty: 2, entryPrice: 6001.5, exitPrice: 6003, pnl: 15 })
    expect(c).toMatchObject({ side: 'short', qty: 2, entryPrice: 21000, exitPrice: 21010, pnl: -40, root: 'MNQ' })
  })
  it('gives stable ids', () => {
    expect(tradeId(r.trades[0])).toBe(tradeId(parseCsv(csv, opts).trades[0]))
  })
})

describe('Tradovate Orders', () => {
  const csv = `orderId,Account,Order ID,B/S,Contract,Product,Product Description,avgPrice,filledQty,Fill Time,lastCommandId,Status,_priceFormat,_priceFormatType,_tickSize,spreadDefinitionId,Version ID,Timestamp,Date,Quantity,Text,Type,Limit Price,Stop Price,decimalLimit,decimalStop,Filled Qty,Avg Fill Price,decimalFillAvg
1,MFFUEVRP123,1, Buy,MESZ6,MES,Micro E-mini S&P,6000.00,2,12/02/2026 15:30:00,1, Filled,-2,0,0.25,,1,12/02/2026 15:30:00,12/02/2026,2,,Market,,,,,2,6000.00,6000
2,MFFUEVRP123,2, Sell,MESZ6,MES,Micro E-mini S&P,6005.00,1,12/02/2026 15:35:00,2, Filled,-2,0,0.25,,2,12/02/2026 15:35:00,12/02/2026,1,,Limit,6005,,,,1,6005.00,6005
3,MFFUEVRP123,3, Sell,MESZ6,MES,Micro E-mini S&P,,0,,3, Canceled,-2,0,0.25,,3,12/02/2026 15:36:00,12/02/2026,1,,Stop,,5995,,,0,,
4,MFFUEVRP123,4, Sell,MESZ6,MES,Micro E-mini S&P,5998.00,1,12/02/2026 15:40:00,4, Filled,-2,0,0.25,,4,12/02/2026 15:40:00,12/02/2026,1,,Stop,,5998,,,1,5998.00,5998`
  const r = parseCsv(csv, opts)
  it('matches fills FIFO and computes P&L', () => {
    expect(r.format).toBe('tradovate-orders')
    expect(r.trades).toHaveLength(1)
    // +5 pts and -2 pts on MES ($5/pt) = $15
    expect(r.trades[0]).toMatchObject({ account: 'MFFUEVRP123', side: 'long', qty: 2, exitPrice: 6001.5, pnl: 15 })
  })
})

describe('NinjaTrader', () => {
  const csv = `Trade number,Instrument,Account,Strategy,Market pos.,Qty,Entry price,Exit price,Entry time,Exit time,Entry name,Exit name,Profit,Cum. net profit,Commission,MAE,MFE,ETD,Bars
1,MNQ DEC26,MFFU123,,Short,1,21000.00,20990.00,12/2/2026 3:30:00 PM,12/2/2026 3:45:00 PM,Entry,Exit,$20.00,$20.00,$1.24,$5.00,$30.00,$10.00,3
2,MNQ DEC26,MFFU123,,Long,1,20980.00,20970.00,12/2/2026 4:00:00 PM,12/2/2026 4:10:00 PM,Entry,Stop,($20.00),$0.00,$1.24,$20.00,$4.00,$24.00,2`
  const r = parseCsv(csv, opts)
  it('parses trades with commission', () => {
    expect(r.format).toBe('ninjatrader')
    expect(r.trades).toHaveLength(2)
    expect(r.trades[0]).toMatchObject({ side: 'short', root: 'MNQ', pnl: 20, fees: 1.24 })
    expect(r.trades[1]).toMatchObject({ side: 'long', pnl: -20 })
  })
})

describe('NinjaTrader (Polish locale, with fee columns)', () => {
  const csv = `Trade number;Instrument;Account;Strategy;Market pos.;Qty;Entry price;Exit price;Entry time;Exit time;Entry name;Exit name;Profit;Cum. net profit;Commission;Clearing Fee;Exchange Fee;IP Fee;NFA Fee;MAE;MFE;ETD;Bars;
1;MES DEC26;MFFUEVBLDR1;;Long;2;6 012,25;6 010,50;26.11.2026 3:31:05 PM;26.11.2026 3:40:00 PM;Entry;Stop;-17,50 $;-17,50 $;0,52 $;0,20 $;0,70 $;0,00 $;0,04 $;20,00 $;5,00 $;22,50 $;9;
2;MES DEC26;MFFUEVBLDR1;;Short;1;6 015,00;6 010,00;27.11.2026 10:05:00 AM;27.11.2026 10:20:00 AM;Entry;Target;25,00 $;7,50 $;0,26 $;0,10 $;0,35 $;0,00 $;0,02 $;3,00 $;30,00 $;5,00 $;15;`
  const r = parseCsv(csv, opts)
  it('parses semicolons, decimal commas, dd.mm dates and sums all fees', () => {
    expect(r.format).toBe('ninjatrader')
    expect(r.trades).toHaveLength(2)
    expect(r.trades[0]).toMatchObject({ side: 'long', qty: 2, entryPrice: 6012.25, exitPrice: 6010.5, pnl: -17.5, fees: 1.46, account: 'MFFUEVBLDR1', root: 'MES' })
    expect(r.trades[0].entryTime).toBe(new Date(2026, 10, 26, 15, 31, 5).getTime())
    expect(r.trades[1]).toMatchObject({ side: 'short', pnl: 25, fees: 0.73 })
    expect(r.trades[1].entryTime).toBe(new Date(2026, 10, 27, 10, 5).getTime())
  })
})

describe('bars', () => {
  it('parses NinjaTrader minute export', () => {
    const b = parseBars('20261202 153000;6000;6002;5999;6001;120\n20261202 153100;6001;6003;6000;6002.5;80')
    expect(b).toHaveLength(2)
    expect(b[1]).toMatchObject({ open: 6001, close: 6002.5, volume: 80 })
  })
  it('parses generic CSV', () => {
    const b = parseBars('time,open,high,low,close\n2026-12-02 15:30:00,1,2,0.5,1.5')
    expect(b[0].close).toBe(1.5)
  })
})

it('rejects unknown files', () => {
  expect(() => parseCsv('a,b\n1,2', opts)).toThrow(/Nie rozpoznano/)
})

describe('open positions', async () => {
  const { openPositions, fillsToRoundTrips, openKey } = await import('./fills')
  const t0 = new Date(2026, 11, 3, 15, 30).getTime()
  const f = (side: 'buy' | 'sell', qty: number, price: number, min: number) => ({ account: 'A', symbol: 'MNQ 12-26', side, qty, price, time: t0 + min * 60_000 })
  it('reports a position until it is flat, keyed by its first fill', () => {
    const fills = [f('buy', 1, 100, 0), f('buy', 1, 102, 1)]
    const open = openPositions(fills, t0 + 5 * 60_000)
    expect(open).toHaveLength(1)
    expect(open[0]).toMatchObject({ side: 'long', qty: 2, avgPrice: 101, key: openKey('A', 'MNQ 12-26', t0) })
    const closed = [...fills, f('sell', 2, 105, 3)]
    expect(openPositions(closed, t0 + 5 * 60_000)).toHaveLength(0)
    // the same key links the closed trade to rules ticked while it was open
    const [rt] = fillsToRoundTrips(closed)
    expect(openKey(rt.account, rt.symbol, rt.entryTime)).toBe(open[0].key)
  })
  it('drops a stale orphan fill instead of pairing it with the next day', () => {
    const fills = [f('sell', 1, 100, 0), f('buy', 1, 90, 60 * 20), f('sell', 1, 95, 60 * 20 + 5)]
    const rts = fillsToRoundTrips(fills)
    expect(rts).toHaveLength(1)
    expect(rts[0]).toMatchObject({ side: 'long', entryPrice: 90, exitPrice: 95 })
    expect(openPositions(fills.slice(0, 1), t0 + 60 * 20 * 60_000)).toHaveLength(0)
  })
  it('treats adding to a position as one trade with an average entry and FIFO P&L', () => {
    const g = (side: 'buy' | 'sell', qty: number, price: number, min: number) => ({ ...f(side, qty, price, min), symbol: 'MGCG7', fee: 1 })
    const [rt] = fillsToRoundTrips([g('buy', 1, 2000, 0), g('buy', 1, 2005, 5), g('sell', 2, 2010, 10)])
    expect(rt).toMatchObject({ side: 'long', qty: 2, entryPrice: 2002.5, exitPrice: 2010, pnl: 150, fees: 3 })
  })
  it('charges the fee of a fill that flips the position only once', () => {
    const g = (side: 'buy' | 'sell', qty: number, price: number, min: number) => ({ ...f(side, qty, price, min), symbol: 'MGCG7', fee: 2 })
    const rts = fillsToRoundTrips([g('buy', 1, 2000, 0), g('sell', 2, 2010, 5), g('buy', 1, 2000, 10)])
    expect(rts.map((t) => t.fees)).toEqual([3, 3])
  })
})

describe('executions', async () => {
  const { describeExecutions } = await import('../executions')
  const { fillsToRoundTrips, openPositions } = await import('./fills')
  const t0 = new Date(2026, 11, 5, 15, 30).getTime()
  const f = (side: 'buy' | 'sell', qty: number, price: number, min: number) => ({ account: 'A', symbol: 'MGCG7', side, qty, price, time: t0 + min * 60_000 })
  it('keeps every fill of a scaled position and labels it', () => {
    const fills = [f('buy', 1, 2000, 0), f('buy', 1, 2005, 5), f('sell', 1, 2008, 8), f('sell', 1, 2010, 10)]
    const [rt] = fillsToRoundTrips(fills)
    expect(rt.executions.map((e) => e.qty)).toEqual([1, 1, 1, 1])
    expect(describeExecutions(rt.side, rt.executions).map((e) => [e.kind, e.position])).toEqual([['entry', 1], ['add', 2], ['partial', 1], ['exit', 0]])
    const [open] = openPositions(fills.slice(0, 2), t0 + 6 * 60_000)
    expect(open.executions).toHaveLength(2)
  })
  it('gives a flipping fill only its own part on each trade', () => {
    const rts = fillsToRoundTrips([f('buy', 1, 2000, 0), f('sell', 3, 2010, 5), f('buy', 2, 2000, 10)])
    expect(rts[0].executions.map((e) => e.qty)).toEqual([1, 1])
    expect(rts[1].executions.map((e) => [e.side, e.qty])).toEqual([['sell', 2], ['buy', 2]])
  })
  it('rebuilds fills from a NinjaTrader Trades export', () => {
    const csv = `Instrument,Account,Market pos.,Qty,Entry price,Exit price,Entry time,Exit time,Profit,Commission
MGC 02-27,A,Long,1,2000,2010,12/5/2026 3:30:00 PM,12/5/2026 3:40:00 PM,$100.00,$0.00
MGC 02-27,A,Long,1,2000,2012,12/5/2026 3:30:00 PM,12/5/2026 3:45:00 PM,$120.00,$0.00`
    const t = parseCsv(csv, { account: 'A', dateOrder: 'mdy' }).trades[0]
    expect(t.qty).toBe(2)
    expect(t.executions!.map((e) => [e.side, e.qty, e.price])).toEqual([['buy', 2, 2000], ['sell', 1, 2010], ['sell', 1, 2012]])
  })
})
