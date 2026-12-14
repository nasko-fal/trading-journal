import { useMemo, useState } from 'react'
import { db, setSetting } from '../lib/db'
import { useInsights, useRules, useSetting, useStatsBasis, useStrategy, useTrades, useWellbeing } from '../lib/hooks'
import { useUnsaved } from '../lib/unsaved'
import { SaveBar } from './Draft'
import { pct, usd, type Stats, type StatsBasis } from '../lib/stats'
import { marketOf } from '../lib/thoughts'
import { CATEGORIES, seedStrategy, type StrategyDoc } from '../lib/playbook'
import {
  INSIGHT_CATEGORIES, INSIGHT_RATINGS, INSIGHT_STATUS, MIN_TRADES, REMIND_OPTIONS, STATUS_ORDER, WEEKDAYS, WELLBEING_FIELDS,
  categoryOf, describeFilter, dueInsights, filterIsEmpty, guessFilter, hasStatus, newInsightId, promoteInsight, remindIn,
  reviewInsight, shortName, today, verifyInsight, type Verification,
} from '../lib/insights'
import type {
  Insight, InsightCategory, InsightFilter, InsightRating, InsightReview, InsightStatus, Trade, Wellbeing, WellbeingField,
} from '../lib/types'
import { WellbeingStats } from './WellbeingStats'

const fmtDay = (day: string) => new Date(day + 'T12:00:00').toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' })
const fmtShort = (ms: number) => new Date(ms).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' })
const monthTitle = (day: string) => new Date(day + 'T12:00:00').toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })
const cls = (n: number) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '')
const HOLDS: Record<InsightReview['holds'], string> = { yes: 'nadal aktualne', no: 'już nie', unsure: 'nie wiem' }

/** Reads the stored entry first, so two quick clicks don't overwrite each other. */
const patchInsight = (id: string, patch: Partial<Insight>) =>
  db.transaction('rw', db.insights, async () => {
    const prev = await db.insights.get(id)
    if (prev) await db.insights.put({ ...prev, ...patch, updatedAt: Date.now() })
  })

const saveWellbeing = (day: string, patch: Partial<Wellbeing>) =>
  db.transaction('rw', db.wellbeing, async () => {
    const prev = await db.wellbeing.get(day)
    await db.wellbeing.put({ ...(prev ?? { day }), ...patch, day, updatedAt: Date.now() })
  })

type Ctx = { trades: Trade[]; wellbeing: Wellbeing[]; basis: StatsBasis }

/**
 * Spostrzeżenia: emotions, ideas, observations, mistakes and rules to test, each with a date and a rating.
 * Entries can be checked against the trades, come back as reminders, and once confirmed go into the strategy.
 */
