import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CandlestickSeries, LineSeries, LineStyle, createChart, createSeriesMarkers,
  type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesMarker, type Time, type UTCTimestamp,
} from 'lightweight-charts'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { useThoughts, useTrades, useStatsBasis } from '../lib/hooks'
import { sameMarket } from '../lib/thoughts'
import { NotesTooltip, thoughtMarkers, useThoughtHover } from './thoughtMarkers'
import { computeStats, dayKey, fmtDuration, pct, usd } from '../lib/stats'
import { pnlOf } from '../lib/analysis'
import { aggregateBars, type Interval } from '../lib/marketData'
import type { Bar, Trade } from '../lib/types'
import { chartTheme, themeColor, toChartTime, useTheme } from './chartTheme'

const INTERVALS: Interval[] = ['1m', '3m', '5m', '15m', '1h', '1d']
const DAY = 86400_000
/** Connector lines are one series each; above this many the chart gets slow, markers are still drawn. */
const MAX_LINES = 300

const dateInput = (ms: number) => dayKey(ms)
const shortTime = (ms: number) =>
  new Date(ms).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** One instrument's candles with every trade on it; trades can be hidden one by one. */
export function InstrumentChart({ root: rootArg, focus, go }: { root?: string; focus?: string; go: (h: string) => void }) {
  const all = useTrades()
  const [basis] = useStatsBasis()
  const barRoots = useLiveQuery(() => db.bars.toCollection().primaryKeys(), [], [] as string[])
  const roots = useMemo(() => [...new Set([...(all ?? []).map((t) => t.root), ...barRoots])].sort(), [all, barRoots])
  const root = rootArg && roots.includes(rootArg) ? rootArg : roots[0] ?? ''

  const [account, setAccount] = useState('')
  const [interval, setInterval] = useState<Interval>(() => (localStorage.getItem('instInterval') as Interval) || '5m')
  const [range, setRange] = useState<{ root: string; from: string; to: string } | null>(null)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<string | undefined>(focus)
  const allThoughts = useThoughts()
  const [showNotes, setShowNotes] = useState(() => localStorage.getItem('instNotes') !== '0')
  const [chartApi, setChartApi] = useState<IChartApi | null>(null)
  const [notesByTime, setNotesByTime] = useState<ReturnType<typeof thoughtMarkers>['byTime'] | null>(null)
  const hover = useThoughtHover(chartApi, notesByTime)

  const ofRoot = useMemo(() => (all ?? []).filter((t) => t.root === root), [all, root])
  const accounts = useMemo(() => [...new Set(ofRoot.map((t) => t.account))].sort(), [ofRoot])

  // default date range: the 2 weeks up to the newest trade (or around the focused one)
  const focusTrade = focus ? ofRoot.find((t) => t.id === focus) : undefined
  const anchor = focusTrade?.entryTime ?? ofRoot[0]?.entryTime ?? Date.now()
  const from = range?.root === root ? range.from : dateInput(anchor - 13 * DAY)
  const to = range?.root === root ? range.to : dateInput(Math.max(anchor, focusTrade ? anchor + DAY : anchor))
  const setFrom = (v: string) => setRange({ root, from: v, to })
  const setTo = (v: string) => setRange({ root, from, to: v })
  const fromMs = new Date(from + 'T00:00:00').getTime()
  const toMs = new Date(to + 'T23:59:59.999').getTime()

  const trades = useMemo(
    () =>
      ofRoot
        .filter((t) => !account || t.account === account)
        .filter((t) => t.entryTime >= fromMs && t.entryTime <= toMs)
        .sort((a, b) => a.entryTime - b.entryTime),
    [ofRoot, account, fromMs, toMs],
  )
  const shown = useMemo(() => trades.filter((t) => !hidden.has(t.id)), [trades, hidden])
  const notes = useMemo(
    () => (showNotes ? (allThoughts ?? []).filter((th) => sameMarket(th.root, root) && th.time >= fromMs && th.time <= toMs) : []),
    [allThoughts, showNotes, root, fromMs, toMs],
  )

  const barSet = useLiveQuery(() => (root ? db.bars.get(root.toUpperCase()) : undefined), [root])
  const bars = useMemo<Bar[]>(() => {
    if (!barSet) return []
    const a = fromMs / 1000, b = toMs / 1000
    return aggregateBars(barSet.bars.filter((x) => x.time >= a && x.time <= b), interval)
  }, [barSet, fromMs, toMs, interval])

  // the chart and its candles are rebuilt only when the candles change; trades are redrawn separately so zoom survives toggling
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candlesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null)
  const theme = useTheme()
  const data = useMemo(() => bars.map((b) => ({ ...b, time: toChartTime(b.time * 1000) })), [bars])

  useEffect(() => {
    if (!ref.current || !data.length) return
    const chart = createChart(ref.current, { ...chartTheme(), autoSize: true })
    const green = themeColor('--green'), red = themeColor('--red')
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: green, downColor: red, borderVisible: false, wickUpColor: green, wickDownColor: red,
    })
    candles.setData(data)
    chartRef.current = chart
    candlesRef.current = candles
    markersRef.current = createSeriesMarkers(candles, [])
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, data.length - 150), to: data.length + 5 })
    setChartApi(chart)
    return () => {
      setChartApi(null)
      chart.remove()
      chartRef.current = null
      candlesRef.current = null
      markersRef.current = null
    }
  }, [data, theme])

  // snap a timestamp to the candle that contains it (binary search)
  const snap = (ms: number): UTCTimestamp => {
    const t = toChartTime(ms)
    let lo = 0, hi = data.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (data[mid].time <= t) lo = mid
      else hi = mid - 1
    }
    return data[lo].time
  }

  useEffect(() => {
    const chart = chartRef.current, candles = candlesRef.current, markers = markersRef.current
    if (!chart || !candles || !markers || !data.length) return
    const green = themeColor('--green'), red = themeColor('--red'), blue = themeColor('--blue'), amber = themeColor('--amber')
    const first = data[0].time, last = data[data.length - 1].time
    const inView = shown.filter((t) => toChartTime(t.exitTime) >= first && toChartTime(t.entryTime) <= last + 86400)
    const ms: SeriesMarker<Time>[] = []
    for (const t of inView) {
      const long = t.side === 'long'
      const sel = t.id === selected
      ms.push(
        { time: snap(t.entryTime), position: long ? 'belowBar' : 'aboveBar', color: sel ? amber : long ? green : red, shape: long ? 'arrowUp' : 'arrowDown', text: sel ? `${long ? 'Buy' : 'Sell'} ${t.qty} @ ${t.entryPrice.toFixed(2)}` : '' },
        { time: snap(t.exitTime), position: long ? 'aboveBar' : 'belowBar', color: sel ? amber : blue, shape: 'circle', text: sel ? `Exit @ ${t.exitPrice.toFixed(2)}` : '' },
      )
    }
    const nm = thoughtMarkers(notes, snap, first, last, false)
    ms.push(...nm.markers)
    setNotesByTime(nm.byTime)
    ms.sort((a, b) => (a.time as number) - (b.time as number))
    markers.setMarkers(ms)
    const lines = inView.slice(-MAX_LINES).map((t) => {
      const a = snap(t.entryTime), b = snap(t.exitTime)
      const s = chart.addSeries(LineSeries, {
        color: t.id === selected ? amber : pnlOf(basis)(t) >= 0 ? green : red,
        lineWidth: t.id === selected ? 3 : 2, lineStyle: LineStyle.Dotted,
        priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null,
      })
      s.setData(b > a ? [{ time: a, value: t.entryPrice }, { time: b, value: t.exitPrice }] : [{ time: a, value: t.entryPrice }])
      return s
    })
    return () => {
      if (chartRef.current === chart) for (const s of lines) chart.removeSeries(s)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- snap only depends on data
  }, [data, shown, selected, basis, theme, notes])

  /** Scroll and zoom the chart onto one trade. */
  const zoomTo = (t: Trade) => {
    setSelected(t.id)
    const chart = chartRef.current
    if (!chart || !data.length) return
    const a = data.findIndex((d) => d.time === snap(t.entryTime))
    const b = data.findIndex((d) => d.time === snap(t.exitTime))
    const span = Math.max(b - a, 15)
    chart.timeScale().setVisibleLogicalRange({ from: a - span * 2, to: b + span * 2 })
  }

  // jump to the trade we came from once the chart exists
  const focused = useRef(false)
  useEffect(() => {
    if (focused.current || !focusTrade || !chartRef.current) return
    focused.current = true
    zoomTo(focusTrade)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once, when the chart first exists
  }, [data, focusTrade])

  const toggle = (id: string) => {
    const h = new Set(hidden)
    if (h.has(id)) h.delete(id)
    else h.add(id)
    setHidden(h)
  }
  const showOnly = (pred: (t: Trade) => boolean) => setHidden(new Set(trades.filter((t) => !pred(t)).map((t) => t.id)))
  const val = pnlOf(basis)
  const st = computeStats(shown, basis)

  if (all === undefined) return null
  if (!roots.length) return <p className="muted">Brak trade'ów i świec. Zaimportuj je w zakładce Import.</p>

  return (
    <div className="instrument">
      <div className="toolbar">
        <select value={root} onChange={(e) => { go(`chart/${encodeURIComponent(e.target.value)}`); setHidden(new Set()); setSelected(undefined) }}>
          {roots.map((r) => <option key={r}>{r}</option>)}
        </select>
        {accounts.length > 1 && (
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="">Wszystkie konta</option>
            {accounts.map((a) => <option key={a}>{a}</option>)}
          </select>
        )}
        <label className="muted">od <input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="muted">do <input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <div className="segmented">
          {INTERVALS.map((i) => (
            <button key={i} className={i === interval ? 'active' : ''} onClick={() => { setInterval(i); localStorage.setItem('instInterval', i) }}>{i}</button>
          ))}
        </div>
        <span className="summary">
          {shown.length} z {trades.length} trade'ów · <span className={st.net > 0 ? 'pos' : st.net < 0 ? 'neg' : ''}>{usd(basis === 'gross' ? st.gross : st.net)}</span> · win rate {pct(st.winRate)}
        </span>
      </div>

      <div className="instrument-grid">
        <div className="trade-chart">
          {!barSet && <div className="notice">Brak świec dla {root}. Dodatek do NinjaTradera pobiera je sam, możesz też wgrać plik w zakładce Import.</div>}
          {barSet && !data.length && <div className="notice">Brak świec {root} w wybranym zakresie dat.</div>}
          {data.length > 0 && (
            <div className="chart-wrap">
              <div ref={ref} className="chart tall" />
              <NotesTooltip hover={hover} />
            </div>
          )}
          <p className="muted small">
            Strzałka = wejście, kółko = wyjście, kropkowana linia łączy je (zielona zysk, czerwona strata). Fioletowy kwadrat = wpis z notatnika (najedź, żeby przeczytać).
            Kliknij trade na liście, żeby go przybliżyć.{' '}
            <label><input type="checkbox" checked={showNotes} onChange={(e) => { setShowNotes(e.target.checked); localStorage.setItem('instNotes', e.target.checked ? '1' : '0') }} /> Notatki</label>
          </p>
        </div>

        <aside className="panel trade-picker">
          <div className="toolbar small">
            <button onClick={() => setHidden(new Set())}>Wszystkie</button>
            <button onClick={() => showOnly(() => false)}>Żaden</button>
            <button onClick={() => showOnly((t) => val(t) > 0)} className="pos">Zyskowne</button>
            <button onClick={() => showOnly((t) => val(t) < 0)} className="neg">Stratne</button>
          </div>
          {!trades.length && <p className="muted">Brak trade'ów w tym zakresie.</p>}
          <ul>
            {trades.map((t) => {
              const p = val(t)
              return (
                <li key={t.id} className={`${t.id === selected ? 'sel' : ''} ${hidden.has(t.id) ? 'off' : ''}`}>
                  <input type="checkbox" checked={!hidden.has(t.id)} onChange={() => toggle(t.id)} />
                  <button className="pick" onClick={() => zoomTo(t)} title="Pokaż na wykresie">
                    <span className={t.side === 'long' ? 'pos' : 'neg'}>{t.side === 'long' ? 'L' : 'S'}{t.qty}</span>{' '}
                    {shortTime(t.entryTime)}
                    <span className="muted small"> {fmtDuration(t.exitTime - t.entryTime)}</span>
                    <span className={`pnl-r ${p > 0 ? 'pos' : p < 0 ? 'neg' : ''}`}>{usd(p)}</span>
                  </button>
                  <button className="icon" title="Otwórz trade" onClick={() => go(`trade/${encodeURIComponent(t.id)}`)}>›</button>
                </li>
              )
            })}
          </ul>
        </aside>
      </div>
    </div>
  )
}
