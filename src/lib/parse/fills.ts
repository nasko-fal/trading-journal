import type { Execution, Fill, Side } from '../types'
import { pointValue, rootOf } from '../contracts'

export interface RoundTrip {
  account: string
  symbol: string
  root: string
  side: Side
  qty: number
  entryPrice: number
  exitPrice: number
  entryTime: number
  exitTime: number
  /** NaN when the contract's point value is unknown */
  pnl: number
  fees: number
  executions: Execution[]
}

/**
 * Group fills into round-trip trades: a trade starts when the position leaves flat
 * and ends when it returns to flat. A fill that flips the position closes the trade
 * and opens a new one with the remainder. P&L is computed FIFO.
 */
export function fillsToRoundTrips(fills: Fill[]): RoundTrip[] {
  const sorted = [...fills].sort((a, b) => a.time - b.time)
  const byKey = new Map<string, Fill[]>()
  for (const f of sorted) {
    const k = `${f.account}\u0000${f.symbol}`
    if (!byKey.has(k)) byKey.set(k, [])
    byKey.get(k)!.push(f)
  }
  const out: RoundTrip[] = []
  for (const list of byKey.values()) {
    let pos = 0
    let lots: { qty: number; price: number }[] = []
    let cur: { side: Side; openQty: number; openVal: number; closeQty: number; closeVal: number; entryTime: number; points: number; fees: number; executions: Execution[] } | null = null
    let lastTime = 0
    for (const f of list) {
      // A position "open" for many hours with no fills means we missed a fill (prop accounts are flat
      // overnight). Drop it instead of pairing it with tomorrow's fills.
      if (pos !== 0 && f.time - lastTime > STALE_MS) {
        pos = 0
        lots = []
        cur = null
      }
      lastTime = f.time
      const signed = f.side === 'buy' ? f.qty : -f.qty
      let remaining = f.qty
      // A fill that flips the position pays its fee once: split it between the closed and the new trade.
      let feeLeft = f.fee ?? 0
      // closing part
      if (pos !== 0 && Math.sign(signed) !== Math.sign(pos) && cur) {
        const closing = Math.min(remaining, Math.abs(pos))
        let left = closing
        while (left > 0 && lots.length) {
          const lot = lots[0]
          const take = Math.min(left, lot.qty)
          const diff = cur.side === 'long' ? f.price - lot.price : lot.price - f.price
          cur.points += diff * take
          lot.qty -= take
          left -= take
          if (lot.qty <= 1e-9) lots.shift()
        }
        const feeShare = ((f.fee ?? 0) * closing) / f.qty
        cur.fees += feeShare
        feeLeft -= feeShare
        cur.closeQty += closing
        cur.executions.push({ side: f.side, qty: closing, price: f.price, time: f.time })
        cur.closeVal += closing * f.price
        pos += cur.side === 'long' ? -closing : closing
        remaining -= closing
        if (Math.abs(pos) < 1e-9) {
          pos = 0
          const root = rootOf(f.symbol)
          const pv = pointValue(root)
          out.push({
            account: f.account,
            symbol: f.symbol,
            root,
            side: cur.side,
            qty: cur.openQty,
            entryPrice: cur.openVal / cur.openQty,
            exitPrice: cur.closeVal / cur.closeQty,
            entryTime: cur.entryTime,
            exitTime: f.time,
            pnl: pv === undefined ? NaN : round2(cur.points * pv),
            fees: round2(cur.fees),
            executions: cur.executions,
          })
          cur = null
          lots = []
        }
      }
      // opening part
      if (remaining > 1e-9) {
        if (!cur) {
          cur = { side: f.side === 'buy' ? 'long' : 'short', openQty: 0, openVal: 0, closeQty: 0, closeVal: 0, entryTime: f.time, points: 0, fees: 0, executions: [] }
        }
        cur.fees += feeLeft
        cur.openQty += remaining
        cur.openVal += remaining * f.price
        cur.executions.push({ side: f.side, qty: remaining, price: f.price, time: f.time })
        lots.push({ qty: remaining, price: f.price })
        pos += f.side === 'buy' ? remaining : -remaining
      }
    }
    // a still-open position at the end of the file is ignored (not a finished trade)
  }
  return out.sort((a, b) => a.entryTime - b.entryTime)
}

/** See fillsToRoundTrips: an open position with no fills for this long is considered incomplete data. */
export const STALE_MS = 18 * 3600_000

export const round2 = (n: number) => Math.round(n * 100) / 100

export interface OpenPosition {
  key: string
  account: string
  symbol: string
  root: string
  side: Side
  qty: number
  avgPrice: number
  entryTime: number
  /** Fills of the current position, oldest first (the first one opened it; later ones added to or reduced it). */
  executions?: Execution[]
}

/** Positions that are not flat at the end of the fills (entry time = first fill of the current position). */
export function openPositions(fills: Fill[], now = Date.now()): OpenPosition[] {
  const sorted = [...fills].sort((a, b) => a.time - b.time)
  const state = new Map<string, { pos: number; entryTime: number; val: number; qty: number; f: Fill; execs: Execution[] }>()
  for (const f of sorted) {
    const k = `${f.account}\u0000${f.symbol}`
    const s = state.get(k) ?? { pos: 0, entryTime: 0, val: 0, qty: 0, f, execs: [] }
    if (s.pos !== 0 && f.time - s.f.time > STALE_MS) s.pos = 0
    const signed = f.side === 'buy' ? f.qty : -f.qty
    if (s.pos === 0) {
      s.entryTime = f.time
      s.val = 0
      s.qty = 0
      s.execs = []
    }
    const next = s.pos + signed
    if (Math.sign(next) !== Math.sign(s.pos) && s.pos !== 0 && next !== 0) {
      // flipped: the remainder opens a new position
      s.entryTime = f.time
      s.val = Math.abs(next) * f.price
      s.qty = Math.abs(next)
      s.execs = [{ side: f.side, qty: Math.abs(next), price: f.price, time: f.time }]
    } else {
      if (Math.abs(next) > Math.abs(s.pos)) {
        s.val += f.qty * f.price
        s.qty += f.qty
      }
      s.execs.push({ side: f.side, qty: f.qty, price: f.price, time: f.time })
    }
    s.pos = next
    s.f = f
    state.set(k, s)
  }
  const out: OpenPosition[] = []
  for (const s of state.values()) {
    if (Math.abs(s.pos) < 1e-9 || now - s.f.time > STALE_MS) continue
    out.push({
      key: openKey(s.f.account, s.f.symbol, s.entryTime),
      account: s.f.account,
      symbol: s.f.symbol,
      root: rootOf(s.f.symbol),
      side: s.pos > 0 ? 'long' : 'short',
      qty: Math.abs(s.pos),
      avgPrice: s.qty ? s.val / s.qty : s.f.price,
      entryTime: s.entryTime,
      executions: s.execs,
    })
  }
  return out
}

/** Key that links an open position to the round trip it becomes once closed. */
export const openKey = (account: string, symbol: string, entryTime: number) => `${account}|${symbol}|${Math.round(entryTime / 1000)}`
