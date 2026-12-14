import Papa from 'papaparse'
import type { Trade } from './types'
import { net } from './stats'
import { col, parseDate, parseNum } from './parse/util'

/** Per-account settings typed in by the user: starting balance of the (prop) account. */
export type AccountSettings = Record<string, { start?: number }>

/** Account balance as the platform reports it: written by the NinjaTrader AddOn (accounts.csv) or typed in. */
export interface ReportedBalance {
  cash: number
  at: number
  source: 'ninjatrader' | 'manual'
}
export type ReportedBalances = Record<string, ReportedBalance>

export const ACCOUNTS_FILE = /^accounts\.csv$/i

/** accounts.csv from the AddOn: journal_account,account,cashValue,realizedPnl,updated */
export function parseAccountsCsv(text: string): ReportedBalances {
  const rows = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: true }).data
  const out: ReportedBalances = {}
  for (const r of rows) {
    const account = (col(r, 'account') ?? '').trim()
    const cash = parseNum(col(r, 'cashValue'))
    const at = parseDate(col(r, 'updated'), 'mdy')
    if (!account || isNaN(cash) || cash === 0) continue
    out[account] = { cash, at: isNaN(at) ? Date.now() : at, source: 'ninjatrader' }
  }
  return out
}

/** Keep the newer value per account; a manual entry is replaced only by a newer NinjaTrader reading. */
export function mergeReported(prev: ReportedBalances, next: ReportedBalances): ReportedBalances {
  const out = { ...prev }
  for (const [a, b] of Object.entries(next)) if (!out[a] || b.at >= out[a].at) out[a] = b
  return out
}

export interface AccountValue {
  account: string
  start?: number
  /** net P&L of all live trades of the account in the journal */
  net: number
  /** start + net, when the start is known */
  computed?: number
  reported?: ReportedBalance
  /** reported - computed: trades missing from the journal, fees, payouts, resets… */
  diff?: number
}

export function accountValue(account: string, trades: Trade[], settings: AccountSettings, reported: ReportedBalances): AccountValue {
  const n = Math.round(trades.filter((t) => t.account === account).reduce((s, t) => s + net(t), 0) * 100) / 100
  const start = settings[account]?.start
  const computed = start !== undefined ? Math.round((start + n) * 100) / 100 : undefined
  const rep = reported[account]
  const diff = rep && computed !== undefined ? Math.round((rep.cash - computed) * 100) / 100 : undefined
  return { account, start, net: n, computed, reported: rep, diff }
}

/** Starting balance that makes the journal match the platform's balance. */
export const startFromReported = (v: AccountValue) => (v.reported ? Math.round((v.reported.cash - v.net) * 100) / 100 : undefined)

/** "50 000", "50000,00", "50.000,5" → number */
export function parseAmount(s: string): number {
  let t = s.replace(/[\s $]|USD/gi, '')
  if (t.includes(',') && t.includes('.')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  else t = t.replace(',', '.')
  return parseFloat(t)
}
