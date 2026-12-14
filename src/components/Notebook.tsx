import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { useDayPlans, useSetting, useThoughts, useTrades } from '../lib/hooks'
import { dayKey, net, usd } from '../lib/stats'
import { THOUGHT_KINDS, hashtags, marketOf, sameMarket, tradesForThought } from '../lib/thoughts'
import type { OpenPosition } from '../lib/parse/fills'
import type { DayPlan, Thought, ThoughtKind, Trade } from '../lib/types'
import { ThoughtComposer, ThoughtItem } from './Thoughts'
import { DayPlanCard } from './DayPlanCard'
import { NotebookStats } from './NotebookStats'

const DAYS_PAGE = 14
const hm = (ms: number) => new Date(ms).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
const dayTitle = (key: string) =>
  new Date(key + 'T12:00:00').toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

type Row = { kind: 'thought'; time: number; th: Thought } | { kind: 'trade'; time: number; t: Trade; copies: number }

/**
 * Notebook: a plan for the day, then what you see on the market and what you're thinking, as it happens.
 * Notes are shown day by day together with the trades that came out of them; the Statistics view sums it up.
 */
export function Notebook({ go }: { go: (h: string) => void }) {
  const thoughts = useThoughts()
  const all = useTrades()
  const plans = useDayPlans()
  const open = useSetting<OpenPosition[]>('openPositions', [])
  const barRoots = useLiveQuery(() => db.bars.toCollection().primaryKeys(), [], [] as string[])
  const [view, setView] = useState<'notes' | 'stats'>('notes')
  const [market, setMarket] = useState(() => localStorage.getItem('notebookMarket') ?? '')
  const [show, setShow] = useState<'all' | 'linked' | 'unlinked'>('all')
  const [kind, setKind] = useState<ThoughtKind | ''>('')
  const [tag, setTag] = useState('')
  const [days, setDays] = useState(DAYS_PAGE)
  const [query, setQuery] = useState('')

  const trades = useMemo(() => all ?? [], [all])
  const planByDay = useMemo(() => new Map((plans ?? []).map((p) => [p.day, p])), [plans])
  const roots = useMemo(
    () => [...new Set([...(thoughts ?? []).map((t) => t.root), ...trades.map((t) => t.root), ...barRoots])].filter(Boolean).sort(),
    [thoughts, trades, barRoots],
  )
  const markets = useMemo(() => [...new Set(roots.map(marketOf))].sort(), [roots])
  // tags used in notes and day plans, most used first
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>()
    const texts = [...(thoughts ?? []).map((t) => t.text), ...(plans ?? []).flatMap((p) => [p.levels, p.news, p.notes, p.review])]
    for (const tx of texts) for (const t of hashtags(tx ?? '')) m.set(t, (m.get(t) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [thoughts, plans])

  const filtering = !!(query.trim() || tag || kind || show !== 'all')
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^#/, '')
    return (thoughts ?? []).filter((th) => {
      if (market && marketOf(th.root) !== market) return false
      if (kind && th.kind !== kind) return false
      if (tag && !hashtags(th.text).includes(tag)) return false
      if (q && !th.text.toLowerCase().includes(q)) return false
      if (show === 'all') return true
      const linked = tradesForThought(th, trades).length > 0
      return show === 'linked' ? linked : !linked
    })
  }, [thoughts, trades, market, show, query, tag, kind])

  // plans that match the search too (by text and tag)
  const matchingPlans = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^#/, '')
    return (plans ?? []).filter((p) => {
      if (kind || show !== 'all') return false
      const text = [p.levels, p.news, p.notes, p.review].filter(Boolean).join('\n')
      if (tag && !hashtags(text).includes(tag)) return false
      if (q && !text.toLowerCase().includes(q)) return false
      return true
    })
  }, [plans, query, tag, kind, show])

  const today = dayKey(Date.now())
  // days with notes or a plan, newest first; today's plan has its own card at the top
  const byDay = useMemo(() => {
    const m = new Map<string, Thought[]>()
    for (const th of filtered) {
      const k = dayKey(th.time)
      m.set(k, [...(m.get(k) ?? []), th])
    }
    for (const p of matchingPlans) if (!m.has(p.day) && (filtering || p.day !== today)) m.set(p.day, [])
    return [...m.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1))
  }, [filtered, matchingPlans, filtering, today])

  const tradesOn = (key: string) => trades.filter((t) => dayKey(t.entryTime) === key)
  const rowsFor = (key: string, list: Thought[]): Row[] => {
    const mk = new Set(list.map((th) => marketOf(th.root)))
    const dayTrades = tradesOn(key).filter((t) => mk.has(marketOf(t.root))).sort((a, b) => a.entryTime - b.entryTime)
    // the same trade copied to several accounts is shown once
    const tradeRows: Row[] = []
    for (const t of dayTrades) {
      const prev = tradeRows[tradeRows.length - 1]
      if (prev?.kind === 'trade' && prev.t.root === t.root && prev.t.side === t.side && Math.abs(prev.t.entryTime - t.entryTime) < 5000) prev.copies++
      else tradeRows.push({ kind: 'trade', time: t.entryTime, t, copies: 0 })
    }
    return [...list.map((th): Row => ({ kind: 'thought', time: th.time, th })), ...tradeRows].sort((a, b) => a.time - b.time)
  }

  const openHere = open.filter((p) => !market || marketOf(p.root) === market)
  const total = (thoughts ?? []).length
  const pickTag = (t: string) => {
    setTag(t)
    setView('notes')
    setDays(DAYS_PAGE)
  }

  if (thoughts === undefined || all === undefined || plans === undefined) return null
  return (
    <div className="notebook">
      <div className="toolbar">
        <div className="segmented">
          <button className={view === 'notes' ? 'active' : ''} onClick={() => setView('notes')}>📝 Wpisy</button>
          <button className={view === 'stats' ? 'active' : ''} onClick={() => setView('stats')}>📊 Statystyki</button>
        </div>
      </div>

      {view === 'stats' && <NotebookStats trades={trades} thoughts={thoughts} plans={plans} onTag={pickTag} />}

      {view === 'notes' && (
        <>
          <section className="panel">
            <h3 className="day-title">Dziś, {dayTitle(today)}</h3>
            <DayPlanCard key={today} day={today} plan={planByDay.get(today)} trades={tradesOn(today)} today />
          </section>

          <section className="panel">
            <h3>📝 Co widzisz i co myślisz</h3>
            <p className="muted small">
              Pisz na bieżąco, gdy obserwujesz rynek i rozważasz pozycję. Wpisy na ten sam rynek (MNQ = NQ) od poprzedniego trade'u do wyjścia z kolejnego
              same łączą się z trade'em, który z nich wyniknął. Przy „Rezygnuję” zaznacz kierunek, wejście, SL i TP: dziennik sprawdzi na świecach, czy setup by zarobił.
            </p>
            {openHere.length > 0 && (
              <div className="notice">
                Otwarta pozycja: {openHere.map((p) => `${p.symbol} ${p.side === 'long' ? 'Long' : 'Short'} ×${p.qty}`).join(', ')}. Wpisy na ten rynek trafią do niej po zamknięciu.
              </div>
            )}
            <ThoughtComposer roots={roots} onAdded={(r) => market && !sameMarket(r, market) && setMarket('')} />
          </section>

          <div className="toolbar">
            <select value={market} onChange={(e) => { setMarket(e.target.value); localStorage.setItem('notebookMarket', e.target.value) }}>
              <option value="">Wszystkie rynki</option>
              {markets.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <select value={kind} onChange={(e) => setKind(e.target.value as ThoughtKind | '')}>
              <option value="">Każdy typ</option>
              {THOUGHT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.emoji} {k.label}</option>)}
            </select>
            <div className="segmented">
              {([['all', 'Wszystkie'], ['linked', 'Z trade\'em'], ['unlinked', 'Bez trade\'u']] as const).map(([id, label]) => (
                <button key={id} className={show === id ? 'active' : ''} onClick={() => setShow(id)}>{label}</button>
              ))}
            </div>
            <input placeholder="Szukaj w notatkach i planach…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <span className="summary">{filtered.length} z {total} wpisów</span>
          </div>
          {tagCounts.length > 0 && (
            <div className="tag-bar">
              {tag && <button className="small" onClick={() => setTag('')}>× wszystkie tagi</button>}
              {tagCounts.slice(0, 30).map(([t, n]) => (
                <button key={t} className={`hashtag ${tag === t ? 'on' : ''}`} onClick={() => setTag(tag === t ? '' : t)}>
                  #{t} <span className="muted">{n}</span>
                </button>
              ))}
            </div>
          )}

          {!byDay.length && <p className="muted">{total ? 'Brak wpisów dla tych filtrów.' : 'Nie ma jeszcze wpisów. Zacznij od tego, co teraz widzisz na wykresie.'}</p>}
          {byDay.slice(0, days).map(([key, list]) => (
            <section key={key} className="panel day-log">
              <h3 className="day-title">{dayTitle(key)}</h3>
              {key !== today && <PastPlan day={key} plan={planByDay.get(key)} trades={tradesOn(key)} />}
              <div className="timeline">
                {rowsFor(key, list).map((r) =>
                  r.kind === 'thought' ? (
                    <ThoughtItem key={r.th.id} th={r.th} trades={trades} go={go} onTag={pickTag} />
                  ) : (
                    <TradeRow key={r.t.id} t={r.t} copies={r.copies} go={go} />
                  ),
                )}
              </div>
            </section>
          ))}
          {byDay.length > days && <button onClick={() => setDays(days + DAYS_PAGE)}>Pokaż starsze dni</button>}
        </>
      )}
    </div>
  )
}

