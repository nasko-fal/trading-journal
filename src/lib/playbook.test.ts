import { describe, expect, it } from 'vitest'
import { emptyStrategy, seedStrategy, strategyFromFile, strategyToFile } from './playbook'

describe('strategy files', () => {
  it('round-trips a strategy through a file', () => {
    const d = { ...emptyStrategy('Test'), elements: [{ id: 'e', category: 'x', name: 'VWAP', note: '', status: 'core' as const }] }
    const back = strategyFromFile(strategyToFile(d))
    expect(back).toMatchObject({ id: d.id, name: 'Test', elements: d.elements })
  })
  it('rejects other files', () => {
    expect(() => strategyFromFile(JSON.stringify({ app: 'trading-journal', trades: [] }))).toThrow()
  })
  it('ships only an empty template', () => {
    const s = seedStrategy()
    expect(s.elements).toHaveLength(0)
    expect(s.ideas).toHaveLength(0)
    expect(s.sections.every((x) => x.body === '')).toBe(true)
  })
})
