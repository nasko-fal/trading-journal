import type { Fill } from '../types'
import { fillsToRoundTrips } from './fills'
import type { ImportedTrade, ParseOptions } from './index'
import { col, parseDate, parseNum } from './util'

/** Fills written by the TradeJournalExporter NinjaTrader AddOn (ninjatrader/TradeJournalExporter.cs). */
export function parseNinjaFills(rows: Record<string, string>[], opts: ParseOptions) {
  const { fills, warnings } = rowsToFills(rows, opts)
  const trades: ImportedTrade[] = fillsToRoundTrips(fills).map((rt) => ({ ...rt, source: 'ninjatrader-auto' as const }))
  const unknown = new Set(trades.filter((t) => isNaN(t.pnl)).map((t) => t.root))
  if (unknown.size) warnings.push(`Nieznana wartość punktu dla: ${[...unknown].join(', ')}. P&L tych trade'ów = 0.`)
  for (const t of trades) if (isNaN(t.pnl)) t.pnl = 0
  return { trades, warnings, fills }
}

export function rowsToFills(rows: Record<string, string>[], opts: ParseOptions) {
  const warnings: string[] = []
  const fills: Fill[] = []
  const seen = new Set<string>()
  for (const r of rows) {
    const id = col(r, 'executionId') ?? ''
    if (id && seen.has(id)) continue
    seen.add(id)
    const side = (col(r, 'side') ?? '').trim().toLowerCase()
    const f: Fill = {
      account: (col(r, 'account') ?? '').trim() || opts.account,
      symbol: (col(r, 'instrument') ?? '').trim(),
      side: side === 'buy' ? 'buy' : 'sell',
      qty: parseNum(col(r, 'qty')),
      price: parseNum(col(r, 'price')),
      time: parseDate(col(r, 'time'), 'mdy'),
      fee: Math.abs(parseNum(col(r, 'commission')) || 0),
    }
    if (!f.symbol || !(f.qty > 0) || isNaN(f.price) || isNaN(f.time) || (side !== 'buy' && side !== 'sell')) {
      warnings.push(`Pominięto fill: ${Object.values(r).slice(0, 7).join(', ')}`)
      continue
    }
    fills.push(f)
  }
  return { fills, warnings }
}