export function InsightsPage() {
  const insights = useInsights()
  const wellbeing = useWellbeing()
  const all = useTrades()
  const [basis] = useStatsBasis()
  const [view, setView] = useState<'entries' | 'wellbeing'>(() => (localStorage.getItem('insightsView') as 'entries') || 'entries')
  const [category, setCategory] = useState<InsightCategory | ''>('')
  const [rating, setRating] = useState<InsightRating | ''>('')
  const [status, setStatus] = useState<InsightStatus | ''>('')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(40)
  const trades = useMemo(() => all ?? [], [all])
  const ctx: Ctx = { trades, wellbeing: wellbeing ?? [], basis }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (insights ?? []).filter(
      (i) => (!category || i.category === category) && (!rating || i.rating === rating) && (!status || i.status === status) && (!q || i.text.toLowerCase().includes(q)),
    )
  }, [insights, category, rating, status, query])
  const due = useMemo(() => dueInsights(insights ?? []), [insights])
  const byMonth = useMemo(() => {
    const m = new Map<string, Insight[]>()
    for (const i of filtered.slice(0, limit)) {
      const k = i.day.slice(0, 7)
      m.set(k, [...(m.get(k) ?? []), i])
    }
    return [...m.entries()]
  }, [filtered, limit])

  if (insights === undefined || wellbeing === undefined || all === undefined) return null
  const pick = (v: typeof view) => {
    setView(v)
    localStorage.setItem('insightsView', v)
  }
  const counts = Object.fromEntries(INSIGHT_CATEGORIES.map((c) => [c.id, insights.filter((i) => i.category === c.id).length]))

  return (
    <div className="insights">
      <div className="toolbar">
        <div className="segmented">
          <button className={view === 'entries' ? 'active' : ''} onClick={() => pick('entries')}>📝 Wpisy</button>
          <button className={view === 'wellbeing' ? 'active' : ''} onClick={() => pick('wellbeing')}>🙂 Samopoczucie a wynik</button>
        </div>
      </div>

      {view === 'wellbeing' && <WellbeingStats wellbeing={wellbeing} trades={trades} />}

      {view === 'entries' && (
        <>
          {due.length > 0 && (
            <section className="panel reminders">
              <h3>🔔 Czas wrócić do {due.length === 1 ? 'tego wpisu' : `tych wpisów (${due.length})`}</h3>
              <p className="muted small">Minęło trochę czasu. Czy to nadal prawda? Odpowiedź zostaje w historii wpisu.</p>
              {due.map((i) => <ReminderItem key={i.id} i={i} ctx={ctx} />)}
            </section>
          )}

          <div className="insights-top">
            <section className="panel">
              <h3>✍️ Nowy wpis</h3>
              <Composer />
            </section>
            <section className="panel">
              <WellbeingCard wellbeing={wellbeing} />
            </section>
          </div>

          <div className="toolbar">
            <div className="segmented wrap">
              <button className={category === '' ? 'active' : ''} onClick={() => setCategory('')}>Wszystkie ({insights.length})</button>
              {INSIGHT_CATEGORIES.map((c) => (
                <button key={c.id} className={category === c.id ? 'active' : ''} title={c.hint} onClick={() => setCategory(category === c.id ? '' : c.id)}>
                  {c.emoji} {c.label} ({counts[c.id]})
                </button>
              ))}
            </div>
            <select value={rating} onChange={(e) => setRating(e.target.value as InsightRating | '')}>
              <option value="">Każda ocena</option>
              {INSIGHT_RATINGS.map((r) => <option key={r.id} value={r.id}>{r.emoji} {r.label}</option>)}
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value as InsightStatus | '')}>
              <option value="">Każdy status</option>
              {STATUS_ORDER.map((s) => <option key={s} value={s}>{INSIGHT_STATUS[s].label}</option>)}
            </select>
            <input placeholder="Szukaj…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <span className="summary">{filtered.length} z {insights.length}</span>
          </div>

          {!filtered.length && (
            <p className="muted">
              {insights.length ? 'Brak wpisów dla tych filtrów.' : 'Nie ma jeszcze wpisów. Zapisz pierwsze spostrzeżenie, np. „Lepiej się czuję w pozycjach z SL do 100 USD”.'}
            </p>
          )}
          {byMonth.map(([month, list]) => (
            <section key={month} className="insight-month">
              <h3 className="day-title">{monthTitle(list[0].day)}</h3>
              {list.map((i) => <InsightItem key={i.id} i={i} ctx={ctx} />)}
            </section>
          ))}
          {filtered.length > limit && <button onClick={() => setLimit(limit + 40)}>Pokaż starsze</button>}
        </>
      )}
    </div>
  )
}

// ---------- New entry ----------

function Chips<T extends string>({ items, value, onChange }: { items: { id: T; label: string; emoji: string; hint?: string }[]; value?: T; onChange: (v: T) => void }) {
  return (
    <div className="kind-chips">
      {items.map((c) => (
        <button key={c.id} type="button" title={c.hint} className={value === c.id ? 'chip on' : 'chip'} onClick={() => onChange(c.id)}>
          {c.emoji} {c.label}
        </button>
      ))}
    </div>
  )
}

