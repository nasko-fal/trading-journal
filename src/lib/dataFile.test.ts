import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, exportBackup, getSetting, importBackup, mergeBackup, setSetting } from './db'
import type { Trade } from './types'

/** In-memory stand-in for a FileSystemDirectoryHandle with write support. */
class FakeDir {
  files = new Map<string, string>()
  dirs = new Map<string, FakeDir>()
  perm: 'granted' | 'denied' = 'granted'
  name: string
  constructor(name = 'journal') {
    this.name = name
  }
  async queryPermission() { return this.perm }
  async requestPermission() { return this.perm }
  async getFileHandle(name: string, o?: { create?: boolean }) {
    if (!this.files.has(name)) {
      if (!o?.create) throw Object.assign(new Error('not found'), { name: 'NotFoundError' })
      this.files.set(name, '')
    }
    return {
      getFile: async () => ({ text: async () => this.files.get(name)! }),
      createWritable: async () => {
        let buf = ''
        return { write: async (t: string) => void (buf += t), close: async () => void this.files.set(name, buf) }
      },
    }
  }
  async getDirectoryHandle(name: string, o?: { create?: boolean }) {
    if (!this.dirs.has(name)) {
      if (!o?.create) throw Object.assign(new Error('not found'), { name: 'NotFoundError' })
      this.dirs.set(name, new FakeDir(name))
    }
    return this.dirs.get(name)!
  }
  async *values() {
    for (const name of this.files.keys()) yield { kind: 'file', name }
  }
  async removeEntry(name: string) {
    this.files.delete(name)
  }
}

let folder = new FakeDir()
vi.mock('./folderSync', () => ({ getFolder: async () => folder }))
const { DATA_FILE, enableDataFile, saveToFolder, syncDataFile, writeDataFile } = await import('./dataFile')

const trade = (id: string): Trade => ({
  id, account: 'A', symbol: 'MNQZ6', root: 'MNQ', side: 'long', qty: 1, entryPrice: 1, exitPrice: 2,
  entryTime: 1, exitTime: 2, pnl: 2, fees: 0, source: 'ninjatrader-auto', importedAt: 0, rules: {}, notes: '', tags: [],
} as Trade)

const asHandle = (d: FakeDir) => d as unknown as Parameters<typeof enableDataFile>[0]

