import Dexie, { type EntityTable } from 'dexie'
import type { BarSet, DayPlan, Insight, Rule, Thought, Trade, Wellbeing } from './types'

export interface Setting {
  key: string
  value: unknown
}

/** Everything lives in the browser's IndexedDB; nothing is sent to a server. */
export const db = new Dexie('trading-journal') as Dexie & {
  trades: EntityTable<Trade, 'id'>
  rules: EntityTable<Rule, 'id'>
  bars: EntityTable<BarSet, 'root'>
  settings: EntityTable<Setting, 'key'>
  thoughts: EntityTable<Thought, 'id'>
  dayPlans: EntityTable<DayPlan, 'day'>
  insights: EntityTable<Insight, 'id'>
  wellbeing: EntityTable<Wellbeing, 'day'>
}

db.version(1).stores({
  trades: 'id, account, root, entryTime, exitTime',
  rules: 'id, order',
  bars: 'root',
  settings: 'key',
})

/** The first rule set, kept (switched off) for users who already rated trades with it. */
export const LEGACY_RULES: Rule[] = [
  { id: 'vwap', name: 'Spojrzałem na VWAP', description: 'Pozycja ceny względem VWAP zgodna z kierunkiem trade', active: false, order: 10 },
  { id: 'structure', name: 'Struktura HH/HL lub LH/LL', description: 'Wyższe szczyty i dołki dla longa, niższe dla shorta', active: false, order: 11 },
  { id: 'rr', name: 'Dobry risk/reward', description: 'Potencjalny zysk co najmniej 2× ryzyko', active: false, order: 12 },
]

/** Hard rules ticked by hand at entry. Indicators are confirmations (chips), not rules. */
export const DEFAULT_RULES: Rule[] = [
  { id: 'zone', name: 'Poziom / strefa wyznaczona przed wejściem', description: 'Wyznaczona wcześniej, nie w trakcie wejścia', active: true, order: 0 },
  { id: 'context', name: 'Kontekst rynku zgodny z kierunkiem', description: 'Struktura i faza rynku (impuls / korekta) wspierają trade', active: true, order: 1 },
  { id: 'risk-plan', name: 'SL przed wejściem, pozycja policzona na max ryzyko', description: 'Liczba kontraktów tak, by strata na SL ≤ limitu', active: true, order: 2 },
  { id: 'own-decision', name: 'Własna decyzja, nie sugestia innych', active: true, order: 3 },
]

db.version(2)
  .stores({})
  .upgrade(async (tx) => {
    const rules = tx.table<Rule, string>('rules')
    const existing = await rules.toArray()
    const ids = new Set(existing.map((r) => r.id))
    // new hard rules go on top, the user's own rules after them, and the first default rules
    // are switched off at the end (their marks stay in trades)
    for (const r of existing) {
      const legacy = LEGACY_RULES.some((l) => l.id === r.id)
      await rules.update(r.id, legacy ? { active: false, order: r.order + 100 } : { order: r.order + DEFAULT_RULES.length })
    }
    await rules.bulkAdd(DEFAULT_RULES.filter((r) => !ids.has(r.id)))
  })

// notebook: market notes and thoughts before a position
db.version(3).stores({ thoughts: 'id, time, root' })
// plan for the day before the session, with an evening review
db.version(4).stores({ dayPlans: 'day' })
// backtests were dropped from the journal: delete backtest trades saved by older versions
db.version(5).upgrade((tx) => tx.table('trades').filter((t: Trade) => !!t.backtest).delete())
// Spostrzeżenia: notes to self (emotions, ideas, rules to test) and daily wellbeing
db.version(6).stores({ insights: 'id, day', wellbeing: 'day' })

/** Trades from a backup, without backtest trades that older versions exported. */
const liveOnly = (trades: Trade[] | undefined) => (trades ?? []).filter((t) => !t.backtest)

db.on('populate', async () => {
  await db.rules.bulkAdd(DEFAULT_RULES)
})

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key)
  return (s?.value as T) ?? fallback
}

export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value })
}

/** Settings tied to this browser (folder access, save status): never exported, kept on import. */
export const LOCAL_ONLY_SETTINGS = ['folderHandle', 'dataFileEnabled', 'dataFileStatus']