function RatingButtons({ value, onChange }: { value: InsightRating; onChange: (r: InsightRating) => void }) {
  return (
    <div className="segmented rating">
      {INSIGHT_RATINGS.map((r) => (
        <button key={r.id} className={value === r.id ? `active ${r.id}` : ''} title={r.label} onClick={() => onChange(r.id)}>
          {r.emoji} {r.label}
        </button>
      ))}
    </div>
  )
}

function Composer() {
  const [day, setDay] = useState(today)
  const [text, setText] = useState('')
  const [category, setCategory] = useState<InsightCategory>('observation')
  const [rating, setRating] = useState<InsightRating>('neutral')
  const [remind, setRemind] = useState(14)
  const [saved, setSaved] = useState(false)
  useUnsaved(!!text.trim())
  const save = async () => {
    if (!text.trim()) return
    const guess = guessFilter(text)
    const now = Date.now()
    await db.insights.add({
      id: newInsightId(), day: day || today(), createdAt: now, text: text.trim(), category, rating,
      status: hasStatus(category) ? 'todo' : undefined,
      filter: filterIsEmpty(guess) ? undefined : guess,
      remindAt: remindIn(remind, now), updatedAt: now,
    })
    setText('')
    setSaved(true)
  }
  return (
    <div className="composer" onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save() }}>
      <Chips items={INSIGHT_CATEGORIES} value={category} onChange={setCategory} />
      <textarea
        rows={3}
        value={text}
        placeholder={categoryOf(category).id === 'emotion' ? 'Jak się czujesz, co Tobą kieruje?' : 'Np. Lepiej się czuję w pozycjach, gdzie SL jest wąski, na 100 USD'}
        onChange={(e) => { setText(e.target.value); setSaved(false) }}
      />
      <div className="composer-row">
        <RatingButtons value={rating} onChange={setRating} />
        <label className="muted small">Data <input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <label className="muted small">
          🔔 <select value={remind} onChange={(e) => setRemind(Number(e.target.value))}>
            {REMIND_OPTIONS.map((o) => <option key={o.days} value={o.days}>{o.label}</option>)}
          </select>
        </label>
        <button className="primary" disabled={!text.trim()} onClick={() => void save()}>Zapisz</button>
      </div>
      {saved && !text && <span className="pos small">✓ Zapisane. Wpis z liczbami (np. „SL 100 USD”) od razu sprawdzam na Twoich trade'ach.</span>}
    </div>
  )
}

// ---------- Daily wellbeing ----------

function Scale({ value, onChange, low, high }: { value?: number; onChange: (v?: number) => void; low: string; high: string }) {
  return (
    <div className="scale" title={`1 = ${low}, 5 = ${high}`}>
      {[1, 2, 3, 4, 5].map((v) => (
        <button key={v} className={value === v ? `on v${v}` : ''} onClick={() => onChange(value === v ? undefined : v)}>{v}</button>
      ))}
    </div>
  )
}

function WellbeingCard({ wellbeing }: { wellbeing: Wellbeing[] }) {
  const [day, setDay] = useState(today)
  const w = wellbeing.find((x) => x.day === day)
  return (
    <>
      <h3>
        🙂 Jak się {day === today() ? 'dziś' : 'wtedy'} czujesz
        <input type="date" className="push small" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} />
      </h3>
      <div className="wellbeing-grid">
        {WELLBEING_FIELDS.map((f) => (
          <div key={f.id} className="wellbeing-row">
            <span>{f.emoji} {f.label}</span>
            <span className="muted small">{f.low}</span>
            <Scale value={w?.[f.id]} low={f.low} high={f.high} onChange={(v) => void saveWellbeing(day, { [f.id]: v })} />
            <span className="muted small">{f.high}</span>
          </div>
        ))}
      </div>
      <p className="muted small">Kliknięcie zapisuje od razu. W „Samopoczucie a wynik” zobaczysz, jak to się ma do P&amp;L dnia.</p>
    </>
  )
}

