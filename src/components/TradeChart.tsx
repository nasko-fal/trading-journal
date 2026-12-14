import { useEffect, useMemo, useRef, useState } from 'react'
import { type IChartApi, type AutoscaleInfo, CandlestickSeries, LineSeries, LineStyle, createChart, createSeriesMarkers, type SeriesMarker, type Time, type UTCTimestamp } from 'lightweight-charts'
import type { Bar, Thought, Trade } from '../lib/types'
import { NotesTooltip, thoughtMarkers, useThoughtHover } from './thoughtMarkers'
import { LOCAL_WINDOW_DAYS, aggregateBars, localBars, type Interval } from '../lib/marketData'
import { pivotsFor, sessionVwap } from '../lib/strategy'
import { describeExecutions, isScaled } from '../lib/executions'
import { FillsPrimitive, type FillLink, type FillMark } from './fillsPrimitive'
import { chartTheme, themeColor, toChartTime, useTheme, withPrices } from './chartTheme'

const INTERVALS: Interval[] = ['1m', '3m', '5m', '15m', '1h', '1d']
const INTERVAL_SECONDS: Record<Interval, number> = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '1h': 3600, '1d': 86400 }

export function TradeChart({ trade, thoughts: thoughtsIn = [] }: { trade: Trade; thoughts?: Thought[] }) {
  // a stable list, so the chart is rebuilt only when a note actually changes
  const notesKey = thoughtsIn.map((t) => `${t.id}:${t.updatedAt}`).join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by content
  const thoughts = useMemo(() => thoughtsIn, [notesKey])
  const [showNotes, setShowNotes] = useState(true)
  const [chartState, setChartState] = useState<{ chart: IChartApi; byTime: ReturnType<typeof thoughtMarkers>['byTime'] } | null>(null)
  const hover = useThoughtHover(chartState?.chart ?? null, chartState?.byTime ?? null)
  const ref = useRef<HTMLDivElement>(null)
  const theme = useTheme()
  const [interval, setInterval] = useState<Interval>(() => (localStorage.getItem('tradeInterval') as Interval) || '1m')
  const [bars, setBars] = useState<Bar[] | null>(null)
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  const [showVwap, setShowVwap] = useState(true)
  const [showBands, setShowBands] = useState(true)
  const [showPivots, setShowPivots] = useState(true)
  const [pivotBars, setPivotBars] = useState<Bar[]>([])

  // pivots need the previous session, which the 1m window may not include
  useEffect(() => {
    let cancelled = false
    localBars(trade.root, trade.entryTime, trade.entryTime, 4).then((b) => !cancelled && setPivotBars(b))
    return () => {
      cancelled = true
    }
  }, [trade.root, trade.entryTime])

  useEffect(() => {
    let cancelled = false
    setBars(null)
    setError('')
    ;(async () => {
      const local = await localBars(trade.root, trade.entryTime, trade.exitTime, LOCAL_WINDOW_DAYS[interval])
      if (local.length) {
        if (!cancelled) {
          setBars(aggregateBars(local, interval))
          setSource(`świece z pliku, ${interval}`)
        }
        return
      }
      if (!cancelled)
        setError(
          'Brak świec dla tego dnia. Dodatek do NinjaTradera pobiera je sam (w ciągu kilku minut, gdy Ninja jest połączona), możesz też wgrać plik w zakładce Import.',
        )
    })()
    return () => {
      cancelled = true
    }
  }, [trade.id, trade.root, trade.entryTime, trade.exitTime, interval])

  useEffect(() => {
    if (!ref.current || !bars?.length) return
    const chart = createChart(ref.current, { ...chartTheme(), height: 480, autoSize: true })
    const green = themeColor('--green'), red = themeColor('--red'), blue = themeColor('--blue')
    // the price scale fits the candles plus entry/exit; VWAP bands and pivots far away must not squash the candles
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: green, downColor: red, borderVisible: false, wickUpColor: green, wickDownColor: red,
      autoscaleInfoProvider: (orig: () => AutoscaleInfo | null) => withPrices(orig(), [trade.entryPrice, trade.exitPrice, ...(trade.executions ?? []).map((e) => e.price)]),
    })
    const data = bars.map((b) => ({ ...b, time: toChartTime(b.time * 1000) }))
    candles.setData(data)

    if (showVwap && interval !== '1d') {
      const amber = themeColor('--amber')
      const line = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null }
      const pts = sessionVwap(bars)
      const vwap = chart.addSeries(LineSeries, { ...line, color: amber, lineWidth: 2, title: 'VWAP' })
      vwap.setData(pts.map((p) => ({ time: toChartTime(p.time * 1000), value: p.value })))
      if (showBands)
        for (const m of [1, 2, 3])
          for (const sign of [1, -1]) {
            const band = chart.addSeries(LineSeries, { ...line, color: amber, lineWidth: 1, lineStyle: LineStyle.Dotted })
            band.setData(pts.map((p) => ({ time: toChartTime(p.time * 1000), value: p.value + sign * m * p.sd })))
          }
    }
    const pv = showPivots && interval !== '1d' ? pivotsFor(pivotBars, trade.entryTime / 1000) : undefined
    if (pv)
      for (const [name, price] of Object.entries(pv))
        candles.createPriceLine({ price, color: themeColor('--muted'), lineStyle: LineStyle.SparseDotted, lineWidth: 1, title: name, axisLabelVisible: true })

    // snap a timestamp to the candle that contains it
    const snap = (ms: number): UTCTimestamp => {
      const t = toChartTime(ms)
      let best = data[0].time
      for (const d of data) {
        if (d.time <= t) best = d.time
        else break
      }
      return best
    }
    const long = trade.side === 'long'
    const entryT = snap(trade.entryTime)
    const exitT = snap(trade.exitTime)
    // fills are drawn at their exact price and time inside the candle (FillsPrimitive), not on the candle as a whole
    const mark = (ms: number, price: number, opening: boolean, text: string): FillMark => ({
      time: toChartTime(ms), barTime: snap(ms), price,
      text: `${text} · ${new Date(ms).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`,
      up: opening === long, // buy arrow points up from below, sell arrow down from above
      color: opening ? (long ? green : red) : blue,
    })
    // a scaled position shows each fill; otherwise one entry and one exit at the average prices
    const fills: FillMark[] = isScaled(trade.executions)
      ? describeExecutions(trade.side, trade.executions!).map((e) => {
          const opening = e.kind === 'entry' || e.kind === 'add'
          const label = { entry: `${long ? 'Buy' : 'Sell'} ${e.qty}`, add: `+${e.qty}`, partial: `−${e.qty}`, exit: `Exit ${e.qty}` }[e.kind]
          return mark(e.time, e.price, opening, `${label} @ ${e.price.toFixed(2)}`)
        })
      : [
          mark(trade.entryTime, trade.entryPrice, true, `${long ? 'Buy' : 'Sell'} ${trade.qty} @ ${trade.entryPrice.toFixed(2)}`),
          mark(trade.exitTime, trade.exitPrice, false, `Exit @ ${trade.exitPrice.toFixed(2)}`),
        ]
    const link: FillLink | null = trade.exitTime > trade.entryTime
      ? {
          from: { time: toChartTime(trade.entryTime), barTime: entryT, price: trade.entryPrice },
          to: { time: toChartTime(trade.exitTime), barTime: exitT, price: trade.exitPrice },
          color: trade.pnl >= 0 ? green : red,
        }
      : null
    candles.attachPrimitive(new FillsPrimitive(fills, link, INTERVAL_SECONDS[interval]))
    const markers: SeriesMarker<Time>[] = []
    const notes = thoughtMarkers(showNotes ? thoughts : [], snap, data[0].time, data[data.length - 1].time, true)
    markers.push(...notes.markers)
    markers.sort((a, b) => (a.time as number) - (b.time as number))
    createSeriesMarkers(candles, markers)
    setChartState({ chart, byTime: notes.byTime })
    candles.createPriceLine({ price: trade.entryPrice, color: themeColor('--muted'), lineStyle: LineStyle.Dashed, lineWidth: 1, title: isScaled(trade.executions) ? 'Śr. wejście' : 'Wejście' })
    candles.createPriceLine({ price: trade.exitPrice, color: blue, lineStyle: LineStyle.Dashed, lineWidth: 1, title: isScaled(trade.executions) ? 'Śr. wyjście' : 'Wyjście' })

    // zoom around the trade
    const idxE = data.findIndex((d) => d.time === entryT)
    const idxX = data.findIndex((d) => d.time === exitT)
    const span = Math.max(idxX - idxE, 15)
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, idxE - span * 2), to: Math.min(data.length - 1 + 5, idxX + span * 2) })
    return () => {
      setChartState(null)
      chart.remove()
    }
  }, [bars, trade, showVwap, showBands, showPivots, pivotBars, interval, theme, thoughts, showNotes])

  return (
    <div className="trade-chart">
      <div className="toolbar small">
        {INTERVALS.map((i) => (
          <button key={i} className={i === interval ? 'active' : ''} onClick={() => { setInterval(i); localStorage.setItem('tradeInterval', i) }}>{i}</button>
        ))}
        <label><input type="checkbox" checked={showVwap} onChange={(e) => setShowVwap(e.target.checked)} /> VWAP</label>
        <label><input type="checkbox" checked={showBands} disabled={!showVwap} onChange={(e) => setShowBands(e.target.checked)} /> Wstęgi 1-3σ</label>
        <label><input type="checkbox" checked={showPivots} onChange={(e) => setShowPivots(e.target.checked)} /> Pivoty</label>
        {thoughts.length > 0 && <label><input type="checkbox" checked={showNotes} onChange={(e) => setShowNotes(e.target.checked)} /> Notatki ({thoughts.length})</label>}
        <span className="muted">{source}</span>
      </div>
      {error && <div className="notice">{error}</div>}
      {!bars && !error && <div className="muted">Ładowanie świec…</div>}
      {bars && bars.length > 0 && (
        <div className="chart-wrap">
          <div ref={ref} className="chart" />
          <NotesTooltip hover={hover} />
        </div>
      )}
    </div>
  )
}
