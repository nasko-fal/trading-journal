import { describe, expect, it } from 'vitest'
import { autoWindow, relativeToTrade, sameMarket, thoughtsForTrade, tradesForThought } from './thoughts'
import type { Thought, Trade } from './types'

const H = 3600_000
const T0 = Date.UTC(2026, 11, 7, 14, 0)
const trade = (id: string, entry: number, exit: number, extra: Partial<Trade> = {}): Trade =>
  ({ id, account: 'A', symbol: 'MNQZ6', root: 'MNQ', side: 'long', qty: 1, entryPrice: 1, exitPrice: 2, entryTime: entry, exitTime: exit,
    pnl: 1, fees: 0, source: 'ninjatrader-auto', importedAt: 0, rules: {}, notes: '', tags: [], ...extra }) as Trade
const note = (id: string, time: number, extra: Partial<Thought> = {}): Thought => ({ id, time, root: 'NQ', text: id, updatedAt: 0, ...extra })

describe('notebook links', () => {
  const first = trade('first', T0, T0 + 0.5 * H)
  const second = trade('second', T0 + 2 * H, T0 + 3 * H)
  const copy = trade('copy', T0 + 2 * H + 500, T0 + 3 * H, { account: 'B' })
  const other = trade('es', T0 + 1 * H, T0 + 1.5 * H, { root: 'MES', symbol: 'MESZ6' })
  const trades = [first, second, copy, other]

  it('treats micro and full-size contracts as one market', () => {
    expect(sameMarket('MNQ', 'nq')).toBe(true)
    expect(sameMarket('MES', 'NQ')).toBe(false)
  })

  it('links notes written after the previous trade on the same market and up to the exit', () => {
    expect(autoWindow(second, trades)).toEqual([first.exitTime, second.exitTime])
    const notes = [
      note('before-first', T0 - H),
      note('between', T0 + H),
      note('during', T0 + 2.5 * H),
      note('after', T0 + 4 * H),
      note('es-note', T0 + H, { root: 'ES' }),
    ]
    expect(thoughtsForTrade(second, trades, notes).map((n) => n.id)).toEqual(['between', 'during'])
    expect(thoughtsForTrade(first, trades, notes).map((n) => n.id)).toEqual(['before-first'])
    expect(thoughtsForTrade(other, trades, notes).map((n) => n.id)).toEqual(['es-note'])
    // the same trade copied to another account gets the same notes
    expect(tradesForThought(notes[1], trades).map((t) => t.id)).toEqual(['second', 'copy'])
    expect(tradesForThought(notes[3], trades)).toEqual([])
  })

  it('does not reach back more than 12 hours', () => {
    expect(thoughtsForTrade(first, trades, [note('old', T0 - 13 * H)])).toEqual([])
  })

  it('respects links set by hand and leaves deleted notes out', () => {
    const notes = [
      note('pinned', T0 - 20 * H, { tradeId: 'first' }),
      note('detached', T0 + H, { detached: true }),
      note('deleted', T0 + H, { deleted: true }),
      note('moved', T0 + H, { tradeId: 'first' }),
    ]
    expect(thoughtsForTrade(first, trades, notes).map((n) => n.id)).toEqual(['pinned', 'moved'])
    expect(thoughtsForTrade(second, trades, notes)).toEqual([])
    expect(tradesForThought(notes[1], trades)).toEqual([])
  })

  it('describes a note relative to the trade', () => {
    expect(relativeToTrade(T0 + 1.5 * H, second)).toBe('30 min przed wejściem')
    expect(relativeToTrade(T0 + 2 * H + 5 * 60_000, second)).toBe('w trakcie, 5 min po wejściu')
    expect(relativeToTrade(T0 + 4 * H, second)).toBe('1 h 0 min po wyjściu')
  })
})