/** A past day's plan, folded; days with trades but no plan get a link to add one. */
function PastPlan({ day, plan, trades }: { day: string; plan?: DayPlan; trades: Trade[] }) {
  if (!plan && !trades.length) return null
  return <DayPlanCard key={day} day={day} plan={plan} trades={trades} />
}

function TradeRow({ t, copies, go }: { t: Trade; copies: number; go: (h: string) => void }) {
  const p = net(t)
  const long = t.side === 'long'
  return (
    <button className={`timeline-trade ${p >= 0 ? 'win' : 'loss'}`} onClick={() => go(`trade/${encodeURIComponent(t.id)}`)}>
      <span className="thought-time">{hm(t.entryTime)}</span>
      <span className={long ? 'pos' : 'neg'}>{long ? '▲ Long' : '▼ Short'}</span>
      <b>{t.symbol}</b> ×{t.qty} @ {t.entryPrice.toFixed(2)}
      <span className="muted">→ wyjście {hm(t.exitTime)} @ {t.exitPrice.toFixed(2)}</span>
      <span className={p > 0 ? 'pos' : p < 0 ? 'neg' : ''}>{usd(p)}</span>
      {copies > 0 && <span className="muted small">+{copies} {copies === 1 ? 'konto' : 'konta'}</span>}
      <span className="muted">›</span>
    </button>
  )
}
