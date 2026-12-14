export type Side = 'long' | 'short'

export interface Trade {
  /** Stable id built from the trade's content, so re-importing the same file never duplicates trades. */
  id: string
  account: string
  /** Full contract, e.g. MESZ6 */
  symbol: string
  /** Product root, e.g. MES */
  root: string
  side: Side
  qty: number
  entryPrice: number
  exitPrice: number
  /** Unix ms */
  entryTime: number
  exitTime: number
  /** Gross P&L in USD as reported by the platform (or computed from contract specs). */
  pnl: number
  fees: number
  /** Individual fills of the position (entries, add-ons, partial exits). Missing for trades imported before this was stored. */
  executions?: Execution[]
  /** Fees not reported by the platform, estimated from earlier exports of the same account and product */
  feesEstimated?: boolean
  /** 'tradingview-replay' only on backtest trades imported by older versions */
  source: 'tradovate-performance' | 'tradovate-orders' | 'ninjatrader' | 'ninjatrader-auto' | 'tradingview-replay'
  /** Legacy: backtest trades from older versions. Deleted on upgrade and skipped when restoring a backup (see db.ts). */
  backtest?: boolean
  importedAt: number
  // Journal fields filled in by the user
  /** ruleId -> true (followed) / false (broken). Missing = not reviewed yet. */
  rules: Record<string, boolean>
  notes: string
  tags: string[]
  /** 1-5, how well the trade was executed */
  rating?: number
  /** Planned risk in USD, used for R-multiples */
  riskUsd?: number
  /** Confirmations seen before entry (ids from CONFIRMATIONS), used only for statistics */
  confirmations?: string[]
  /** Screenshots pasted by hand (Ctrl+V), e.g. from the Thor terminal, as data: URLs (JPEG, scaled down) */
  images?: string[]
}

export interface Rule {
  id: string
  name: string
  description?: string
  active: boolean
  order: number
}

export interface Bar {
  time: number // unix seconds
  open: number
  high: number
  low: number
  close: number
  volume?: number
}

export interface BarSet {
  /** root symbol, e.g. MES */
  root: string
  bars: Bar[]
  importedAt: number
}

/** One fill of a trade, as shown on the chart and in the trade's details. */
export interface Execution {
  side: 'buy' | 'sell'
  qty: number
  price: number
  /** Unix ms */
  time: number
}

export interface Fill {
  account: string
  symbol: string
  side: 'buy' | 'sell'
  qty: number
  price: number
  time: number
  fee?: number
}

export type ThoughtKind = 'observation' | 'plan' | 'entry' | 'pass' | 'emotion'

/** A note from the notebook: what the user saw and thought while watching the market before (and during) a position. */
export interface Thought {
  id: string
  /** Unix ms, when the thought was had (editable) */
  time: number
  /** Instrument root, e.g. MNQ or NQ (micro and full-size count as the same market) */
  root: string
  text: string
  kind?: ThoughtKind
  /** Price level the note is about (for a setup: the entry level) */
  price?: number
  /** Setup direction, for a plan or a skipped setup */
  side?: Side
  /** Setup stop loss and target, used to check how a skipped setup would have played out */
  stop?: number
  target?: number
  /** Pasted chart screenshots as data: URLs (JPEG, scaled down) */
  images?: string[]
  /** Linked by hand to this trade (otherwise linked automatically by time and market) */
  tradeId?: string
  /** Linked by hand to no trade */
  detached?: boolean
  /** Unix ms of the last change; the newer copy wins when merging with the data file */
  updatedAt: number
  /** Deleted notes stay as a marker so the data file doesn't bring them back */
  deleted?: boolean
}

/** Plan for a trading day written before the session, and its review in the evening. */
export interface DayPlan {
  /** Local date, YYYY-MM-DD */
  day: string
  bias?: 'long' | 'short' | 'neutral'
  /** Key levels and zones, free text */
  levels?: string
  /** News and events of the day */
  news?: string
  /** Max loss for the day in USD */
  maxLoss?: number
  /** Anything else: scenarios, what to watch for */
  notes?: string
  /** Evening review */
  review?: string
  /** Did I stick to the plan */
  followed?: 'yes' | 'partly' | 'no'
  updatedAt: number
}

export type InsightCategory = 'emotion' | 'idea' | 'observation' | 'mistake' | 'hypothesis'
export type InsightRating = 'plus' | 'minus' | 'neutral'
export type InsightStatus = 'todo' | 'testing' | 'confirmed' | 'rejected'

/** Conditions that pick the trades an insight is about, to check it against the journal's data. All set ones must match. */
export interface InsightFilter {
  /** Planned risk (SL in USD, the trade's riskUsd) at most / at least */
  riskMax?: number
  riskMin?: number
  side?: Side
  /** Market, e.g. NQ (MNQ counts as NQ) */
  market?: string
  /** Entry hour, local time: from (inclusive) to (exclusive) */
  hourFrom?: number
  hourTo?: number
  /** Entry weekdays, 1 = Monday … 5 = Friday */
  weekdays?: number[]
  qtyMax?: number
  /** Time in the position, minutes */
  holdMaxMin?: number
  holdMinMin?: number
  tag?: string
  confirmation?: string
  /** Wellbeing of the trade's day */
  wellbeing?: { field: WellbeingField; op: 'gte' | 'lte'; value: number }
  /** Only trades from the insight's date on (e.g. since I started testing it) */
  sinceEntry?: boolean
}

/** Answer to a reminder: does the insight still hold? */
export interface InsightReview {
  at: number
  holds: 'yes' | 'no' | 'unsure'
}

/** A note to self from the Spostrzeżenia tab: emotions, ideas, observations, mistakes, rules to test. */
export interface Insight {
  id: string
  /** Local date, YYYY-MM-DD */
  day: string
  createdAt: number
  text: string
  category: InsightCategory
  rating: InsightRating
  /** For ideas and rules to test */
  status?: InsightStatus
  filter?: InsightFilter
  /** Unix ms when the insight comes back to ask if it still holds */
  remindAt?: number
  reviews?: InsightReview[]
  /** Set when a confirmed insight became a strategy element (and possibly a hard rule) */
  promoted?: { strategyId: string; elementId: string; ruleId?: string; at: number }
  updatedAt: number
  deleted?: boolean
}

export type WellbeingField = 'mood' | 'sleep' | 'stress'

/** How the trader felt on a day, 1-5 each (stress: 5 = very stressed). */
export interface Wellbeing {
  /** Local date, YYYY-MM-DD */
  day: string
  mood?: number
  sleep?: number
  stress?: number
  updatedAt: number
}