beforeEach(async () => {
  folder = new FakeDir()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('data file', () => {
  it('writes the journal to the folder when enabled', async () => {
    await db.trades.put(trade('t1'))
    expect(await enableDataFile(asHandle(folder))).toEqual({ kind: 'saved' })
    const saved = JSON.parse(folder.files.get(DATA_FILE)!)
    expect(saved.trades.map((t: Trade) => t.id)).toEqual(['t1'])
    expect(folder.dirs.get('kopie')!.files.size).toBe(1)
    expect((await getSetting<{ ok: boolean } | null>('dataFileStatus', null))?.ok).toBe(true)
  })

  it('does not write while disabled or without write access', async () => {
    expect(await saveToFolder()).toBe(false)
    await setSetting('dataFileEnabled', true)
    folder.perm = 'denied'
    expect(await saveToFolder()).toBe(false)
    expect(folder.files.has(DATA_FILE)).toBe(false)
  })

  it('restores from the file after the browser was cleared', async () => {
    await db.trades.bulkPut([trade('t1'), trade('t2')])
    await enableDataFile(asHandle(folder))
    await Promise.all(db.tables.map((t) => t.clear())) // "clear browser data"
    expect(await enableDataFile(asHandle(folder))).toEqual({ kind: 'merged', added: 2, reviews: 0, thoughts: 0, insights: 0 })
    expect(await db.trades.count()).toBe(2)
    expect(await getSetting('dataFileEnabled', false)).toBe(true)
  })

  it('merges the file with another browser without losing reviews on either side', async () => {
    await db.trades.bulkPut([{ ...trade('both'), rules: { zone: true, plan: false }, notes: 'z pliku', rating: 4 }, trade('file-only')])
    await enableDataFile(asHandle(folder))
    await Promise.all(db.tables.map((t) => t.clear()))
    // the other browser: the same trade with one mark of its own, and a trade the file doesn't have
    await db.trades.bulkPut([{ ...trade('both'), rules: { plan: true } }, trade('browser-only')])
    expect(await enableDataFile(asHandle(folder))).toEqual({ kind: 'merged', added: 1, reviews: 1, thoughts: 0, insights: 0 })
    const both = (await db.trades.get('both'))!
    expect(both.rules).toEqual({ zone: true, plan: true })
    expect(both).toMatchObject({ notes: 'z pliku', rating: 4 })
    expect((await db.trades.toArray()).map((t) => t.id).sort()).toEqual(['both', 'browser-only', 'file-only'])
    expect(JSON.parse(folder.files.get(DATA_FILE)!).trades).toHaveLength(3)
  })

  it('keeps screenshots pasted into a trade in the backup and brings them back', async () => {
    await db.trades.put({ ...trade('t1'), images: ['data:image/jpeg;base64,AAA'] })
    const json = await exportBackup()
    await Promise.all(db.tables.map((t) => t.clear()))
    await db.trades.put(trade('t1'))
    await mergeBackup(json)
    expect((await db.trades.get('t1'))!.images).toEqual(['data:image/jpeg;base64,AAA'])
    await importBackup(json)
    expect((await db.trades.get('t1'))!.images).toEqual(['data:image/jpeg;base64,AAA'])
  })

  it('keeps notebook entries in the file and merges them by the newer edit, deletions included', async () => {
    const note = (id: string, text: string, updatedAt: number, extra = {}) => ({ id, time: 1, root: 'MNQ', text, updatedAt, ...extra })
    await db.thoughts.bulkPut([note('a', 'stary tekst', 1), note('b', 'do usunięcia', 1), note('c', 'tylko w pliku', 1)])
    await enableDataFile(asHandle(folder))
    expect(JSON.parse(folder.files.get(DATA_FILE)!).thoughts).toHaveLength(3)
    await Promise.all(db.tables.map((t) => t.clear()))
    // another browser: edited a, deleted b, has its own d
    await db.thoughts.bulkPut([note('a', 'nowy tekst', 5), note('b', '', 5, { deleted: true }), note('d', 'tylko tutaj', 1)])
    expect(await enableDataFile(asHandle(folder))).toEqual({ kind: 'merged', added: 0, reviews: 0, thoughts: 1, insights: 0 })
    const all = await db.thoughts.toArray()
    expect(Object.fromEntries(all.map((t) => [t.id, t.deleted ? 'deleted' : t.text]))).toEqual({ a: 'nowy tekst', b: 'deleted', c: 'tylko w pliku', d: 'tylko tutaj' })
    expect(JSON.parse(folder.files.get(DATA_FILE)!).thoughts).toHaveLength(4)
  })

  it('keeps day plans in the file and merges them by the newer edit', async () => {
    await db.dayPlans.bulkPut([{ day: '2026-12-07', bias: 'long', updatedAt: 1 }, { day: '2026-12-08', levels: 'z pliku', updatedAt: 1 }])
    await enableDataFile(asHandle(folder))
    await Promise.all(db.tables.map((t) => t.clear()))
    await db.dayPlans.put({ day: '2026-12-07', bias: 'short', review: 'wieczorem', updatedAt: 5 })
    await enableDataFile(asHandle(folder))
    expect(await db.dayPlans.get('2026-12-07')).toMatchObject({ bias: 'short', review: 'wieczorem' })
    expect((await db.dayPlans.get('2026-12-08'))?.levels).toBe('z pliku')
    expect(JSON.parse(folder.files.get(DATA_FILE)!).dayPlans).toHaveLength(2)
  })

  it('keeps insights and wellbeing in the file and merges them by the newer edit', async () => {
    const ins = (id: string, text: string, updatedAt: number) => ({ id, day: '2026-12-08', createdAt: 1, text, category: 'idea' as const, rating: 'plus' as const, updatedAt })
    await db.insights.bulkPut([ins('a', 'stary', 1), ins('b', 'tylko w pliku', 1)])
    await db.wellbeing.put({ day: '2026-12-08', mood: 2, updatedAt: 1 })
    await enableDataFile(asHandle(folder))
    await Promise.all(db.tables.map((t) => t.clear()))
    await db.insights.put(ins('a', 'nowy', 5))
    await db.wellbeing.put({ day: '2026-12-08', mood: 4, updatedAt: 5 })
    expect(await enableDataFile(asHandle(folder))).toEqual({ kind: 'merged', added: 0, reviews: 0, thoughts: 0, insights: 1 })
    expect((await db.insights.toArray()).map((i) => i.text).sort()).toEqual(['nowy', 'tylko w pliku'])
    expect((await db.wellbeing.get('2026-12-08'))?.mood).toBe(4)
    const file = JSON.parse(folder.files.get(DATA_FILE)!)
    expect(file.insights).toHaveLength(2)
    expect(file.wellbeing).toHaveLength(1)
  })

  it('turns the file on by itself for a connected folder, unless switched off', async () => {
    await db.trades.put({ ...trade('t1'), notes: 'x' })
    await writeDataFile(asHandle(folder), await exportBackup())
    await db.trades.clear()
    expect(await syncDataFile(asHandle(folder))).toEqual({ added: 1, reviews: 0, thoughts: 0, insights: 0 })
    expect(await getSetting('dataFileEnabled', false)).toBe(true)
    await setSetting('dataFileEnabled', false)
    await db.trades.clear()
    expect(await syncDataFile(asHandle(folder))).toBe(null)
    expect(await db.trades.count()).toBe(0)
  })

  it('leaves a broken file alone', async () => {
    folder.files.set(DATA_FILE, '{nie json')
    await db.trades.put(trade('t1'))
    expect(await syncDataFile(asHandle(folder))).toBe(null)
    expect(folder.files.get(DATA_FILE)).toBe('{nie json')
    expect((await getSetting<{ ok: boolean } | null>('dataFileStatus', null))?.ok).toBe(false)
  })

  it('keeps only the newest 14 daily snapshots', async () => {
    for (let d = 1; d <= 20; d++) await writeDataFile(asHandle(folder), '{}', new Date(2026, 10, d))
    const names = [...folder.dirs.get('kopie')!.files.keys()].sort()
    expect(names).toHaveLength(14)
    expect(names[0]).toBe('dziennik-2026-11-07.json')
  })
})

describe('backup and browser-only settings', () => {
  it('keeps folder settings out of the export and in place on import', async () => {
    await setSetting('dataFileEnabled', true)
    await setSetting('reviewFrom', 123)
    const json = await exportBackup()
    expect(JSON.parse(json).settings.map((s: { key: string }) => s.key)).toEqual(['reviewFrom'])
    const other = JSON.stringify({ app: 'trading-journal', settings: [{ key: 'dataFileEnabled', value: false }] })
    await importBackup(other)
    expect(await getSetting('dataFileEnabled', false)).toBe(true)
    expect(await getSetting('reviewFrom', null)).toBe(null)
  })

  it('skips backtest trades from backups made by older versions', async () => {
    const old = JSON.stringify({ app: 'trading-journal', trades: [trade('live'), { ...trade('bt'), backtest: true }] })
    await importBackup(old)
    expect((await db.trades.toArray()).map((t) => t.id)).toEqual(['live'])
    await db.trades.clear()
    expect(await mergeBackup(old)).toMatchObject({ added: 1 })
    expect((await db.trades.toArray()).map((t) => t.id)).toEqual(['live'])
  })
})