// ---------- One entry ----------

function InsightItem({ i, ctx }: { i: Insight; ctx: Ctx }) {
  const [editing, setEditing] = useState(false)
  const [checking, setChecking] = useState(false)
  const [promoting, setPromoting] = useState(false)
  const c = categoryOf(i.category)
  const v = useMemo(() => verifyInsight(i, ctx.trades, ctx.wellbeing, ctx.basis), [i, ctx.trades, ctx.wellbeing, ctx.basis])
  const patch = (p: Partial<Insight>) => void patchInsight(i.id, p)
  const remove = () => window.confirm('Usunąć ten wpis?') && patch({ deleted: true, remindAt: undefined })

  return (
    <div className={`insight rating-${i.rating} ${i.status ?? ''}`}>
      <div className="thought-head">
        <span className="thought-time">{fmtDay(i.day)}</span>
        <select className="small" value={i.category} onChange={(e) => {
          const cat = e.target.value as InsightCategory
          patch({ category: cat, status: hasStatus(cat) ? i.status ?? 'todo' : i.status })
        }}>
          {INSIGHT_CATEGORIES.map((x) => <option key={x.id} value={x.id}>{x.emoji} {x.label}</option>)}
        </select>
        <RatingButtons value={i.rating} onChange={(rating) => patch({ rating })} />
        {(hasStatus(i.category) || i.status) && (
          <select className={`small status-${i.status ?? 'todo'}`} value={i.status ?? 'todo'} title={INSIGHT_STATUS[i.status ?? 'todo'].hint} onChange={(e) => patch({ status: e.target.value as InsightStatus })}>
            {STATUS_ORDER.map((s) => <option key={s} value={s}>{INSIGHT_STATUS[s].label}</option>)}
          </select>
        )}
        <ReminderSelect i={i} />
        <div className="thought-actions">
          <button className="icon" title="Edytuj tekst i datę" onClick={() => setEditing(true)}>✏️</button>
          <button className="icon" title="Sprawdź na danych" onClick={() => setChecking(!checking)}>📊</button>
          <button className="icon" title="Usuń" onClick={remove}>🗑</button>
        </div>
      </div>
      {editing ? <EditText i={i} onDone={() => setEditing(false)} /> : <div className="thought-text">{c.emoji} {i.text}</div>}

      {v && !checking && <VerifySummary filter={i.filter!} v={v} onOpen={() => setChecking(true)} />}
      {checking && <FilterEditor i={i} ctx={ctx} onClose={() => setChecking(false)} />}

      {!!i.reviews?.length && (
        <div className="muted small review-history">
          Powroty do wpisu: {i.reviews.map((r) => `${fmtShort(r.at)} ${HOLDS[r.holds]}`).join(' · ')}
        </div>
      )}

      {i.promoted ? (
        <div className="small promoted">✓ W strategii{i.promoted.ruleId ? ' jako zasada zaznaczana przy trade\'ach' : ''} · <a href="#/strategies">Strategie →</a></div>
      ) : (
        i.status === 'confirmed' && !promoting && (
          <button className="small promote" onClick={() => setPromoting(true)}>➕ Dodaj do strategii jako zasadę</button>
        )
      )}
      {promoting && !i.promoted && <PromoteForm i={i} onDone={() => setPromoting(false)} />}
    </div>
  )
}

function ReminderSelect({ i }: { i: Insight }) {
  const label = i.remindAt ? `🔔 ${fmtShort(i.remindAt)}` : '🔕'
  return (
    <select
      className="small reminder-select"
      value=""
      title={i.remindAt ? `Przypomnienie ${fmtShort(i.remindAt)}` : 'Bez przypomnienia'}
      onChange={(e) => void patchInsight(i.id, { remindAt: remindIn(Number(e.target.value)) })}
    >
      <option value="" disabled hidden>{label}</option>
      {REMIND_OPTIONS.map((o) => <option key={o.days} value={o.days}>{o.label}</option>)}
    </select>
  )
}

