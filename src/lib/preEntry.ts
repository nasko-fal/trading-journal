import Papa from 'papaparse'
import type { Rule, Trade } from './types'
import type { StrategySettings } from './strategy'
import { rootOf } from './contracts'
import { col, parseDate } from './parse/util'

/**
 * Pre-entry checklist in NinjaTrader.
 * The journal writes the trader's rules to journal\zasady.tsv; the AddOn shows them in its
 * "Zasady przed wejściem" window and, at each entry fill, writes what was ticked to journal\checklista.csv.
 * The journal fills the trade's rules and confirmations from that list, so nothing is ticked twice.
 */

export const RULES_FILE = 'zasady.tsv'
export const CHECKS_FILE = /^checklista\.csv$/i

/** Tabs and line breaks would break the line-based file the AddOn reads. */
const clean = (s: string | undefined) => (s ?? '').replace(/[\t\r\n]+/g, ' ').trim()

/** zasady.tsv: one item per line, tab separated, only active items. */
export function rulesFileText(rules: Rule[], s: StrategySettings): string {
  const lines = ['# Zasady z dziennika dla dodatku TradeJournalExporter. Plik zapisuje dziennik, nie edytuj ręcznie.']
  for (const r of [...rules].sort((a, b) => a.order - b.order).filter((r) => r.active))
    lines.push(['rule', r.id, clean(r.name), clean(r.description)].join('\t'))
  for (const c of s.confirmations.filter((c) => c.active)) lines.push(['conf', c.id, clean(c.name), clean(c.hint)].join('\t'))
  for (const w of s.openWindows.filter((w) => w.active && w.minutes > 0))
    lines.push(['window', w.id, clean(w.name), w.tz, w.time, String(w.minutes)].join('\t'))
  if (s.maxLossUsd > 0) lines.push(['maxloss', String(s.maxLossUsd), String(s.maxLossBufferUsd || 0)].join('\t'))
  return lines.join('\n') + '\n'
}

export interface PreEntryCheck {
  account: string
  /** NinjaTrader instrument, e.g. "MNQ 12-26" */
  instrument: string
  /** Unix ms of the entry fill */
  time: number
  /** ruleId -> ticked before entry */
  rules: Record<string, boolean>
  confirmations: string[]
}

const ids = (v: string | undefined) =>
  (v ?? '')
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean)

/** checklista.csv: journal_check,account,instrument,time,checked,unchecked,confirmations,window */
export function parseChecksCsv(text: string): PreEntryCheck[] {
  const rows = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: true }).data
  const out: PreEntryCheck[] = []
  for (const r of rows) {
    const instrument = (col(r, 'instrument') ?? '').trim()
    const time = parseDate(col(r, 'time'), 'mdy')
    if (!instrument || isNaN(time)) continue
    const rules: Record<string, boolean> = {}
    for (const id of ids(col(r, 'unchecked'))) rules[id] = false
    for (const id of ids(col(r, 'checked'))) rules[id] = true
    out.push({ account: (col(r, 'account') ?? '').trim(), instrument, time, rules, confirmations: ids(col(r, 'confirmations')) })
  }
  return out
}

/** The checklist saved at this trade's entry fill (same account and market, exports round to the second). */
export function checkForTrade(trade: Pick<Trade, 'account' | 'root' | 'entryTime'>, checks: PreEntryCheck[]): PreEntryCheck | undefined {
  const acc = trade.account.trim().toLowerCase()
  return checks.find(
    (c) =>
      rootOf(c.instrument) === trade.root.toUpperCase() &&
      (!c.account || !acc || c.account.toLowerCase() === acc) &&
      Math.abs(c.time - trade.entryTime) <= 2000,
  )
}

/** Changes to apply to a trade not reviewed yet; undefined when the trade already has a review or no checklist. */
export function reviewFromCheck(trade: Trade, checks: PreEntryCheck[]): Pick<Trade, 'rules' | 'confirmations'> | undefined {
  if (Object.keys(trade.rules ?? {}).length || trade.confirmations?.length) return undefined
  const c = checkForTrade(trade, checks)
  if (!c || (!Object.keys(c.rules).length && !c.confirmations.length)) return undefined
  return { rules: c.rules, confirmations: c.confirmations }
}
