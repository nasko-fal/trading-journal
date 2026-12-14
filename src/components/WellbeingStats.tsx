import { useMemo } from 'react'
import { dailyPnl, usd, pct } from '../lib/stats'
import { WELLBEING_FIELDS, wellbeingTable } from '../lib/insights'
import type { Trade, Wellbeing } from '../lib/types'

const cls = (n: number) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '')
const fmtDay = (day: string) => new Date(day + 'T12:00:00').toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' })

/** Daily wellbeing (mood, sleep, stress 1-5) next to the day's P&L. */
export function WellbeingStats({ wellbeing, trades }: { wellbeing: Wellbeing[]; trades: Trade[] }) {
  const daily = useMemo(() => dailyPnl(trades), [trades])
  const tables = useMemo(() => WELLBEING_FIELDS.map((f) => ({ f, rows: wellbeingTable(f.id, wellbeing, trades) })), [wellbeing, trades])
  const recent = useMemo(() => [...wellbeing].sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 21), [wellbeing])
  const withTrades = wellbeing.filter((w) => daily.has(w.day)).length

  if (!wellbeing.length)
    return <p className="muted">Nie ma jeszcze ocen samopoczucia. Zaznaczaj codziennie w zakładce Wpisy samopoczucie, sen i stres (1-5).</p>

  return (
    <div className="wellbeing-stats">
      <p className="muted small">
        Wynik dnia netto (po prowizjach), wg daty wyjścia z trade'u. Liczą się dni z oceną i trade'ami: {withTrades} z {wellbeing.length} ocenionych dni.
        {withTrades < 10 && ' Przy mniej niż ~10 dniach to raczej ciekawostka niż wniosek.'}
      </p>
      <div className="conf-grid">
        {tables.map(({ f, rows }) => {
          const max = Math.max(1, ...rows.map((r) => Math.abs(r.avgPnl)))
          return (
            <section key={f.id} className="panel">
              <h3>{f.emoji} {f.label}</h3>
              <table className="compare breakdown">
                <thead><tr><th>Ocena</th><th>Dni</th><th>Średnio na dzień</th><th className="bar-col"></th><th>Zielone dni</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.value} className={r.tradeDays ? '' : 'dim'}>
                      <td>{r.value}{r.value === 1 ? ` (${f.low})` : r.value === 5 ? ` (${f.high})` : ''}</td>
                      <td>{r.tradeDays}{r.days > r.tradeDays && <span className="muted small"> / {r.days}</span>}</td>
                      <td className={cls(r.avgPnl)}>{r.tradeDays ? usd(r.avgPnl) : '–'}</td>
                      <td className="bar-col">
                        <div className="hbar signed">
                          {r.tradeDays > 0 && <div className={`fill ${r.avgPnl >= 0 ? 'pos' : 'neg'}`} style={{ width: `${(Math.abs(r.avgPnl) / max) * 50}%` }} />}
                        </div>
                      </td>
                      <td>{r.tradeDays ? pct(r.greenDays / r.tradeDays) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )
        })}
      </div>
      <section className="panel">
        <h3>Ostatnie dni</h3>
        <table className="compare">
          <thead><tr><th>Dzień</th>{WELLBEING_FIELDS.map((f) => <th key={f.id}>{f.emoji} {f.label}</th>)}<th>Trade'y</th><th>Wynik dnia</th></tr></thead>
          <tbody>
            {recent.map((w) => {
              const d = daily.get(w.day)
              return (
                <tr key={w.day}>
                  <td>{fmtDay(w.day)}</td>
                  {WELLBEING_FIELDS.map((f) => <td key={f.id}>{w[f.id] ?? <span className="muted">–</span>}</td>)}
                  <td>{d?.count ?? <span className="muted">–</span>}</td>
                  <td className={cls(d?.pnl ?? 0)}>{d ? usd(d.pnl) : <span className="muted">bez trade'ów</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
    </div>
  )
}