function EditText({ i, onDone }: { i: Insight; onDone: () => void }) {
  const [text, setText] = useState(i.text)
  const [day, setDay] = useState(i.day)
  const dirty = text !== i.text || day !== i.day
  useUnsaved(dirty)
  const save = async () => {
    if (text.trim()) await patchInsight(i.id, { text: text.trim(), day: day || i.day })
    onDone()
  }
  return (
    <div className="composer" onKeyDown={(e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save()
      if (e.key === 'Escape') onDone()
    }}>
      <textarea rows={3} value={text} autoFocus onChange={(e) => setText(e.target.value)} />
      <label className="muted small">Data <input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
      {dirty ? <SaveBar onSave={() => void save()} onCancel={onDone} hint="Ctrl+Enter" /> : <button className="small" onClick={onDone}>Zamknij</button>}
    </div>
  )
}

// ---------- Checking against the data ----------

const VERDICT: Record<Verification['verdict'], (v: Verification) => string> = {
  better: () => 'Dane to potwierdzają: te trade\'y wychodzą lepiej niż reszta',
  worse: () => 'Dane mówią co innego: te trade\'y wychodzą gorzej niż reszta',
  same: () => 'Wynik podobny do reszty trade\'ów',
  few: (v) => `Za mało trade'ów na wniosek (pasuje ${v.match.count}, potrzeba min. ${MIN_TRADES} w każdej grupie)`,
}

function VerifySummary({ filter, v, onOpen }: { filter: InsightFilter; v: Verification; onOpen?: () => void }) {
  const Tag = onOpen ? 'button' : 'div'
  return (
    <Tag className={`verify-summary ${v.verdict}`} onClick={onOpen} title={onOpen ? 'Zmień warunki' : undefined}>
      📊 <b>{describeFilter(filter)}</b>
      <span>{v.match.count} tr., śr. <span className={cls(v.match.expectancy)}>{usd(v.match.expectancy)}</span></span>
      <span className="muted">vs reszta {v.rest.count} tr., śr. <span className={cls(v.rest.expectancy)}>{usd(v.rest.expectancy)}</span></span>
      <span className="verdict">{VERDICT[v.verdict](v)}</span>
    </Tag>
  )
}

function CompareTable({ v, basis }: { v: Verification; basis: StatsBasis }) {
  const row = (label: string, s: Stats) => {
    const sum = basis === 'gross' ? s.gross : s.net
    return (
      <tr>
        <td>{label}</td>
        <td>{s.count}</td>
        <td>{s.count ? pct(s.winRate) : '–'}</td>
        <td className={cls(sum)}>{usd(sum)}</td>
        <td className={cls(s.expectancy)}>{usd(s.expectancy)}</td>
        <td>{!s.count ? '–' : Number.isFinite(s.profitFactor) ? s.profitFactor.toFixed(2) : '∞'}</td>
        <td>{s.avgR !== undefined ? `${s.avgR.toFixed(2)}R` : '–'}</td>
      </tr>
    )
  }
  return (
    <table className="compare">
      <thead><tr><th></th><th>Trade'y</th><th>Win rate</th><th>Wynik</th><th>Średnio</th><th>Profit factor</th><th>Śr. R</th></tr></thead>
      <tbody>
        {row('Pasujące do wpisu', v.match)}
        {row('Pozostałe', v.rest)}
      </tbody>
    </table>
  )
}

