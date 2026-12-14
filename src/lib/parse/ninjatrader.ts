import { ninjaGross, rootOf } from '../contracts'
import type { Execution } from '../types'
import type { ImportedTrade, ParseOptions } from './index'
import { col, parseDate, parseMoney, parseNum } from './util'

/**
 * NinjaTrader 8 "Trades" grid export (Trade Performance → Trades → right click → Export).
 * One row per trade: Instrument, Account, Market pos., Qty, Entry price, Exit price,
 * Entry time, Exit time, Profit, Commission, ...
 * NinjaTrader splits a scaled position into several rows; rows with the same entry time
 * are merged into one trade.
 */
export function parseNinjaTrader(rows: Record<string, string>[], opts: ParseOptions) {
  const warnings: string[] = []
  const trades: ImportedTrade[] = []
  const fees: number[] = []
  for (const r of rows) {
    const instrument = (col(r, 'Instrument') ?? '').trim()
    const pos = (col(r, 'Market pos.', 'Market pos') ?? '').trim().toLowerCase()
    const qty = parseNum(col(r, 'Qty', 'Quantity'))
    const entryPrice = parseNum(col(r, 'Entry price'))
    const exitPrice = parseNum(col(r, 'Exit price'))
    const entryTime = parseDate(col(r, 'Entry time'), opts.dateOrder)
    const exitTime = parseDate(col(r, 'Exit time'), opts.dateOrder)
    const pnl = parseMoney(col(r, 'Profit'))
    // Commission and the exchange/clearing/NFA fees are separate columns, and Profit already has them taken off.
    const commission = ['Commission', 'Clearing Fee', 'Exchange Fee', 'IP Fee', 'NFA Fee', 'Fees']
      .map((c) => parseMoney(col(r, c)))
      .filter((v) => !isNaN(v))
      .reduce((a, v) => a + Math.abs(v), 0)
    if (!instrument || !(qty > 0) || isNaN(entryTime) || isNaN(exitTime)) {
      warnings.push(`Pominięto wiersz: ${Object.values(r).slice(0, 6).join(', ')}`)
      continue
    }
    const root = rootOf(instrument)
    const side = pos.startsWith('s') ? 'short' : 'long'
    trades.push({
      account: (col(r, 'Account') ?? '').trim() || opts.account,
      symbol: instrument,
      root,
      side,
      qty,
      entryPrice,
      exitPrice,
      entryTime,
      exitTime,
      pnl: isNaN(pnl) ? 0 : ninjaGross(pnl, Math.round(commission * 100) / 100, { root, side, qty, entryPrice, exitPrice }),
      source: 'ninjatrader',
      executions: [
        { side: side === 'long' ? 'buy' : 'sell', qty, price: entryPrice, time: entryTime },
        { side: side === 'long' ? 'sell' : 'buy', qty, price: exitPrice, time: exitTime },
      ],
    })
    fees.push(Math.round(commission * 100) / 100)
  }
  // merge partial rows of the same position
  const merged = new Map<string, ImportedTrade>()
  trades.forEach((t, i) => {
    const k = `${t.account}|${t.symbol}|${t.side}|${t.entryTime}`
    const ex = merged.get(k)
    const fee = fees[i]
    if (!ex) {
      merged.set(k, { ...t, fees: fee })
      return
    }
    const q = ex.qty + t.qty
    ex.entryPrice = (ex.entryPrice * ex.qty + t.entryPrice * t.qty) / q
    ex.exitPrice = (ex.exitPrice * ex.qty + t.exitPrice * t.qty) / q
    ex.exitTime = Math.max(ex.exitTime, t.exitTime)
    ex.pnl = Math.round((ex.pnl + t.pnl) * 100) / 100
    ex.fees = Math.round(((ex.fees ?? 0) + fee) * 100) / 100
    ex.qty = q
    ex.executions = [...(ex.executions ?? []), ...(t.executions ?? [])]
  })
  const trades2 = [...merged.values()]
  for (const t of trades2) t.executions = mergeExecutions(t.executions ?? [], t.side === 'long' ? 'buy' : 'sell')
  return { trades: trades2, warnings }
}

/** Rows of one position repeat the shared entry fill; sum fills with the same side, time and price. */
function mergeExecutions(list: Execution[], openSide: Execution['side']): Execution[] {
  const m = new Map<string, Execution>()
  for (const e of list) {
    const k = `${e.side}|${e.time}|${e.price}`
    const ex = m.get(k)
    if (ex) ex.qty += e.qty
    else m.set(k, { ...e })
  }
  const rank = (e: Execution) => (e.side === openSide ? 0 : 1)
  return [...m.values()].sort((a, b) => a.time - b.time || rank(a) - rank(b))
}
