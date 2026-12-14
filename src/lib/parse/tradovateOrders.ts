import type { Fill } from '../types'
import { fillsToRoundTrips } from './fills'
import type { ImportedTrade, ParseOptions } from './index'
import { col, parseDate, parseNum } from './util'

/**
 * Tradovate "Orders" report: one row per order. Only filled orders are used,
 * at their average fill price, then grouped FIFO into round trips.
 * P&L is computed from contract point values (the report itself has no P&L or fees).
 */
export function parseTradovateOrders(rows: Record<string, string>[], opts: ParseOptions) {
  const warnings: string[] = []
  const fills: Fill[] = []
  for (const r of rows) {
    const status = (col(r, 'Status') ?? '').trim().toLowerCase()
    const qty = parseNum(col(r, 'filledQty', 'Filled Qty'))
    if (status && status !== 'filled' && !(qty > 0)) continue
    if (!(qty > 0)) continue
    const bs = (col(r, 'B/S') ?? '').trim().toLowerCase()
    const price = parseNum(col(r, 'avgPrice', 'Avg Fill Price'))
    const time = parseDate(col(r, 'Fill Time', 'Timestamp', 'Date'), opts.dateOrder)
    const symbol = (col(r, 'Contract') ?? '').trim()
    if (!symbol || isNaN(price) || isNaN(time) || !(bs.startsWith('b') || bs.startsWith('s'))) {
      warnings.push(`Pominięto zlecenie: ${Object.values(r).slice(0, 6).join(', ')}`)
      continue
    }
    fills.push({ account: (col(r, 'Account') ?? '').trim() || opts.account, symbol, side: bs.startsWith('b') ? 'buy' : 'sell', qty, price, time })
  }
  const trades: ImportedTrade[] = fillsToRoundTrips(fills).map((rt) => ({ ...rt, source: 'tradovate-orders' as const }))
  const unknown = new Set(trades.filter((t) => isNaN(t.pnl)).map((t) => t.root))
  if (unknown.size) warnings.push(`Nieznana wartość punktu dla: ${[...unknown].join(', ')}. P&L tych trade'ów = 0, użyj raportu Performance.`)
  for (const t of trades) if (isNaN(t.pnl)) t.pnl = 0
  return { trades, warnings }
}