const numOrUndef = (s: string) => {
  const n = parseFloat(s.replace(',', '.').replace(/\s/g, ''))
  return Number.isFinite(n) ? n : undefined
}
const toTime = (h?: number) => (h === undefined ? '' : `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`)
const fromTime = (s: string) => {
  if (!s) return undefined
  const [h, m] = s.split(':').map(Number)
  return h + (m || 0) / 60
}
/** Drops empty conditions so the stored filter stays clean. */
const clean = (f: InsightFilter): InsightFilter =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))) as InsightFilter

function FilterEditor({ i, ctx, onClose }: { i: Insight; ctx: Ctx; onClose: () => void }) {
  const initial = useMemo(() => (filterIsEmpty(i.filter) ? { ...guessFilter(i.text), sinceEntry: i.filter?.sinceEntry } : i.filter!), [i])
  const [f, setF] = useState<InsightFilter>(initial)
  const confirmations = useStrategy().confirmations
  const dirty = JSON.stringify(clean(f)) !== JSON.stringify(clean(i.filter ?? {}))
  useUnsaved(dirty)
  const set = (p: Partial<InsightFilter>) => setF(clean({ ...f, ...p }))
  const v = verifyInsight({ day: i.day, filter: f }, ctx.trades, ctx.wellbeing, ctx.basis)
  const markets = [...new Set(ctx.trades.map((t) => marketOf(t.root)))].sort()
  const tags = [...new Set(ctx.trades.flatMap((t) => t.tags ?? []))].sort()
  const withRisk = ctx.trades.filter((t) => t.riskUsd && t.riskUsd > 0).length
  const usesRisk = f.riskMax !== undefined || f.riskMin !== undefined
  const save = async () => {
    await patchInsight(i.id, { filter: filterIsEmpty(f) ? undefined : clean(f) })
    onClose()
  }
  const days = f.weekdays ?? []

  return (
    <div className="filter-editor">
      <div className="muted small">Które trade'y dotyczą tego wpisu? Porównam je z resztą. Puste pola nie są brane pod uwagę.</div>
      <div className="filter-grid">
        <label>SL (ryzyko) w USD
          <span><input className="num" placeholder="od" value={f.riskMin ?? ''} onChange={(e) => set({ riskMin: numOrUndef(e.target.value) })} />
            {' – '}<input className="num" placeholder="do" value={f.riskMax ?? ''} onChange={(e) => set({ riskMax: numOrUndef(e.target.value) })} /></span>
        </label>
        <label>Kierunek
          <div className="segmented">
            {([[undefined, 'Oba'], ['long', '▲ Long'], ['short', '▼ Short']] as const).map(([id, label]) => (
              <button key={label} className={f.side === id ? 'active' : ''} onClick={() => set({ side: id })}>{label}</button>
            ))}
          </div>
        </label>
        <label>Rynek
          <select value={f.market ?? ''} onChange={(e) => set({ market: e.target.value || undefined })}>
            <option value="">Wszystkie</option>
            {markets.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label>Godzina wejścia
          <span><input type="time" value={toTime(f.hourFrom)} onChange={(e) => set({ hourFrom: fromTime(e.target.value) })} />
            {' – '}<input type="time" value={toTime(f.hourTo)} onChange={(e) => set({ hourTo: fromTime(e.target.value) })} /></span>
        </label>
        <label>Dni tygodnia
          <div className="kind-chips">
            {WEEKDAYS.map((d, idx) => (
              <button key={d} className={days.includes(idx + 1) ? 'chip on' : 'chip'}
                onClick={() => set({ weekdays: days.includes(idx + 1) ? days.filter((x) => x !== idx + 1) : [...days, idx + 1].sort() })}>{d}</button>
            ))}
          </div>
        </label>
        <label>Maks. kontraktów
          <input className="num" value={f.qtyMax ?? ''} onChange={(e) => set({ qtyMax: numOrUndef(e.target.value) })} />
        </label>
        <label>Czas w pozycji (min)
          <span><input className="num" placeholder="od" value={f.holdMinMin ?? ''} onChange={(e) => set({ holdMinMin: numOrUndef(e.target.value) })} />
            {' – '}<input className="num" placeholder="do" value={f.holdMaxMin ?? ''} onChange={(e) => set({ holdMaxMin: numOrUndef(e.target.value) })} /></span>
        </label>
        {tags.length > 0 && (
          <label>Tag trade'u
            <select value={f.tag ?? ''} onChange={(e) => set({ tag: e.target.value || undefined })}>
              <option value="">Dowolny</option>
              {tags.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
        )}
        <label>Potwierdzenie
          <select value={f.confirmation ?? ''} onChange={(e) => set({ confirmation: e.target.value || undefined })}>
            <option value="">Dowolne</option>
            {confirmations.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Samopoczucie dnia
          <span>
            <select value={f.wellbeing?.field ?? ''} onChange={(e) => set({ wellbeing: e.target.value ? { field: e.target.value as WellbeingField, op: f.wellbeing?.op ?? 'gte', value: f.wellbeing?.value ?? 4 } : undefined })}>
              <option value="">Bez znaczenia</option>
              {WELLBEING_FIELDS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
            </select>
            {f.wellbeing && (
              <>
                <select value={f.wellbeing.op} onChange={(e) => set({ wellbeing: { ...f.wellbeing!, op: e.target.value as 'gte' | 'lte' } })}>
                  <option value="gte">≥</option>
                  <option value="lte">≤</option>
                </select>
                <select value={f.wellbeing.value} onChange={(e) => set({ wellbeing: { ...f.wellbeing!, value: Number(e.target.value) } })}>
                  {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </>
            )}
          </span>
        </label>
      </div>
      <label className="small">
        <input type="checkbox" checked={!!f.sinceEntry} onChange={(e) => set({ sinceEntry: e.target.checked || undefined })} /> Tylko trade'y od daty wpisu ({fmtDay(i.day)}), np. od kiedy to testuję
      </label>
      {usesRisk && (
        <div className={`small ${withRisk < ctx.trades.length / 2 ? 'warn-text' : 'muted'}`}>
          SL w USD jest wpisany przy {withRisk} z {ctx.trades.length} trade'ów (pole „Ryzyko” w szczegółach trade'u). Trade'y bez niego są pomijane.
        </div>
      )}
      {v ? (
        <>
          <CompareTable v={v} basis={ctx.basis} />
          <div className={`verdict-line ${v.verdict}`}>{VERDICT[v.verdict](v)}{v.unknown > 0 && <span className="muted"> · pominięte bez danych: {v.unknown}</span>}</div>
        </>
      ) : (
        <p className="muted small">Ustaw przynajmniej jeden warunek.</p>
      )}
      <div className="save-bar">
        {dirty && <span className="unsaved-dot">● niezapisane warunki</span>}
        <button className="primary small" disabled={!dirty} onClick={() => void save()}>Zapisz warunki</button>
        <button className="small" onClick={onClose}>{dirty ? 'Anuluj' : 'Zamknij'}</button>
        {i.filter && <button className="small danger" onClick={() => void patchInsight(i.id, { filter: undefined }).then(onClose)}>Usuń warunki</button>}
      </div>
    </div>
  )
}

// ---------- Reminders ----------

function ReminderItem({ i, ctx }: { i: Insight; ctx: Ctx }) {
  const [next, setNext] = useState(30)
  const v = useMemo(() => verifyInsight(i, ctx.trades, ctx.wellbeing, ctx.basis), [i, ctx.trades, ctx.wellbeing, ctx.basis])
  const answer = (holds: InsightReview['holds']) => {
    const p = reviewInsight(i, holds, holds === 'no' ? 0 : next)
    // an idea that no longer holds is rejected; one that still holds after testing stays for the user to confirm
    if (holds === 'no' && hasStatus(i.category) && i.status !== 'confirmed') p.status = 'rejected'
    void patchInsight(i.id, p)
  }
  return (
    <div className="reminder">
      <div className="thought-head">
        <span className="thought-time">{fmtDay(i.day)}</span>
        <span>{categoryOf(i.category).emoji} {categoryOf(i.category).label}</span>
        <span className="muted small">{INSIGHT_RATINGS.find((r) => r.id === i.rating)?.label}</span>
        {i.status && <span className="badge">{INSIGHT_STATUS[i.status].label}</span>}
      </div>
      <div className="thought-text">{i.text}</div>
      {v && <VerifySummary filter={i.filter!} v={v} />}
      <div className="reminder-actions">
        <span className="small">Nadal aktualne?</span>
        <button className="small yes" onClick={() => answer('yes')}>✓ Tak</button>
        <button className="small no" onClick={() => answer('no')} title="Wpis zostaje, bez kolejnego przypomnienia">✕ Już nie</button>
        <button className="small" onClick={() => answer('unsure')}>? Nie wiem</button>
        <label className="muted small">
          potem <select className="small" value={next} onChange={(e) => setNext(Number(e.target.value))}>
            {REMIND_OPTIONS.map((o) => <option key={o.days} value={o.days}>{o.label.toLowerCase()}</option>)}
          </select>
        </label>
        <button className="small push" onClick={() => void patchInsight(i.id, { remindAt: remindIn(3) })}>Odłóż o 3 dni</button>
      </div>
    </div>
  )
}

// ---------- Confirmed insight → strategy ----------

function PromoteForm({ i, onDone }: { i: Insight; onDone: () => void }) {
  const stored = useSetting<StrategyDoc[] | null>('playbook', null)
  const docs = useMemo(() => stored ?? [seedStrategy()], [stored])
  const rules = useRules()
  const [strategyId, setStrategyId] = useState('')
  const doc = docs.find((d) => d.id === strategyId) ?? docs[0]
  const cats = [...new Set([...CATEGORIES, ...doc.elements.map((e) => e.category)])]
  const [category, setCategory] = useState<string>(i.category === 'mistake' || i.category === 'emotion' ? 'Dyscyplina' : 'Ryzyko i prowadzenie pozycji')
  const [name, setName] = useState(() => shortName(i.text))
  const [asRule, setAsRule] = useState(true)
  useUnsaved(true)
  const save = async () => {
    const p = promoteInsight(i, docs, { strategyId: doc.id, category, name, asRule, rules })
    if (p.rule && rules.some((r) => r.id === p.rule!.id)) {
      p.rule.id = `ins-${newInsightId().slice(0, 8)}`
      p.element.link = { kind: 'rule', id: p.rule.id }
    }
    await setSetting('playbook', p.docs)
    if (p.rule) await db.rules.add(p.rule)
    await patchInsight(i.id, { promoted: { strategyId: doc.id, elementId: p.element.id, ruleId: p.rule?.id, at: Date.now() } })
    onDone()
  }
  return (
    <div className="promote-form">
      <b>➕ Do strategii</b>
      <div className="filter-grid">
        <label>Nazwa zasady<input className="wide" value={name} onChange={(e) => setName(e.target.value)} /></label>
        {docs.length > 1 && (
          <label>Strategia
            <select value={doc.id} onChange={(e) => setStrategyId(e.target.value)}>
              {docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
        )}
        <label>Kategoria
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {cats.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <label className="small">
        <input type="checkbox" checked={asRule} onChange={(e) => setAsRule(e.target.checked)} /> Dodaj też jako twardą zasadę (Tak/Nie przy każdym trade), żeby widzieć, jak często jej pilnuję
      </label>
      <div className="save-bar">
        <button className="primary small" disabled={!name.trim()} onClick={() => void save()}>Dodaj do „{doc.name}”</button>
        <button className="small" onClick={onDone}>Anuluj</button>
      </div>
    </div>
  )
}
