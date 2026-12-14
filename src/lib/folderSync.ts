import Papa from 'papaparse'
import { db, getSetting, mergeBars, setSetting } from './db'
import { parseCsv, tradeId, type ImportedTrade } from './parse'
import { parseNinjaFills } from './parse/ninjaFills'
import { openKey, openPositions, type OpenPosition } from './parse/fills'
import { parseBars } from './parse/bars'
import type { Trade } from './types'
import { backfillExecutions, isCoveredByExport, reconcileTrades } from './reconcile'
import { ACCOUNTS_FILE, mergeReported, parseAccountsCsv, type ReportedBalances } from './accounts'
import { SHOTS_FILE, parseShotsCsv } from './chartShots'
import { CHECKS_FILE, RULES_FILE, parseChecksCsv, reviewFromCheck, rulesFileText, type PreEntryCheck } from './preEntry'
import { withDefaults, type StrategySettings } from './strategy'

/**
 * Automatic import from a local folder (File System Access API, Chrome/Edge).
 * The NinjaTrader AddOn writes fills-*.csv and bars-ROOT-*.csv there; any other CSV
 * (Tradovate / NinjaTrader exports) dropped into the folder is imported too.
 */

type Perm = 'granted' | 'denied' | 'prompt'
type Mode = 'read' | 'readwrite'
export interface DirHandle extends FileSystemDirectoryHandle {
  queryPermission(o: { mode: Mode }): Promise<Perm>
  requestPermission(o: { mode: Mode }): Promise<Perm>
}

/** The folder also holds the data file (unless switched off), so it needs write access. */
const folderMode = async (): Promise<Mode> => ((await getSetting<boolean | undefined>('dataFileEnabled', undefined)) === false ? 'read' : 'readwrite')

export const folderSyncSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window

export async function getFolder(): Promise<DirHandle | undefined> {
  return getSetting<DirHandle | undefined>('folderHandle', undefined)
}

export async function pickFolder(): Promise<DirHandle> {
  const h = (await (window as unknown as { showDirectoryPicker(o?: object): Promise<DirHandle> }).showDirectoryPicker({ id: 'trading-journal', mode: 'readwrite' }))
  await setSetting('folderHandle', h)
  await setSetting('folderSeen', {})
  return h
}

export async function forgetFolder() {
  await db.settings.bulkDelete(['folderHandle', 'folderSeen', 'dataFileEnabled', 'dataFileStatus'])
}

export const folderPermission = async (h: DirHandle) => h.queryPermission({ mode: await folderMode() })
export const requestFolderPermission = async (h: DirHandle) => h.requestPermission({ mode: await folderMode() })

export interface PendingReview {
  rules: Record<string, boolean>
  notes?: string
  /** Screenshots pasted while the position was open */
  images?: string[]
}

export interface SyncResult {
  newOpen: OpenPosition[]
  /** Open positions that got bigger since the last sync (added to) */
  scaledIn: OpenPosition[]
  newTradeIds: string[]
  newTrades: number
  barFiles: number
  otherFiles: number
  errors: string[]
}

