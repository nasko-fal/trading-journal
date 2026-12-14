import { useMemo, useState } from 'react'
import type { Trade } from '../lib/types'
import { pct, usd, type StatsBasis } from '../lib/stats'
import { DIMENSIONS, crossTab, dim, groupBy, keysOf, labelOf, type DimensionId, type Filters } from '../lib/analysis'

const FILTER_DIMS: DimensionId[] = ['root', 'side', 'weekday', 'session', 'hour', 'duration']

/** Persisted dashboard filter state. */
export function useFilters(): [Filters, (f: Filters) => void] {
  const [f, setF] = useState<Filters>(() => {
    try {
      return JSON.parse(localStorage.getItem('dashFilters') || '{}')
    } catch {
      return {}
    }
  })
  return [f, (v: Filters) => {
    localStorage.setItem('dashFilters', JSON.stringify(v))
    setF(v)
  }]
}

/** One row of dropdowns; options come from all trades so a filter never hides its own choices. */
export function FilterBar({ trades, filters, onChange }: { trades: Trade[]; filters: Filters; onChange: (f: Filters) => void }) {
  const set = (k: keyof Filters, v: string) => onChange({ ...filters, [k]: v || undefined })
  const any = Object.values(filters).some(Boolean)
  return (
    <div className="toolbar filters">
      <span className="muted small">Filtry:</span>
      {FILTER_DIMS.map((id) => {
        const d = dim(id)
        const keys = keysOf(trades, d)
        const v = filters[id] ?? ''
        return (
          <select key={id} value={v} onChange={(e) => set(id, e.target.value)} className={v ? 'on' : ''} title={d.name}>
            <option value="">{d.name}: wszystkie</option>
            {v && !keys.includes(v) && <option value={v}>{labelOf(d, v)}</option>}
            {keys.map((k) => <option key={k} value={k}>{labelOf(d, k)}</option>)}
          </select>
        )
      })}
      <label className="date">od <input type="date" value={filters.from ?? ''} onChange={(e) => set('from', e.target.value)} className={filters.from ? 'on' : ''} /></label>
      <label className="date">do <input type="date" value={filters.to ?? ''} onChange={(e) => set('to', e.target.value)} className={filters.to ? 'on' : ''} /></label>
      {any && <button onClick={() => onChange({})}>✕ Wyczyść filtry</button>}
    </div>
  )
}

type Metric = 'pnl' | 'winRate' | 'expectancy' | 'count'
const METRICS: [Metric, string][] = [['pnl', 'Wynik'], ['expectancy', 'Śr. na trade'], ['winRate', 'Win rate'], ['count', "Liczba trade'ów"]]
const cls = (n: number) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '')

