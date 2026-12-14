import Papa from 'papaparse'
import type { Trade } from './types'
import { rootOf } from './contracts'
import { col, parseDate } from './parse/util'

/**
 * Chart screenshots taken by the NinjaTrader AddOn at the moment of an entry fill.
 * The AddOn saves PNGs to journal\zrzuty\ and lists them in journal\zrzuty.csv;
 * the journal keeps only this list and reads the image from the folder when a trade is opened.
 */
export interface ChartShot {
  account: string
  /** NinjaTrader instrument, e.g. "MNQ 12-26" */
  instrument: string
  /** Unix ms of the fill */
  time: number
  /** 'entry' opens the position, 'add' adds to it, 'exit' closes it */
  kind: 'entry' | 'add' | 'exit'
  /** Path relative to the folder, e.g. "zrzuty/2026-12-09_15-31-02_MNQ_1.png" */
  file: string
  /** Chart period shown in the screenshot, e.g. "1 Minute" */
  chart?: string
}

export const SHOTS_FILE = /^zrzuty\.csv$/i

/** zrzuty.csv: journal_shot,account,instrument,time,kind,file,chart */
export function parseShotsCsv(text: string): ChartShot[] {
  const rows = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: true }).data
  const out: ChartShot[] = []
  for (const r of rows) {
    const file = (col(r, 'file') ?? '').trim()
    const instrument = (col(r, 'instrument') ?? '').trim()
    const time = parseDate(col(r, 'time'), 'mdy')
    if (!file || !instrument || isNaN(time)) continue
    out.push({
      account: (col(r, 'account') ?? '').trim(),
      instrument,
      time,
      kind: kindOf(col(r, 'kind')),
      file: file.replace(/\\/g, '/'),
      chart: (col(r, 'chart') ?? '').trim() || undefined,
    })
  }
  return out
}

function kindOf(v: string | undefined): ChartShot['kind'] {
  const k = (v ?? '').trim().toLowerCase()
  return k === 'add' || k === 'exit' ? k : 'entry'
}

/**
 * Screenshots of fills that belong to the trade, same account and product: entry and add-ons from its entry
 * until its exit, and the one taken when it was closed.
 */
export function shotsForTrade(trade: Pick<Trade, 'account' | 'root' | 'entryTime' | 'exitTime'>, shots: ChartShot[]): ChartShot[] {
  const acc = trade.account.trim().toLowerCase()
  return shots
    .filter(
      (s) =>
        rootOf(s.instrument) === trade.root.toUpperCase() &&
        (!s.account || !acc || s.account.toLowerCase() === acc) &&
        (s.kind === 'exit'
          ? // exports round the exit time to the second
            Math.abs(s.time - trade.exitTime) <= 2000
          : // exports round entry time to the second; add-ons happen before the exit
            s.time >= trade.entryTime - 2000 && s.time < Math.max(trade.exitTime, trade.entryTime + 2000)),
    )
    .sort((a, b) => a.time - b.time)
}

type Dir = FileSystemDirectoryHandle

/** Reads a screenshot from the connected folder; undefined when it is missing. */
export async function readShot(folder: Dir, file: string): Promise<Blob | undefined> {
  const parts = file.split('/').filter(Boolean)
  try {
    let dir = folder
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p)
    return await (await dir.getFileHandle(parts[parts.length - 1])).getFile()
  } catch {
    return undefined
  }
}
