import Papa from 'papaparse'
import type { Bar } from '../types'
import { parseDate, parseNum } from './util'

/**
 * Parse a candle file. Supports:
 *  - NinjaTrader historical data export: "yyyyMMdd HHmmss;open;high;low;close;volume" (no header)
 *  - Generic CSV with header: time/date, open, high, low, close[, volume]
 */
export function parseBars(text: string): Bar[] {
  const lines = text.replace(/^﻿/, '').trim()
  const first = lines.split(/\r?\n/, 1)[0]
  const nt = /^\d{8} \d{6};/.test(first)
  if (nt) {
    return lines
      .split(/\r?\n/)
      .map((l) => l.split(';'))
      .filter((p) => p.length >= 5)
      .map((p) => {
        const [d, t] = p[0].split(' ')
        const ms = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +t.slice(0, 2), +t.slice(2, 4), +t.slice(4, 6)).getTime()
        return { time: Math.floor(ms / 1000), open: +p[1], high: +p[2], low: +p[3], close: +p[4], volume: p[5] ? +p[5] : undefined }
      })
      .sort((a, b) => a.time - b.time)
  }
  const res = Papa.parse<Record<string, string>>(lines, { header: true, skipEmptyLines: true })
  const pick = (r: Record<string, string>, ...ks: string[]) => {
    const k = Object.keys(r).find((h) => ks.includes(h.trim().toLowerCase()))
    return k ? r[k] : undefined
  }
  const bars = res.data
    .map((r) => {
      const ms = parseDate(pick(r, 'time', 'date', 'datetime', 'timestamp'))
      return {
        time: Math.floor(ms / 1000),
        open: parseNum(pick(r, 'open', 'o')),
        high: parseNum(pick(r, 'high', 'h')),
        low: parseNum(pick(r, 'low', 'l')),
        close: parseNum(pick(r, 'close', 'c', 'last')),
        volume: parseNum(pick(r, 'volume', 'vol', 'v')) || undefined,
      }
    })
    .filter((b) => !isNaN(b.time) && [b.open, b.high, b.low, b.close].every((v) => !isNaN(v)))
  bars.sort((a, b) => a.time - b.time)
  if (!bars.length) throw new Error('Nie znaleziono świec w pliku (oczekiwane kolumny: time, open, high, low, close).')
  return bars
}
