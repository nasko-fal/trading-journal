import { useEffect, useMemo, useRef } from 'react'
import { BaselineSeries, HistogramSeries, createChart, type UTCTimestamp } from 'lightweight-charts'
import type { Trade } from '../lib/types'
import { usd, type StatsBasis } from '../lib/stats'
import { distribution, equityAndDrawdown, pnlOf, type Point } from '../lib/analysis'
import { chartTheme, themeColor, toChartTime, useTheme } from './chartTheme'

export type ChartKind = 'equity' | 'drawdown' | 'daily' | 'dist'
export const CHART_KINDS: [ChartKind, string][] = [
  ['equity', 'Krzywa kapitału'],
  ['drawdown', 'Drawdown'],
  ['daily', 'P&L dzienny'],
  ['dist', 'Rozkład wyników'],
]

/** Times on a lightweight-charts axis must be strictly increasing. */
function toSeries(points: Point[]) {
  let lastT = 0
  return points.map((p) => {
    let time = toChartTime(p.time)
    if (time <= lastT) time = (lastT + 1) as UTCTimestamp
    lastT = time
    return { time, value: Math.round(p.value * 100) / 100 }
  })
}

export function PerformanceChart({ trades, kind, basis }: { trades: Trade[]; kind: ChartKind; basis: StatsBasis }) {
  if (kind === 'dist') return <Distribution trades={trades} basis={basis} />
  return <TimeChart trades={trades} kind={kind} basis={basis} />
}

function TimeChart({ trades, kind, basis }: { trades: Trade[]; kind: Exclude<ChartKind, 'dist'>; basis: StatsBasis }) {
  const ref = useRef<HTMLDivElement>(null)
  const theme = useTheme()
  useEffect(() => {
    if (!ref.current) return
    const chart = createChart(ref.current, { ...chartTheme(), height: 300, autoSize: true })
    const green = themeColor('--green'), red = themeColor('--red')
    if (kind === 'daily') {
      const val = pnlOf(basis)
      const days = new Map<string, { time: number; value: number }>()
      for (const t of trades) {
        const d = new Date(t.exitTime)
        const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
        const e = days.get(k) ?? { time: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), value: 0 }
        e.value += val(t)
        days.set(k, e)
      }
      const s = chart.addSeries(HistogramSeries, { priceLineVisible: false })
      s.setData(toSeries([...days.values()].sort((a, b) => a.time - b.time)).map((p) => ({ ...p, color: p.value >= 0 ? green : red })))
      chart.applyOptions({ timeScale: { timeVisible: false } })
    } else {
      const { equity, drawdown } = equityAndDrawdown(trades, basis)
      const s = chart.addSeries(BaselineSeries, {
        baseValue: { type: 'price', price: 0 },
        topLineColor: green,
        bottomLineColor: red,
        topFillColor1: 'rgba(38,166,154,0.28)',
        topFillColor2: 'rgba(38,166,154,0.05)',
        bottomFillColor1: 'rgba(239,83,80,0.05)',
        bottomFillColor2: 'rgba(239,83,80,0.28)',
        lineWidth: 2,
      })
      s.setData(toSeries(kind === 'equity' ? equity : drawdown))
    }
    chart.timeScale().fitContent()
    return () => chart.remove()
  }, [trades, kind, basis, theme])
  return <div ref={ref} className="chart perf" />
}

function Distribution({ trades, basis }: { trades: Trade[]; basis: StatsBasis }) {
  const bins = useMemo(() => distribution(trades, basis), [trades, basis])
  const max = Math.max(1, ...bins.map((b) => b.count))
  if (!bins.length) return <p className="muted">Brak trade'ów.</p>
  return (
    <div className="dist">
      <div className="dist-bars">
        {bins.map((b) => {
          const tone = b.to <= 0 ? 'neg' : b.from >= 0 ? 'pos' : 'zero'
          return (
            <div key={b.from} className="dist-col" title={`${usd(b.from)} … ${usd(b.to)}: ${b.count} trade'ów`}>
              <span className="dist-n">{b.count || ''}</span>
              <div className={`dist-bar ${tone}`} style={{ height: `${(b.count / max) * 100}%` }} />
            </div>
          )
        })}
      </div>
      <div className="dist-axis muted small">
        <span>{usd(bins[0].from)}</span>
        <span className="dist-zero" style={{ left: `${(-bins[0].from / (bins[bins.length - 1].to - bins[0].from)) * 100}%` }}>0</span>
        <span>{usd(bins[bins.length - 1].to)}</span>
      </div>
    </div>
  )
}