/** Statistics split by one dimension: a bar per group plus the full numbers. Clicking a group filters the dashboard to it. */
export function Breakdown({ trades, basis, filters, onFilter }: { trades: Trade[]; basis: StatsBasis; filters: Filters; onFilter: (f: Filters) => void }) {
  const [by, setBy] = useState<DimensionId>(() => (localStorage.getItem('dashBreakdown') as DimensionId) || 'weekday')
  const [metric, setMetric] = useState<Metric>('pnl')
  const d = dim(by)
  const groups = useMemo(() => groupBy(trades, d, basis), [trades, d, basis])
  const value = (g: (typeof groups)[number]) =>
    metric === 'pnl' ? (basis === 'gross' ? g.stats.gross : g.stats.net) : metric === 'expectancy' ? g.stats.expectancy : metric === 'winRate' ? g.stats.winRate : g.stats.count
  const fmt = (n: number) => (metric === 'winRate' ? pct(n) : metric === 'count' ? String(n) : usd(n))
  const maxAbs = Math.max(1e-9, ...groups.map((g) => Math.abs(value(g))))
  const signed = metric === 'pnl' || metric === 'expectancy'

  return (
    <section className="panel">
      <h3>Statystyki wg</h3>
      <div className="toolbar small">
        <div className="segmented wrap">
          {DIMENSIONS.map((x) => (
            <button key={x.id} className={by === x.id ? 'active' : ''} onClick={() => { setBy(x.id); localStorage.setItem('dashBreakdown', x.id) }}>
              {x.name}
            </button>
          ))}
        </div>
        <div className="segmented">
          {METRICS.map(([m, label]) => (
            <button key={m} className={metric === m ? 'active' : ''} onClick={() => setMetric(m)}>{label}</button>
          ))}
        </div>
      </div>
      {!groups.length && <p className="muted">Brak trade'ów dla wybranych filtrów.</p>}
      {groups.length > 0 && (
        <table className="compare breakdown">
          <thead>
            <tr>
              <th>{d.name}</th>
              <th className="bar-col">{METRICS.find(([m]) => m === metric)![1]} (wykres)</th>
              <th>Trade'y</th><th>Win rate</th><th>Wynik</th><th>Śr. na trade</th><th>Śr. zysk / strata</th><th>PF</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const v = value(g)
              const st = g.stats
              const total = basis === 'gross' ? st.gross : st.net
              const filterable = FILTER_DIMS.includes(by)
              return (
                <tr
                  key={g.key}
                  className={filterable ? 'clickable' : ''}
                  title={filterable ? `Pokaż tylko: ${g.label}` : undefined}
                  onClick={() => filterable && onFilter({ ...filters, [by]: filters[by] === g.key ? undefined : g.key })}
                >
                  <td>{g.label}</td>
                  <td className="bar-col">
                    <div className={`hbar ${signed ? 'signed' : ''}`} title={fmt(v)}>
                      <div
                        className={`fill ${signed ? (v >= 0 ? 'pos' : 'neg') : 'neutral'}`}
                        style={{ width: `${(Math.abs(v) / maxAbs) * (signed ? 50 : 100)}%` }}
                      />
                    </div>
                  </td>
                  <td>{st.count}</td>
                  <td>{pct(st.winRate)}</td>
                  <td className={cls(total)}>{usd(total)}</td>
                  <td className={cls(st.expectancy)}>{usd(st.expectancy)}</td>
                  <td>{usd(st.avgWin)} / {usd(st.avgLoss)}</td>
                  <td>{isFinite(st.profitFactor) ? st.profitFactor.toFixed(2) : '∞'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}

/** P&L in a grid of two dimensions, e.g. instrument × weekday ("na złocie tracę w piątki"). */
export function Heatmap({ trades, basis, filters, onFilter }: { trades: Trade[]; basis: StatsBasis; filters: Filters; onFilter: (f: Filters) => void }) {
  const [rowsId, setRows] = useState<DimensionId>(() => (localStorage.getItem('heatRows') as DimensionId) || 'root')
  const [colsId, setCols] = useState<DimensionId>(() => (localStorage.getItem('heatCols') as DimensionId) || 'weekday')
  const rows = dim(rowsId), cols = dim(colsId)
  const x = useMemo(() => crossTab(trades, rows, cols, basis), [trades, rows, cols, basis])
  let maxAbs = 1e-9
  for (const r of x.rowKeys) for (const c of x.colKeys) maxAbs = Math.max(maxAbs, Math.abs(x.get(r, c)?.pnl ?? 0))
  const pick = (id: DimensionId, set: (d: DimensionId) => void, key: string) => (
    <select value={id} onChange={(e) => { set(e.target.value as DimensionId); localStorage.setItem(key, e.target.value) }}>
      {DIMENSIONS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
    </select>
  )
  const click = (r: string, c: string) => {
    if (!FILTER_DIMS.includes(rowsId) || !FILTER_DIMS.includes(colsId) || rowsId === colsId) return
    onFilter({ ...filters, [rowsId]: r, [colsId]: c })
  }
  return (
    <section className="panel">
      <h3>Mapa wyników</h3>
      <div className="toolbar small">
        Wiersze {pick(rowsId, setRows, 'heatRows')} × kolumny {pick(colsId, setCols, 'heatCols')}
        <span className="muted small">Kolor = wynik ({basis === 'gross' ? 'brutto' : 'netto'}); kliknij komórkę, żeby przefiltrować pulpit.</span>
      </div>
      {rowsId === colsId ? (
        <p className="muted">Wybierz dwa różne podziały.</p>
      ) : !x.rowKeys.length ? (
        <p className="muted">Brak trade'ów dla wybranych filtrów.</p>
      ) : (
        <div className="heatmap-wrap">
          <table className="heatmap">
            <thead>
              <tr>
                <th></th>
                {x.colKeys.map((c) => <th key={c}>{labelOf(cols, c)}</th>)}
              </tr>
            </thead>
            <tbody>
              {x.rowKeys.map((r) => (
                <tr key={r}>
                  <th>{labelOf(rows, r)}</th>
                  {x.colKeys.map((c) => {
                    const cell = x.get(r, c)
                    if (!cell) return <td key={c} className="empty-cell" />
                    const a = Math.min(1, Math.abs(cell.pnl) / maxAbs)
                    const bg = cell.pnl === 0 ? undefined : `rgba(${cell.pnl > 0 ? '38,166,154' : '239,83,80'},${0.1 + a * 0.55})`
                    return (
                      <td
                        key={c}
                        style={{ background: bg }}
                        className="cell"
                        onClick={() => click(r, c)}
                        title={`${labelOf(rows, r)}, ${labelOf(cols, c)}\n${cell.count} trade'ów, win rate ${pct(cell.wins / cell.count)}\nWynik ${usd(cell.pnl)}, śr. ${usd(cell.pnl / cell.count)}`}
                      >
                        <div className="cell-pnl">{usd(cell.pnl)}</div>
                        <div className="cell-sub">{cell.count} · {pct(cell.wins / cell.count)}</div>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