export async function syncFolder(h: DirHandle): Promise<SyncResult> {
  const seen = await getSetting<Record<string, number>>('folderSeen', {})
  const account = localStorage.getItem('lastAccount') || 'Konto'
  const res: SyncResult = { newOpen: [], scaledIn: [], newTradeIds: [], newTrades: 0, barFiles: 0, otherFiles: 0, errors: [] }
  const fillRows: Record<string, string>[] = []
  const imported: ImportedTrade[] = []
  let checksChanged = false

  for await (const entry of h.values()) {
    if (entry.kind !== 'file' || !/\.(csv|txt)$/i.test(entry.name)) continue
    const file = await (entry as FileSystemFileHandle).getFile()
    const name = entry.name
    try {
      if (/^fills-/i.test(name)) {
        // fills files are small and a position may span two days, so they are always read together
        fillRows.push(...Papa.parse<Record<string, string>>(await file.text(), { header: true, skipEmptyLines: true }).data)
        continue
      }
      if (ACCOUNTS_FILE.test(name)) {
        // account balances from the AddOn, rewritten in place
        if (seen[name] !== file.lastModified) {
          const prev = await getSetting<ReportedBalances>('accountReported', {})
          await setSetting('accountReported', mergeReported(prev, parseAccountsCsv(await file.text())))
          seen[name] = file.lastModified
        }
        continue
      }
      if (SHOTS_FILE.test(name)) {
        // list of chart screenshots taken by the AddOn at entry fills; the images stay in the folder
        if (seen[name] !== file.lastModified) {
          await setSetting('chartShots', parseShotsCsv(await file.text()))
          seen[name] = file.lastModified
        }
        continue
      }
      if (CHECKS_FILE.test(name)) {
        // rules ticked in NinjaTrader before entry (AddOn window "Zasady przed wejściem")
        if (seen[name] !== file.lastModified) {
          await setSetting('preEntryChecks', parseChecksCsv(await file.text()))
          seen[name] = file.lastModified
          checksChanged = true
        }
        continue
      }
      if (seen[name] === file.lastModified) continue
      const m = name.match(/^bars-([A-Z0-9]+)-/i)
      if (m) {
        await mergeBars(m[1], parseBars(await file.text()))
        res.barFiles++
      } else {
        imported.push(...parseCsv(await file.text(), { account, dateOrder: 'auto' }).trades)
        res.otherFiles++
      }
      seen[name] = file.lastModified
    } catch (e) {
      res.errors.push(`${name}: ${(e as Error).message}`)
      seen[name] = file.lastModified // don't retry a broken file on every sync
    }
  }
  const prevOpen = await getSetting<OpenPosition[]>('openPositions', [])
  let open: OpenPosition[] = []
  if (fillRows.length) {
    const parsed = parseNinjaFills(fillRows, { account, dateOrder: 'auto' })
    imported.push(...parsed.trades)
    open = openPositions(parsed.fills)
  }
  const prevKeys = new Set(prevOpen.map((p) => p.key))
  res.newOpen = open.filter((p) => !prevKeys.has(p.key))
  const prevQty = new Map(prevOpen.map((p) => [p.key, p.qty]))
  res.scaledIn = open.filter((p) => prevQty.has(p.key) && p.qty > prevQty.get(p.key)!)
  await setSetting('openPositions', open)
  const pending = await getSetting<Record<string, PendingReview>>('pendingReviews', {})

  if (imported.length) {
    const withIds = imported.map((t) => ({ ...t, id: tradeId(t) }))
    const existing = await db.trades.bulkGet(withIds.map((t) => t.id))
    const now = Date.now()
    // AddOn trades already covered by a NinjaTrader export (stored or in this sync) are not added again
    const exports = [...(await db.trades.where('account').anyOf([...new Set(withIds.map((t) => t.account))]).toArray()), ...withIds].filter(
      (t) => t.source === 'ninjatrader',
    )
    const toAdd: Trade[] = withIds
      .filter((t, i) => !existing[i] && !isCoveredByExport(t, exports))
      .map((t) => {
        // rules ticked while the position was still open
        const pk = openKey(t.account, t.symbol, t.entryTime)
        const p = pending[pk]
        if (p) delete pending[pk]
        return { ...t, fees: t.fees ?? 0, importedAt: now, rules: p?.rules ?? {}, notes: p?.notes ?? '', tags: [], ...(p?.images?.length ? { images: p.images } : {}) }
      })
    // same trade can appear in two sources (e.g. AddOn + manual export) within one sync
    const unique = [...new Map(toAdd.map((t) => [t.id, t])).values()]
    await db.trades.bulkPut(unique)
    await backfillExecutions(withIds)
    res.newTrades = unique.length
    res.newTradeIds = unique.map((t) => t.id)
    await setSetting('pendingReviews', pending)
    await reconcileTrades()
    // a trade replaced by an export in reconcile is not new
    const kept = await db.trades.bulkGet(res.newTradeIds)
    res.newTradeIds = res.newTradeIds.filter((_, i) => kept[i])
    res.newTrades = res.newTradeIds.length
  }
  if (checksChanged || res.newTradeIds.length) await applyPreEntryChecks()
  await setSetting('folderSeen', seen)
  await setSetting('folderLastSync', { at: Date.now(), ...res })
  return res
}

export async function savePendingReview(key: string, review: PendingReview) {
  const pending = await getSetting<Record<string, PendingReview>>('pendingReviews', {})
  pending[key] = review
  await setSetting('pendingReviews', pending)
}

/** Fills rules and confirmations of trades not reviewed yet from the checklist ticked in NinjaTrader. */
export async function applyPreEntryChecks(): Promise<number> {
  const checks = await getSetting<PreEntryCheck[]>('preEntryChecks', [])
  if (!checks.length) return 0
  const from = Math.min(...checks.map((c) => c.time)) - 5000
  const trades = await db.trades.where('entryTime').aboveOrEqual(from).toArray()
  let n = 0
  for (const t of trades) {
    const patch = reviewFromCheck(t, checks)
    if (!patch) continue
    await db.trades.update(t.id, patch)
    n++
  }
  return n
}

let rulesWritten = ''
/** Keeps journal\zasady.tsv (read by the AddOn) in step with the rules in Settings. Needs write access to the folder. */
export async function writeRulesFile(h: DirHandle): Promise<void> {
  const [rules, strategy] = await Promise.all([db.rules.toArray(), getSetting<Partial<StrategySettings> | null>('strategy', null)])
  const text = rulesFileText(rules, withDefaults(strategy))
  if (text === rulesWritten) return
  if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted') return
  const fh = await h.getFileHandle(RULES_FILE, { create: true })
  const w = await fh.createWritable()
  await w.write(text)
  await w.close()
  rulesWritten = text
}
