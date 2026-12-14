import { db, exportBackup, getSetting, mergeBackup, setSetting, type MergeResult } from './db'
import { reconcileTrades } from './reconcile'
import { getFolder, type DirHandle } from './folderSync'

/**
 * Keeps a copy of the whole journal as a JSON file in the user's own folder (File System Access API).
 * IndexedDB stays the working copy; the file survives clearing browser data and can be restored from.
 * Nothing leaves the computer: the browser writes the file locally.
 */

export const DATA_FILE = 'dziennik-dane.json'
export const SNAPSHOT_DIR = 'kopie'
const KEEP_SNAPSHOTS = 14
const SNAPSHOT_RE = /^dziennik-\d{4}-\d{2}-\d{2}\.json$/
const DEBOUNCE_MS = 2000

export interface DataFileStatus {
  at: number
  ok: boolean
  error?: string
}

/** Settings that change on every folder sync and don't need a new save on their own. */
const QUIET_SETTINGS = new Set(['folderHandle', 'folderLastSync', 'folderSeen', 'openPositions', 'dataFileEnabled', 'dataFileStatus'])

async function writeText(dir: FileSystemDirectoryHandle, name: string, text: string) {
  const fh = await dir.getFileHandle(name, { create: true })
  // createWritable writes to a temp file and swaps it in on close, so a crash can't leave half a file
  const w = await fh.createWritable()
  await w.write(text)
  await w.close()
}

export async function readDataFile(h: FileSystemDirectoryHandle): Promise<string | null> {
  try {
    const fh = await h.getFileHandle(DATA_FILE)
    return await (await fh.getFile()).text()
  } catch (e) {
    if ((e as Error).name === 'NotFoundError') return null
    throw e
  }
}

const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Writes the main file and today's snapshot, keeping the newest 14 snapshots. */
export async function writeDataFile(h: FileSystemDirectoryHandle, json: string, now = new Date()) {
  await writeText(h, DATA_FILE, json)
  const dir = await h.getDirectoryHandle(SNAPSHOT_DIR, { create: true })
  await writeText(dir, `dziennik-${localDay(now)}.json`, json)
  const names: string[] = []
  for await (const e of dir.values()) if (e.kind === 'file' && SNAPSHOT_RE.test(e.name)) names.push(e.name)
  names.sort()
  for (const n of names.slice(0, Math.max(0, names.length - KEEP_SNAPSHOTS))) await dir.removeEntry(n)
}

let saving: Promise<boolean> | null = null
let again = false

/** Saves now if the data file is on and write access is granted. Returns whether it wrote. */
export async function saveToFolder(): Promise<boolean> {
  if (saving) {
    again = true
    return saving
  }
  saving = (async () => {
    try {
      if (!(await getSetting('dataFileEnabled', false))) return false
      const h = await getFolder()
      if (!h || (await h.queryPermission({ mode: 'readwrite' })) !== 'granted') return false
      await writeDataFile(h, await exportBackup())
      await setSetting('dataFileStatus', { at: Date.now(), ok: true } satisfies DataFileStatus)
      return true
    } catch (e) {
      await setSetting('dataFileStatus', { at: Date.now(), ok: false, error: (e as Error).message } satisfies DataFileStatus)
      return false
    }
  })()
  try {
    return await saving
  } finally {
    saving = null
    if (again) {
      again = false
      void saveToFolder()
    }
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
export function scheduleSave() {
  clearTimeout(timer)
  timer = setTimeout(() => void saveToFolder(), DEBOUNCE_MS)
}
function flush() {
  if (timer === undefined) return
  clearTimeout(timer)
  timer = undefined
  void saveToFolder()
}

let installed = false
/** Saves to the folder a moment after any change to trades, rules, candles or settings. */
export function installAutoSave() {
  if (installed) return
  installed = true
  for (const t of [db.trades, db.rules, db.bars, db.thoughts, db.dayPlans, db.insights, db.wellbeing] as const) {
    t.hook('creating', () => void scheduleSave())
    t.hook('updating', () => void scheduleSave())
    t.hook('deleting', () => void scheduleSave())
  }
  const onSetting = (key: unknown) => {
    if (!QUIET_SETTINGS.has(String(key))) scheduleSave()
  }
  db.settings.hook('creating', (_pk, obj) => void onSetting(obj.key))
  db.settings.hook('updating', (_mods, pk) => void onSetting(pk))
  db.settings.hook('deleting', (pk) => void onSetting(pk))
  if (typeof document !== 'undefined')
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush())
}

export type EnableResult = { kind: 'saved' } | ({ kind: 'merged' } & MergeResult)

/** Reads the folder's data file into this browser (nothing here is overwritten), then fixes duplicates. */
async function mergeFromFile(h: FileSystemDirectoryHandle): Promise<MergeResult | null> {
  const text = await readDataFile(h)
  if (!text) return null
  const data = JSON.parse(text)
  if (data.app !== 'trading-journal') throw new Error(`Plik ${DATA_FILE} w tym folderze nie jest plikiem dziennika.`)
  const r = await mergeBackup(text)
  // the file may still hold AddOn trades that an export has since replaced here
  if (r.added) await reconcileTrades()
  return r
}

/**
 * Turns the data file on for the connected folder. A file already in the folder (another browser,
 * cleared browser data) is merged in first: nothing in this browser is overwritten.
 */
export async function enableDataFile(h: DirHandle): Promise<EnableResult> {
  if ((await h.requestPermission({ mode: 'readwrite' })) !== 'granted')
    throw new Error('Bez zgody na zapis dziennik nie może trzymać kopii w tym folderze.')
  const merged = await mergeFromFile(h)
  await setSetting('dataFileEnabled', true)
  await saveToFolder()
  return merged && (merged.added || merged.reviews || merged.thoughts || merged.insights) ? { kind: 'merged', ...merged } : { kind: 'saved' }
}

/**
 * The folder's data file is the journal's database: on start, with write access to the folder, it is merged into
 * this browser and saved back. The file is used unless the user switched it off (a connected folder turns it on).
 */
export async function syncDataFile(h: DirHandle): Promise<MergeResult | null> {
  if ((await getSetting<boolean | undefined>('dataFileEnabled', undefined)) === false) return null
  if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted') return null
  let merged: MergeResult | null
  try {
    merged = await mergeFromFile(h)
  } catch (e) {
    // a broken file must not be overwritten with this browser's data: leave it for the user to look at
    await setSetting('dataFileStatus', { at: Date.now(), ok: false, error: `Nie udało się wczytać ${DATA_FILE}: ${(e as Error).message}` } satisfies DataFileStatus)
    return null
  }
  await setSetting('dataFileEnabled', true)
  await saveToFolder()
  return merged
}

export async function disableDataFile() {
  await setSetting('dataFileEnabled', false)
}

/** Asks the browser not to evict the journal's storage under disk pressure. */
export async function requestPersistentStorage(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return null
  if (await navigator.storage.persisted()) return true
  return navigator.storage.persist()
}
