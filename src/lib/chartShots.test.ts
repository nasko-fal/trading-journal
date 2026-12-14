import { describe, expect, it } from 'vitest'
import { parseShotsCsv, shotsForTrade } from './chartShots'

const CSV = `journal_shot,account,instrument,time,kind,file,chart
1,MFFUEVBLDR1,MNQ 12-26,2026-12-03 16:15:34.120,entry,zrzuty/2026-12-03_16-15-34_MNQ_1.png,1 Minute
1,MFFUEVBLDR1,MNQ 12-26,2026-12-03 16:18:00.000,add,zrzuty\\2026-12-03_16-18-00_MNQ_1.png,
1,MFFUEVBLDR1,MNQ 12-26,2026-12-03 16:21:06.400,exit,zrzuty/exit.png,1 Minute
1,MFFUEVBLDR1,MNQ 12-26,2026-12-03 16:15:33.000,exit,zrzuty/previous-exit.png,1 Minute
1,MFFUEVBLDR1,MNQ 12-26,2026-12-03 17:00:00.000,entry,zrzuty/later.png,1 Minute
1,OTHER,MNQ 12-26,2026-12-03 16:15:34.120,entry,zrzuty/other.png,1 Minute
1,MFFUEVBLDR1,MES 12-26,2026-12-03 16:15:34.120,entry,zrzuty/mes.png,1 Minute
`

describe('chart shots', () => {
  const shots = parseShotsCsv(CSV)

  it('parses the AddOn index', () => {
    expect(shots).toHaveLength(7)
    expect(shots[0]).toMatchObject({ account: 'MFFUEVBLDR1', instrument: 'MNQ 12-26', kind: 'entry', chart: '1 Minute' })
    expect(shots[0].time).toBe(new Date(2026, 11, 3, 16, 15, 34).getTime())
    expect(shots[1]).toMatchObject({ kind: 'add', file: 'zrzuty/2026-12-03_16-18-00_MNQ_1.png', chart: undefined })
  })

  it('attaches entry, add-on and exit shots of the same account and market to the trade', () => {
    const trade = {
      account: 'MFFUEVBLDR1', root: 'MNQ',
      entryTime: new Date(2026, 11, 3, 16, 15, 34).getTime(), // export rounded to the second
      exitTime: new Date(2026, 11, 3, 16, 21, 6).getTime(),
    }
    expect(shotsForTrade(trade, shots).map((s) => s.file)).toEqual([
      'zrzuty/2026-12-03_16-15-34_MNQ_1.png',
      'zrzuty/2026-12-03_16-18-00_MNQ_1.png',
      'zrzuty/exit.png',
    ])
  })
})