export async function exportBackup(): Promise<string> {
  const [trades, rules, bars, all, thoughts, dayPlans, insights, wellbeing] = await Promise.all([
    db.trades.toArray(), db.rules.toArray(), db.bars.toArray(), db.settings.toArray(), db.thoughts.toArray(), db.dayPlans.toArray(),
    db.insights.toArray(), db.wellbeing.toArray(),
  ])
  const settings = all.filter((s) => !LOCAL_ONLY_SETTINGS.includes(s.key))
  return JSON.stringify({ app: 'trading-journal', version: 1, exportedAt: new Date().toISOString(), trades, rules, bars, settings, thoughts, dayPlans, insights, wellbeing })
}

export async function importBackup(json: string) {
  const data = JSON.parse(json)
  if (data.app !== 'trading-journal') throw new Error('To nie jest plik kopii zapasowej dziennika.')
  await db.transaction('rw', [db.trades, db.rules, db.bars, db.settings, db.thoughts, db.dayPlans, db.insights, db.wellbeing], async () => {
    const keep = (await db.settings.bulkGet(LOCAL_ONLY_SETTINGS)).filter((s) => s !== undefined)
    await Promise.all([db.trades.clear(), db.rules.clear(), db.bars.clear(), db.settings.clear(), db.thoughts.clear(), db.dayPlans.clear(), db.insights.clear(), db.wellbeing.clear()])
    await db.thoughts.bulkPut(data.thoughts ?? [])
    await db.insights.bulkPut(data.insights ?? [])
    await db.wellbeing.bulkPut(data.wellbeing ?? [])
    await db.dayPlans.bulkPut(data.dayPlans ?? [])
    await db.trades.bulkPut(liveOnly(data.trades))
    await db.rules.bulkPut(data.rules ?? [])
    await db.bars.bulkPut(data.bars ?? [])
    await db.settings.bulkPut(((data.settings ?? []) as Setting[]).filter((s) => !LOCAL_ONLY_SETTINGS.includes(s.key)))
    await db.settings.bulkPut(keep)
  })
}

export interface MergeResult {
  /** Trades that were only in the file */
  added: number
  /** Trades whose review (rules, notes, tags, rating…) came from the file */
  reviews: number
  /** Notebook entries and day plans that were new or newer in the file */
  thoughts: number
  /** Insights and wellbeing days that were new or newer in the file */
  insights: number
}

const REVIEW_FIELDS = ['notes', 'rating', 'riskUsd', 'confirmations', 'executions', 'images'] as const
const empty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)

/**
 * Adds a backup to the journal without losing anything: trades, rules, candles and settings missing here are
 * added; for trades on both sides, rule marks are combined (this browser wins where both marked the same rule),
 * and notes, tags, rating etc. are taken from the file only where this browser has none.
 */
