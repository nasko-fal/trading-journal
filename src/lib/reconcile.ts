import { db } from './db'
import { grossFromPrices } from './contracts'
import type { Execution, Trade } from './types'

type TradeLike = Pick<Trade, 'account' | 'root' | 'side' | 'qty' | 'entryPrice' | 'exitPrice' | 'entryTime' | 'exitTime' | 'pnl' | 'source'> & { fees?: number }

const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * The AddOn makes one trade per flat-to-flat position, a NinjaTrader Trades export makes one per entry/exit pair,
 * so a scaled position shows up as different trades. Export trades of the same account, product and side
 * that lie inside the AddOn trade's time span replace it (they also carry the real fees).
 */
export function coveringExports<T extends TradeLike>(auto: TradeLike, exports: T[]): T[] {
  return exports.filter(
    (e) =>
      e.source === 'ninjatrader' &&
      e.account === auto.account &&
      e.root === auto.root &&
      e.side === auto.side &&
      e.entryTime >= auto.entryTime - 1000 &&
      e.exitTime <= auto.exitTime + 1000,
  )
}

export function isCoveredByExport(auto: TradeLike, exports: TradeLike[]): boolean {
  if (auto.source !== 'ninjatrader-auto') return false
  const cov = coveringExports(auto, exports)
  return cov.length > 0 && cov.reduce((s, e) => s + e.qty, 0) >= auto.qty
}

/** Fee per contract seen in NinjaTrader exports for this account and product (median), to price AddOn trades with no commission. */
export function feePerContract(account: string, root: string, exports: TradeLike[]): number | undefined {
  const per = exports
    .filter((e) => e.source === 'ninjatrader' && e.account === account && e.root === root && (e.fees ?? 0) > 0 && e.qty > 0)
    .map((e) => (e.fees ?? 0) / e.qty)
    .sort((a, b) => a - b)
  return per.length ? per[Math.floor(per.length / 2)] : undefined
}

const reviewed = (t: Trade) => Object.keys(t.rules ?? {}).length > 0 || !!t.notes || !!t.tags?.length || t.rating !== undefined

/**
 * Repairs trades already stored: fees counted twice in NinjaTrader exports, AddOn trades duplicated by
 * an export of the same position, AddOn trades without fees. Safe to run any number of times.
 */
export async function reconcileTrades(): Promise<{ fixedPnl: number; removed: number; feesSet: number }> {
  const res = { fixedPnl: 0, removed: 0, feesSet: 0 }
  await db.transaction('rw', db.trades, async () => {
    const all = await db.trades.toArray()
    const exports = all.filter((t) => t.source === 'ninjatrader')
    const put = new Map<string, Trade>()
    for (const t of exports) {
      if (!t.fees) continue
      const gross = grossFromPrices(t)
      if (gross !== undefined && Math.abs(t.pnl - gross) > 0.015 && Math.abs(t.pnl + t.fees - gross) < 0.015) {
        t.pnl = gross
        put.set(t.id, t)
        res.fixedPnl++
      }
    }
    const remove: string[] = []
    for (const a of all) {
      if (a.source !== 'ninjatrader-auto') continue
      if (isCoveredByExport(a, exports)) {
        // keep the review: copy it to export trades that have none yet
        if (reviewed(a))
          for (const e of coveringExports(a, exports))
            if (!reviewed(e)) {
              Object.assign(e, { rules: a.rules, notes: a.notes, tags: a.tags, rating: a.rating, riskUsd: e.riskUsd ?? a.riskUsd, confirmations: e.confirmations ?? a.confirmations })
              put.set(e.id, e)
            }
        // pasted screenshots move over even without a review, so they are never lost
        if (a.images?.length)
          for (const e of coveringExports(a, exports)) {
            const merged = [...new Set([...(e.images ?? []), ...a.images])]
            if (merged.length !== (e.images ?? []).length) {
              e.images = merged
              put.set(e.id, e)
            }
          }
        remove.push(a.id)
        continue
      }
      if (!a.fees && !a.feesEstimated) {
        const per = feePerContract(a.account, a.root, exports)
        if (per) {
          a.fees = r2(per * a.qty)
          a.feesEstimated = true
          put.set(a.id, a)
          res.feesSet++
        }
      }
    }
    res.removed = remove.length
    if (put.size) await db.trades.bulkPut([...put.values()])
    if (remove.length) await db.trades.bulkDelete(remove)
  })
  return res
}

/** Trades imported before fills were stored get them from a later import of the same trade. */
export async function backfillExecutions(trades: { id: string; executions?: Execution[] }[]) {
  const withEx = trades.filter((t) => t.executions?.length)
  if (!withEx.length) return
  const stored = await db.trades.bulkGet(withEx.map((t) => t.id))
  await Promise.all(stored.map((s, i) => (s && !s.executions?.length ? db.trades.update(s.id, { executions: withEx[i].executions }) : undefined)))
}
