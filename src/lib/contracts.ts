/** USD value of a 1.0 price move for one contract. Used when the import file has no P&L. */
export const POINT_VALUE: Record<string, number> = {
  ES: 50, MES: 5, NQ: 20, MNQ: 2, YM: 5, MYM: 0.5, RTY: 50, M2K: 5,
  CL: 1000, MCL: 100, QM: 500, NG: 10000, QG: 2500, MNG: 1000,
  GC: 100, MGC: 10, SI: 5000, SIL: 1000, HG: 25000, MHG: 2500, PL: 50,
  '6E': 125000, M6E: 12500, '6B': 62500, M6B: 6250, '6J': 12500000, '6A': 100000, M6A: 10000, '6C': 100000, '6S': 125000,
  ZB: 1000, ZN: 1000, ZF: 1000, ZT: 2000, UB: 1000,
  ZC: 50, ZS: 50, ZW: 50, ZL: 600, ZM: 100, HE: 400, LE: 400,
  BTC: 5, MBT: 0.1, ETH: 50, MET: 0.1,
}

const MONTH_CODES = 'FGHJKMNQUVXZ'

/**
 * Extract the product root from a contract name.
 * Handles Tradovate style (MESZ6, MESZ26), NinjaTrader style (MES DEC26, MES 12-26) and plain roots.
 */
export function rootOf(symbol: string): string {
  let s = symbol.trim().toUpperCase()
  // TradingView: "CME_MINI:MNQ1!" / "CME_MINI:MNQZ2026"
  s = s.replace(/^[A-Z_]+:/, '').replace(/\d!$/, '')
  const tvFull = s.match(/^([A-Z0-9]{1,4}?)([FGHJKMNQUVXZ])(20\d{2})$/)
  if (tvFull) return tvFull[1]
  const nt = s.match(/^([A-Z0-9]+)\s+([A-Z]{3}\d{2}|\d{2}-\d{2})$/)
  if (nt) return nt[1]
  const tv = s.match(/^([A-Z0-9]{1,4}?)([FGHJKMNQUVXZ])(\d{1,2})$/)
  if (tv && MONTH_CODES.includes(tv[2])) return tv[1]
  return s.split(/\s+/)[0]
}

export function pointValue(root: string): number | undefined {
  return POINT_VALUE[root.toUpperCase()]
}

interface PriceInfo {
  root: string
  side: 'long' | 'short'
  qty: number
  entryPrice: number
  exitPrice: number
}
const r2 = (n: number) => Math.round(n * 100) / 100

/** Gross P&L from prices and the contract's point value, when the product is known. */
export function grossFromPrices(t: PriceInfo): number | undefined {
  const pv = pointValue(t.root)
  if (!pv || isNaN(t.entryPrice) || isNaN(t.exitPrice)) return undefined
  return r2((t.exitPrice - t.entryPrice) * (t.side === 'long' ? 1 : -1) * t.qty * pv)
}

/**
 * NinjaTrader's "Profit" column already has commission and fees taken off. The journal keeps P&L gross
 * (fees separately), so the fees are added back. When the prices show the profit is gross after all, it is kept.
 */
export function ninjaGross(profit: number, fees: number, t: PriceInfo): number {
  if (!fees) return profit
  const gross = grossFromPrices(t)
  if (gross !== undefined && Math.abs(profit - gross) < 0.015) return profit
  return r2(profit + fees)
}