export async function mergeBackup(json: string): Promise<MergeResult> {
  const data = JSON.parse(json)
  if (data.app !== 'trading-journal') throw new Error('To nie jest plik kopii zapasowej dziennika.')
  const res: MergeResult = { added: 0, reviews: 0, thoughts: 0, insights: 0 }
  await db.transaction('rw', [db.trades, db.rules, db.bars, db.settings, db.thoughts, db.dayPlans, db.insights, db.wellbeing], async () => {
    const fileTrades = liveOnly(data.trades)
    const local = await db.trades.bulkGet(fileTrades.map((t) => t.id))
    const put: Trade[] = []
    fileTrades.forEach((f, i) => {
      const l = local[i]
      if (!l) {
        put.push(f)
        res.added++
        return
      }
      let changed = false
      let review = false
      const rules = { ...(f.rules ?? {}), ...(l.rules ?? {}) }
      if (Object.keys(rules).length !== Object.keys(l.rules ?? {}).length) {
        l.rules = rules
        changed = review = true
      }
      if (empty(l.tags) && !empty(f.tags)) {
        l.tags = f.tags
        changed = review = true
      }
      for (const k of REVIEW_FIELDS)
        if (empty(l[k]) && !empty(f[k])) {
          ;(l as unknown as Record<string, unknown>)[k] = f[k]
          changed = true
          if (k !== 'executions') review = true
        }
      if (changed) put.push(l)
      if (review) res.reviews++
    })
    if (put.length) await db.trades.bulkPut(put)

    // notebook entries: the newer copy wins (edits and deletions on either side survive)
    const fileThoughts = (data.thoughts ?? []) as Thought[]
    const haveThoughts = await db.thoughts.bulkGet(fileThoughts.map((t) => t.id))
    const newer = fileThoughts.filter((f, i) => !haveThoughts[i] || (f.updatedAt ?? 0) > (haveThoughts[i]!.updatedAt ?? 0))
    if (newer.length) await db.thoughts.bulkPut(newer)
    res.thoughts = newer.filter((t) => !t.deleted).length
    const filePlans = (data.dayPlans ?? []) as DayPlan[]
    const havePlans = await db.dayPlans.bulkGet(filePlans.map((p) => p.day))
    const newerPlans = filePlans.filter((f, i) => !havePlans[i] || (f.updatedAt ?? 0) > (havePlans[i]!.updatedAt ?? 0))
    if (newerPlans.length) await db.dayPlans.bulkPut(newerPlans)
    res.thoughts += newerPlans.length

    // insights and wellbeing: the newer copy wins, like notebook entries
    const fileInsights = (data.insights ?? []) as Insight[]
    const haveInsights = await db.insights.bulkGet(fileInsights.map((i) => i.id))
    const newerInsights = fileInsights.filter((f, i) => !haveInsights[i] || (f.updatedAt ?? 0) > (haveInsights[i]!.updatedAt ?? 0))
    if (newerInsights.length) await db.insights.bulkPut(newerInsights)
    const fileWell = (data.wellbeing ?? []) as Wellbeing[]
    const haveWell = await db.wellbeing.bulkGet(fileWell.map((w) => w.day))
    const newerWell = fileWell.filter((f, i) => !haveWell[i] || (f.updatedAt ?? 0) > (haveWell[i]!.updatedAt ?? 0))
    if (newerWell.length) await db.wellbeing.bulkPut(newerWell)
    res.insights = newerInsights.filter((i) => !i.deleted).length + newerWell.length

    const rules = (data.rules ?? []) as Rule[]
    const haveRules = await db.rules.bulkGet(rules.map((r) => r.id))
    await db.rules.bulkPut(rules.filter((_, i) => !haveRules[i]))

    for (const set of (data.bars ?? []) as BarSet[]) {
      const ex = await db.bars.get(set.root)
      const merged = new Map((set.bars ?? []).map((b) => [b.time, b]))
      for (const b of ex?.bars ?? []) merged.set(b.time, b)
      await db.bars.put({ root: set.root, bars: [...merged.values()].sort((a, b) => a.time - b.time), importedAt: ex?.importedAt ?? set.importedAt })
    }

    const settings = ((data.settings ?? []) as Setting[]).filter((s) => !LOCAL_ONLY_SETTINGS.includes(s.key))
    const haveSettings = await db.settings.bulkGet(settings.map((s) => s.key))
    const newSettings = settings.filter((_, i) => !haveSettings[i])
    // reviews ticked on an open position: keep the ones only the file has
    const pf = settings.find((s) => s.key === 'pendingReviews')
    const pl = haveSettings.find((s) => s?.key === 'pendingReviews')
    if (pf && pl) newSettings.push({ key: 'pendingReviews', value: { ...(pf.value as object), ...(pl.value as object) } })
    await db.settings.bulkPut(newSettings)
  })
  return res
}

/** Merge candles into the stored set for a product (by bar time), keeping it sorted. */
export async function mergeBars(root: string, bars: import('./types').Bar[]) {
  const key = root.trim().toUpperCase()
  const existing = await db.bars.get(key)
  const merged = new Map((existing?.bars ?? []).map((b) => [b.time, b]))
  for (const b of bars) merged.set(b.time, b)
  const all = [...merged.values()].sort((a, b) => a.time - b.time)
  await db.bars.put({ root: key, bars: all, importedAt: Date.now() })
  return all.length
}
