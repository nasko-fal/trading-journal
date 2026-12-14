import { useState } from 'react'
import { useUnsaved } from '../lib/unsaved'
import { SaveBar } from './Draft'
import { db } from '../lib/db'
import { net, usd } from '../lib/stats'
import type { DayPlan, Trade } from '../lib/types'

const BIAS = [
  ['long', '▲ Long'],
  ['short', '▼ Short'],
  ['neutral', '↔ Neutralnie'],
] as const
const FOLLOWED = [
  ['yes', 'Tak'],
  ['partly', 'Częściowo'],
  ['no', 'Nie'],
] as const
const FOLLOWED_LABEL = { yes: 'plan zrealizowany', partly: 'plan częściowo', no: 'plan nie wyszedł' } as const

/** Reads the stored plan first, so two quick changes (a field's blur and a click) don't overwrite each other. */
const savePlan = (day: string, patch: Partial<DayPlan>) =>
  db.transaction('rw', db.dayPlans, async () => {
    const prev = await db.dayPlans.get(day)
    await db.dayPlans.put({ ...(prev ?? { day }), ...patch, day, updatedAt: Date.now() })
  })

type Draft = { bias?: DayPlan['bias']; levels: string; news: string; maxLoss: string; notes: string; review: string; followed?: DayPlan['followed'] }
const toDraft = (p?: DayPlan): Draft => ({
  bias: p?.bias, levels: p?.levels ?? '', news: p?.news ?? '', maxLoss: p?.maxLoss?.toString() ?? '', notes: p?.notes ?? '', review: p?.review ?? '', followed: p?.followed,
})
const fromDraft = (d: Draft): Partial<DayPlan> => {
  const n = parseFloat(d.maxLoss.replace(',', '.').replace(/\s/g, ''))
  const t = (v: string) => v.trim() || undefined
  return { bias: d.bias, levels: t(d.levels), news: t(d.news), maxLoss: isNaN(n) || n <= 0 ? undefined : n, notes: t(d.notes), review: t(d.review), followed: d.followed }
}
const same = (a: Draft, b: Draft) => JSON.stringify(fromDraft(a)) === JSON.stringify(fromDraft(b))

/**
 * Plan for the day before the session (bias, levels, news, max loss) and the evening review.
 * Changes are a draft until Zapisz plan. Past days with a plan open folded; today's plan opens ready to write.
 */
export function DayPlanCard({ day, plan, trades, today }: { day: string; plan?: DayPlan; trades: Trade[]; today?: boolean }) {
  const [open, setOpen] = useState(!!today)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saved, setSaved] = useState(false)
  const d = draft ?? toDraft(plan)
  const dirty = draft !== null && !same(draft, toDraft(plan))
  useUnsaved(dirty)
  const set = (patch: Partial<Draft>) => {
    setDraft({ ...d, ...patch })
    setSaved(false)
  }
  const save = async () => {
    await savePlan(day, fromDraft(d))
    setDraft(null)
    setSaved(true)
  }
  const cancel = () => setDraft(null)
  const pnl = trades.reduce((s, t) => s + net(t), 0)
  const over = !!plan?.maxLoss && pnl < -plan.maxLoss

  if (!open)
    return (
      <div className="day-plan folded" onClick={() => setOpen(true)} title="Kliknij, żeby otworzyć plan dnia">
        <b>📋 Plan dnia</b>
        {plan?.bias && <span className={plan.bias === 'long' ? 'pos' : plan.bias === 'short' ? 'neg' : 'muted'}>{BIAS.find((b) => b[0] === plan.bias)![1]}</span>}
        {plan?.levels && <span className="muted clip">Poziomy: {plan.levels}</span>}
        {plan?.maxLoss ? <span className={over ? 'neg' : 'muted'}>maks. strata {usd(plan.maxLoss)}{over ? ' · przekroczona!' : ''}</span> : null}
        {plan?.followed && <span className={`badge ${plan.followed === 'yes' ? 'ok' : plan.followed === 'no' ? 'broken' : 'unreviewed'}`}>{FOLLOWED_LABEL[plan.followed]}</span>}
        {!plan && <span className="muted">brak planu, kliknij, żeby dopisać</span>}
      </div>
    )

  return (
    <div className={`day-plan ${dirty ? 'dirty' : ''}`} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && dirty) void save() }}>
      <div className="day-plan-head">
        <b>📋 Plan dnia{today ? ' (przed sesją)' : ''}</b>
        <div className="segmented">
          {BIAS.map(([id, label]) => (
            <button key={id} className={d.bias === id ? 'active' : ''} onClick={() => set({ bias: d.bias === id ? undefined : id })}>{label}</button>
          ))}
        </div>
        <label className="muted small">
          Maks. strata dnia (USD) <input className="num" inputMode="decimal" value={d.maxLoss} onChange={(e) => set({ maxLoss: e.target.value })} />
        </label>
        {!today && <button className="small push" disabled={dirty} title={dirty ? 'Najpierw zapisz albo anuluj zmiany' : undefined} onClick={() => setOpen(false)}>Zwiń</button>}
      </div>
      <div className="day-plan-grid">
        <Field label="Kluczowe poziomy i strefy" value={d.levels} placeholder="np. PDH 21 640, VWAP, strefa popytu 21 480-21 500" onChange={(v) => set({ levels: v })} />
        <Field label="Newsy i wydarzenia" value={d.news} placeholder="np. 14:30 CPI, 20:00 FOMC: nie handluję 15 min przed i po" onChange={(v) => set({ news: v })} />
        <Field label="Scenariusze i na co uważać" value={d.notes} placeholder="Jeśli otwarcie nad VWAP: szukam longa przy retestcie… #otwarcie" onChange={(v) => set({ notes: v })} />
      </div>
      <div className="day-plan-review">
        <b>🌙 Wieczorem</b>
        {trades.length > 0 && (
          <span className="muted small">
            Wynik dnia: <span className={pnl > 0 ? 'pos' : pnl < 0 ? 'neg' : ''}>{usd(pnl)}</span> z {trades.length} trade'ów
            {over && <span className="neg"> · przekroczona maks. strata</span>}
          </span>
        )}
        <span className="muted small">Trzymałem się planu?</span>
        <div className="segmented">
          {FOLLOWED.map(([id, label]) => (
            <button key={id} className={d.followed === id ? 'active' : ''} onClick={() => set({ followed: d.followed === id ? undefined : id })}>{label}</button>
          ))}
        </div>
      </div>
      <Field value={d.review} placeholder="Podsumowanie: co poszło zgodnie z planem, co nie, czego się nauczyłem" onChange={(v) => set({ review: v })} />
      {dirty ? (
        <SaveBar label="Zapisz plan" onSave={() => void save()} onCancel={cancel} hint="Ctrl+Enter" />
      ) : (
        saved && <div className="save-bar"><span className="pos small">✓ Plan zapisany</span></div>
      )}
    </div>
  )
}

function Field({ label, value, placeholder, onChange }: { label?: string; value: string; placeholder?: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      {label && <span className="muted small">{label}</span>}
      <textarea rows={2} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}
