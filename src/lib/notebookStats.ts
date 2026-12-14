import type { Bar, DayPlan, Thought, Trade } from './types'
import { computeStats, dayKey, net, type Stats, type StatsBasis } from './stats'
import { hashtags, thoughtsForTrade } from './thoughts'
import { evaluateSetup, isSetup, type SetupOutcome } from './setups'

export interface Group {
  label: string
  hint?: string
  stats: Stats
}

const group = (label: string, trades: Trade[], basis: StatsBasis, hint?: string): Group => ({ label, hint, stats: computeStats(trades, basis) })

/** Trades split by what the notebook says about the time before entry. */
export function tradeGroups(trades: Trade[], thoughts: Thought[], basis: StatsBasis) {
  const before = new Map<string, Thought[]>()
  for (const t of trades) before.set(t.id, thoughtsForTrade(t, trades, thoughts).filter((th) => th.time <= t.entryTime))
  const has = (t: Trade, kind: Thought['kind']) => before.get(t.id)!.some((th) => th.kind === kind)
  const noted = trades.filter((t) => before.get(t.id)!.length > 0)

  const process: Group[] = [
    group('Z planem przed wejściem', trades.filter((t) => has(t, 'plan')), basis, 'wpis „Plan / setup” przed wejściem'),
    group('Bez planu', trades.filter((t) => !has(t, 'plan')), basis),
    group('Z jakimkolwiek wpisem przed wejściem', noted, basis),
    group('Bez wpisów', trades.filter((t) => !before.get(t.id)!.length), basis, 'wejście bez śladu w notatniku'),
  ]
  const emotion: Group[] = [
    group('Emocje zapisane przed wejściem', trades.filter((t) => has(t, 'emotion')), basis, 'wpis „Emocje” przed wejściem'),
    group('Bez wpisu o emocjach', noted.filter((t) => !has(t, 'emotion')), basis, 'tylko trade\'y z innymi wpisami'),
  ]
  // tags from the notes before the entry, e.g. #FOMO, #otwarcie
  const byTag = new Map<string, Trade[]>()
  for (const t of trades) {
    const tags = new Set(before.get(t.id)!.flatMap((th) => hashtags(th.text)))
    for (const tag of tags) byTag.set(tag, [...(byTag.get(tag) ?? []), t])
  }
  const tags = [...byTag.entries()].map(([tag, ts]) => group(`#${tag}`, ts, basis)).sort((a, b) => b.stats.count - a.stats.count)
  return { process, emotion, tags }
}

export interface SkippedSummary {
  /** Entries marked "Rezygnuję" */
  passes: number
  /** Of those, with direction and level so they can be checked */
  setups: number
  wins: number
  losses: number
  open: number
  nofill: number
  nodata: number
  /** Sum of R of setups that hit SL or TP */
  sumR: number
  outcomes: { th: Thought; outcome: SetupOutcome }[]
}

/** How the setups you let go would have played out. `barsFor` gives 1m candles for a note's market. */
export function skippedSetups(thoughts: Thought[], barsFor: (root: string) => Bar[]): SkippedSummary {
  const passes = thoughts.filter((th) => th.kind === 'pass')
  const res: SkippedSummary = { passes: passes.length, setups: 0, wins: 0, losses: 0, open: 0, nofill: 0, nodata: 0, sumR: 0, outcomes: [] }
  for (const th of passes.filter(isSetup)) {
    const o = evaluateSetup(th, barsFor(th.root))
    res.setups++
    if (o.status === 'win') res.wins++
    else if (o.status === 'loss') res.losses++
    else if (o.status === 'open') res.open++
    else if (o.status === 'nofill') res.nofill++
    else res.nodata++
    if ((o.status === 'win' || o.status === 'loss') && o.r !== undefined) res.sumR += o.r
    res.outcomes.push({ th, outcome: o })
  }
  return res
}

export interface DayRow {
  day: string
  plan?: DayPlan
  pnl: number
  trades: number
  /** Day's loss went past the planned max loss */
  overMax: boolean
}

/** Trading days with their plan (if any) and result. */
export function planDays(trades: Trade[], plans: DayPlan[]): DayRow[] {
  const m = new Map<string, DayRow>()
  for (const p of plans) m.set(p.day, { day: p.day, plan: p, pnl: 0, trades: 0, overMax: false })
  for (const t of trades) {
    const k = dayKey(t.entryTime)
    const r = m.get(k) ?? { day: k, pnl: 0, trades: 0, overMax: false }
    r.pnl += net(t)
    r.trades++
    m.set(k, r)
  }
  for (const r of m.values()) r.overMax = !!r.plan?.maxLoss && r.pnl < -r.plan.maxLoss
  return [...m.values()].sort((a, b) => (a.day < b.day ? 1 : -1))
}

export function planGroups(rows: DayRow[]) {
  const traded = rows.filter((r) => r.trades > 0)
  const agg = (label: string, rs: DayRow[], hint?: string) => ({
    label, hint, days: rs.length, pnl: rs.reduce((s, r) => s + r.pnl, 0),
    avg: rs.length ? rs.reduce((s, r) => s + r.pnl, 0) / rs.length : 0,
    green: rs.filter((r) => r.pnl > 0).length,
  })
  return [
    agg('Dni z planem', traded.filter((r) => r.plan)),
    agg('Dni bez planu', traded.filter((r) => !r.plan)),
    agg('Plan zrealizowany', traded.filter((r) => r.plan?.followed === 'yes'), 'ocena wieczorem'),
    agg('Częściowo', traded.filter((r) => r.plan?.followed === 'partly')),
    agg('Plan nie wyszedł', traded.filter((r) => r.plan?.followed === 'no')),
    agg('Przekroczona maks. strata dnia', traded.filter((r) => r.overMax)),
  ]
}
