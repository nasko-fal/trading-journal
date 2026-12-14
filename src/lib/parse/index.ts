import Papa from 'papaparse'
import type { Trade } from '../types'
import { hashId, hasCols, type DateOrder } from './util'
import { parseTradovatePerformance } from './tradovatePerformance'
import { parseTradovateOrders } from './tradovateOrders'
import { parseNinjaTrader } from './ninjatrader'
import { parseNinjaFills } from './ninjaFills'

export type ImportedTrade = Omit<Trade, 'rules' | 'notes' | 'tags' | 'rating' | 'riskUsd' | 'confirmations' | 'importedAt' | 'id' | 'fees'> & { fees?: number }

/** Formats the importer understands ('tradingview-replay' is only on trades from older versions). */
export type ImportFormat = Exclude<Trade['source'], 'tradingview-replay'>

export interface ParseResult {
  format: ImportFormat
  formatLabel: string
  trades: ImportedTrade[]
  warnings: string[]
}

export interface ParseOptions {
  /** Used when the file has no account column (Tradovate Performance). */
  account: string
  dateOrder: DateOrder
}

export function detectFormat(headers: string[]): ImportFormat | null {
  if (hasCols(headers, 'journal_fill', 'executionId')) return 'ninjatrader-auto'
  if (hasCols(headers, 'buyFillId', 'sellFillId', 'boughtTimestamp', 'soldTimestamp')) return 'tradovate-performance'
  if (hasCols(headers, 'Market pos.', 'Entry price', 'Exit price')) return 'ninjatrader'
  if (hasCols(headers, 'B/S', 'Contract') && (hasCols(headers, 'avgPrice') || hasCols(headers, 'Avg Fill Price'))) return 'tradovate-orders'
  return null
}

export function parseCsv(text: string, opts: ParseOptions): ParseResult {
  // NinjaTrader exports with ';' in some locales; let papaparse detect the delimiter.
  const res = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: true })
  const headers = res.meta.fields ?? []
  const format = detectFormat(headers)
  if (!format) {
    throw new Error(
      `Nie rozpoznano formatu pliku. Kolumny: ${headers.slice(0, 12).join(', ')}${headers.length > 12 ? '…' : ''}. ` +
        'Obsługiwane: Tradovate Performance, Tradovate Orders, NinjaTrader Trades.',
    )
  }
  const rows = res.data
  switch (format) {
    case 'tradovate-performance':
      return { format, formatLabel: 'Tradovate – Performance', ...parseTradovatePerformance(rows, opts) }
    case 'tradovate-orders':
      return { format, formatLabel: 'Tradovate – Orders', ...parseTradovateOrders(rows, opts) }
    case 'ninjatrader':
      return { format, formatLabel: 'NinjaTrader – Trades', ...parseNinjaTrader(rows, opts) }
    case 'ninjatrader-auto':
      return { format, formatLabel: 'NinjaTrader – dodatek (fille)', ...parseNinjaFills(rows, opts) }
  }
}

/** Content-based id: the same trade imported twice (even from a different report type) gets the same id. */
export function tradeId(t: ImportedTrade): string {
  return hashId(t.account, t.root, t.side, t.qty, Math.round(t.entryTime / 1000), Math.round(t.exitTime / 1000))
}
