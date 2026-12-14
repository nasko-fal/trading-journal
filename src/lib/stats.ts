import type { Rule, Trade } from './types'
import { autoChecks, type StrategySettings } from './strategy'

export const net = (t: Trade) => t.pnl - (t.fees ?? 0)

/**
 * What win/loss statistics are counted on. 'gross' = before fees, like NinjaTrader's and the prop firm's
 * performance panels (a +1.50 trade with 1.88 fees is a win); 'net' = after fees.
 */
export type StatsBasis = 'gross' | 'net'

export type Compliance = 'ok' | 'broken' | 'unreviewed' | 'skipped'

/**
 * A trade is compliant when every active rule is marked as followed and every automatic check passes
 * (max loss, no entry right after an open). A failed automatic check breaks the trade even before review.
 * Unreviewed trades from before the review cut-off date are 'skipped': they count for P&L,
 * but are not waiting for review and don't affect discipline stats.
 */
export function compliance(t: Trade, rules: Rule[], reviewFrom?: number | null, strategy?: StrategySettings): Compliance {
  const active = rules.filter((r) => r.active)
  const marks = active.map((r) => t.rules?.[r.id])
  let c: Compliance = 'unreviewed'
  if (active.length && marks.some((m) => m === false)) c = 'broken'
  else if (active.length && marks.every((m) => m === true)) c = 'ok'
  const beforeCutoff = !!reviewFrom && t.entryTime < reviewFrom
  if (c === 'unreviewed' && beforeCutoff) return 'skipped'
  if (strategy && c !== 'broken' && autoChecks(t, strategy).some((a) => !a.ok)) return 'broken'
  return c
}

export interface Stats {
  count: number
  /** always after fees */
  net: number
  gross: number
  fees: number
  wins: number
  losses: number
  winRate: number
  avgWin: number
  avgLoss: number
  profitFactor: number
  expectancy: number
  best: number
  worst: number
  avgR?: number
}

export function computeStats(trades: Trade[], basis: StatsBasis = 'net'): Stats {
  const val = basis === 'gross' ? (t: Trade) => t.pnl : net
  const pnls = trades.map(val)
  const winsArr = pnls.filter((p) => p > 0)
  const lossArr = pnls.filter((p) => p < 0)
  const grossWin = winsArr.reduce((a, b) => a + b, 0)
  const grossLoss = -lossArr.reduce((a, b) => a + b, 0)
  const total = pnls.reduce((a, b) => a + b, 0)
  const gross = trades.reduce((a, t) => a + t.pnl, 0)
  const fees = trades.reduce((a, t) => a + (t.fees ?? 0), 0)
  const withR = trades.filter((t) => t.riskUsd && t.riskUsd > 0)
  return {
    count: trades.length,
    net: gross - fees,
    gross,
    fees,
    wins: winsArr.length,
    losses: lossArr.length,
    winRate: trades.length ? winsArr.length / trades.length : 0,
    avgWin: winsArr.length ? grossWin / winsArr.length : 0,
    avgLoss: lossArr.length ? -grossLoss / lossArr.length : 0,
    profitFactor: grossLoss ? grossWin / grossLoss : grossWin ? Infinity : 0,
    expectancy: trades.length ? total / trades.length : 0,
    best: pnls.length ? Math.max(...pnls) : 0,
    worst: pnls.length ? Math.min(...pnls) : 0,
    avgR: withR.length ? withR.reduce((s, t) => s + val(t) / t.riskUsd!, 0) / withR.length : undefined,
  }
}

export function dayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Daily P&L keyed by local date of the trade's exit. */
export function dailyPnl(trades: Trade[]): Map<string, { pnl: number; count: number }> {
  const m = new Map<string, { pnl: number; count: number }>()
  for (const t of trades) {
    const k = dayKey(t.exitTime)
    const e = m.get(k) ?? { pnl: 0, count: 0 }
    e.pnl += net(t)
    e.count++
    m.set(k, e)
  }
  return m
}

const usdFmt = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
export const usd = (n: number) => usdFmt.format(n)
export const pct = (n: number) => `${(n * 100).toFixed(1)}%`
export const fmtTime = (ms: number) =>
  new Date(ms).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
export const fmtDuration = (ms: number) => {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
