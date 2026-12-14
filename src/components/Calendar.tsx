import { useMemo, useState } from 'react'
import type { Trade } from '../lib/types'
import { dailyPnl, dayKey, usd } from '../lib/stats'

const DOW = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd']
type Span = 1 | 3 | 6 | 12 | 'custom'
const monthInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const fromMonthInput = (v: string) => {
  const [y, m] = v.split('-').map(Number)
  return new Date(y, m - 1, 1)
}

const tone = (n: number) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '')

export function Calendar({ trades, go }: { trades: Trade[]; go: (h: string) => void }) {
  const latest = trades.length ? Math.max(...trades.map((t) => t.exitTime)) : Date.now()
  const [span, setSpan] = useState<Span>(() => {
    const v = localStorage.getItem('calSpan')
    return v === 'custom' ? 'custom' : ((Number(v) as Span) || 1)
  })
  // the last month shown; the view covers `span` months ending here
  const [end, setEnd] = useState(() => {
    const d = new Date(latest)
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [customFrom, setCustomFrom] = useState(() => localStorage.getItem('calFrom') || monthInput(new Date(end.getFullYear(), end.getMonth() - 2, 1)))
  const [customTo, setCustomTo] = useState(() => localStorage.getItem('calTo') || monthInput(end))
  const daily = useMemo(() => dailyPnl(trades), [trades])

  const months: Date[] = []
  if (span === 'custom') {
    let a = fromMonthInput(customFrom), b = fromMonthInput(customTo)
    if (a > b) [a, b] = [b, a]
    for (let d = a; d <= b && months.length < 60; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(d)
  } else {
    for (let i = span - 1; i >= 0; i--) months.push(new Date(end.getFullYear(), end.getMonth() - i, 1))
  }
  const last = months[months.length - 1]
  const count = months.length
  const monthTotal = (m: Date) => {
    let s = 0
    const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()
    for (let d = 1; d <= days; d++) s += daily.get(dayKey(new Date(m.getFullYear(), m.getMonth(), d).getTime()))?.pnl ?? 0
    return s
  }
  const periodTotal = months.reduce((s, m) => s + monthTotal(m), 0)
  const shift = (n: number) => {
    if (span === 'custom') {
      const f = fromMonthInput(customFrom), t = fromMonthInput(customTo)
      setCustom(monthInput(new Date(f.getFullYear(), f.getMonth() + n, 1)), monthInput(new Date(t.getFullYear(), t.getMonth() + n, 1)))
    } else setEnd(new Date(end.getFullYear(), end.getMonth() + n, 1))
  }
  const setCustom = (f: string, t: string) => {
    setCustomFrom(f)
    setCustomTo(t)
    localStorage.setItem('calFrom', f)
    localStorage.setItem('calTo', t)
  }
  const label =
    count === 1
      ? last.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })
      : `${months[0].toLocaleDateString('pl-PL', { month: 'short', year: 'numeric' })} – ${last.toLocaleDateString('pl-PL', { month: 'short', year: 'numeric' })}`

  return (
    <div className="calendar">
      <div className="cal-head">
        <button onClick={() => shift(-count)}>‹</button>
        <strong>{label}</strong>
        <button onClick={() => shift(count)}>›</button>
        <span className={tone(periodTotal)}>{usd(periodTotal)}</span>
        <div className="segmented">
          {([1, 3, 6, 12] as Span[]).map((n) => (
            <button
              key={n}
              className={span === n ? 'active' : ''}
              onClick={() => {
                setSpan(n)
                localStorage.setItem('calSpan', String(n))
              }}
            >
              {n === 1 ? 'Miesiąc' : n === 12 ? 'Rok' : `${n} mies.`}
            </button>
          ))}
          <button
            className={span === 'custom' ? 'active' : ''}
            onClick={() => {
              setSpan('custom')
              localStorage.setItem('calSpan', 'custom')
            }}
          >
            Własny
          </button>
        </div>
      </div>
      {span === 'custom' && (
        <div className="toolbar small">
          <label>Od <input type="month" value={customFrom} onChange={(e) => e.target.value && setCustom(e.target.value, customTo)} /></label>
          <label>do <input type="month" value={customTo} onChange={(e) => e.target.value && setCustom(customFrom, e.target.value)} /></label>
          <span className="muted small">maks. 60 miesięcy</span>
        </div>
      )}
      {count > 1 && (
        <div className="month-bar">
          {months.map((m) => {
            const t = monthTotal(m)
            return (
              <button key={m.getTime()} className={`month-pill ${tone(t)}`} onClick={() => { setSpan(1); localStorage.setItem('calSpan', '1'); setEnd(m) }}>
                <span>{m.toLocaleDateString('pl-PL', { month: 'short' })}</span>
                <b>{t ? usd(t) : '—'}</b>
              </button>
            )
          })}
        </div>
      )}
      <div className={count === 1 ? '' : 'cal-multi'}>
        {months.map((m) => (
          <Month key={m.getTime()} month={m} daily={daily} titled={count > 1} go={go} />
        ))}
      </div>
    </div>
  )
}

function Month({ month, daily, titled, go }: { month: Date; daily: Map<string, { pnl: number; count: number }>; titled: boolean; go: (h: string) => void }) {
  const startOffset = (month.getDay() + 6) % 7 // Monday first
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells: (Date | null)[] = [...Array(startOffset).fill(null)]
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(month.getFullYear(), month.getMonth(), d))
  while (cells.length % 7) cells.push(null)
  const weeks: (Date | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))

  return (
    <div className="month">
      {titled && <div className="month-title">{month.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })}</div>}
      <div className="cal-grid">
        {DOW.map((d) => <div key={d} className="dow">{d}</div>)}
        <div className="dow">Tydzień</div>
        {weeks.map((w, wi) => {
          const weekTotal = w.reduce((s, d) => s + (d ? daily.get(dayKey(d.getTime()))?.pnl ?? 0 : 0), 0)
          return [
            ...w.map((d, i) => {
              if (!d) return <div key={`${wi}-${i}`} className="day blank" />
              const k = dayKey(d.getTime())
              const e = daily.get(k)
              return (
                <div
                  key={k}
                  className={`day ${e ? (e.pnl > 0 ? 'win' : e.pnl < 0 ? 'loss' : 'flat') : ''}`}
                  title={e ? `${k}: ${usd(e.pnl)}, ${e.count} tr.` : k}
                  onClick={() => e && go(`trades?day=${k}`)}
                >
                  <span className="dnum">{d.getDate()}</span>
                  {e && <span className="dpnl">{usd(e.pnl)}</span>}
                  {e && <span className="dcount">{e.count} tr.</span>}
                </div>
              )
            }),
            <div key={`w${wi}`} className={`day week ${tone(weekTotal)}`}>{weekTotal ? usd(weekTotal) : ''}</div>,
          ]
        })}
      </div>
    </div>
  )
}
