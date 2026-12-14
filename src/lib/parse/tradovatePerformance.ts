import type { Fill } from '../types'
import { fillsToRoundTrips } from './fills'
import type { ImportedTrade, ParseOptions } from './index'
import { col, parseDate, parseMoney, parseNum } from './util'
import { round2 } from './fills'

/**
 * Tradovate "Performance" report: one row per matched buy/sell lot.
 * Columns: symbol, qty, buyPrice, sellPrice, pnl, boughtTimestamp, soldTimestamp, buyFillId, sellFillId, ...
 * Rows are rebuilt into fills (deduped by fill id), grouped into flat-to-flat round trips,
 * and each trade's P&L is the sum of the platform's own row P&L.
 */
export function parseTradovatePerformance(rows: Record<string, string>[], opts: ParseOptions) {
  const warnings: string[] = []
  const fills = new Map<string, Fill>()
  const lots: { symbol: string; start: number; end: number; pnl: number }[] = []
  for (const r of rows) {
    const symbol = (col(r, 'symbol') ?? '').trim()
    const qty = parseNum(col(r, 'qty'))
    const buyPrice = parseNum(col(r, 'buyPrice'))
    const sellPrice = parseNum(col(r, 'sellPrice'))
    const bt = parseDate(col(r, 'boughtTimestamp'), opts.dateOrder)
    const st = parseDate(col(r, 'soldTimestamp'), opts.dateOrder)
    const pnl = parseMoney(col(r, 'pnl'))
    if (!symbol || !(qty > 0) || isNaN(bt) || isNaN(st)) {
      warnings.push(`Pominięto wiersz: ${Object.values(r).slice(0, 6).join(', ')}`)
      continue
    }
    const buyId = col(r, 'buyFillId') || `b${symbol}${bt}${buyPrice}`
    const sellId = col(r, 'sellFillId') || `s${symbol}${st}${sellPrice}`
    addFill(fills, buyId, { account: opts.account, symbol, side: 'buy', qty, price: buyPrice, time: bt })
    addFill(fills, sellId, { account: opts.account, symbol, side: 'sell', qty, price: sellPrice, time: st })
    lots.push({ symbol, start: Math.min(bt, st), end: Math.max(bt, st), pnl })
  }
  const trades: ImportedTrade[] = fillsToRoundTrips([...fills.values()]).map((rt) => {
    const mine = lots.filter((l) => l.symbol === rt.symbol && l.start >= rt.entryTime && l.end <= rt.exitTime)
    const pnl = mine.length && mine.every((l) => !isNaN(l.pnl)) ? round2(mine.reduce((s, l) => s + l.pnl, 0)) : rt.pnl
    return { ...rt, pnl, source: 'tradovate-performance' as const }
  })
  return { trades, warnings }
}

function addFill(map: Map<string, Fill>, id: string, f: Fill) {
  const ex = map.get(id)
  if (ex) ex.qty += f.qty
  else map.set(id, { ...f })
}
