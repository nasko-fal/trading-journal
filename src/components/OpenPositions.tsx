import type { ClipboardEvent as ReactClipboardEvent } from 'react'
import { useRules, useSetting } from '../lib/hooks'
import { savePendingReview, type PendingReview } from '../lib/folderSync'
import type { OpenPosition } from '../lib/parse/fills'
import { describeExecutions } from '../lib/executions'
import { DraftInput } from './Draft'
import { getSetting } from '../lib/db'
import { pastedImages } from '../lib/images'
import { usePasteAnywhere } from './PasteZone'
import { ImageStrip } from './Thoughts'

/** Adds pasted screenshots to an open position; they move to the trade when it closes. */
async function addPendingImages(key: string, e: ClipboardEvent | ReactClipboardEvent) {
  const added = await pastedImages(e)
  if (!added.length) return
  const cur = (await getSetting<Record<string, PendingReview>>('pendingReviews', {}))[key] ?? { rules: {} }
  await savePendingReview(key, { ...cur, images: [...(cur.images ?? []), ...added] })
}

/** Live card for each open position: tick the rules at entry, they're attached to the trade when it closes. */
export function OpenPositions() {
  const open = useSetting<OpenPosition[]>('openPositions', [])
  const pending = useSetting<Record<string, PendingReview>>('pendingReviews', {})
  const rules = useRules().filter((r) => r.active)
  // with one open position Ctrl+V anywhere goes to it; with more, into the card's paste field
  usePasteAnywhere((e) => void addPendingImages(open[0].key, e), open.length === 1)
  if (!open.length) return null
  return (
    <div className="open-positions">
      {open.map((p) => {
        const review = pending[p.key] ?? { rules: {} }
        const set = (id: string, v: boolean) => {
          const r = { ...review.rules }
          if (r[id] === v) delete r[id]
          else r[id] = v
          savePendingReview(p.key, { ...review, rules: r })
        }
        const done = rules.every((r) => review.rules[r.id] !== undefined)
        return (
          <section key={p.key} className={`panel open-card ${done ? 'done' : ''}`}>
            <div className="open-head">
              <span className="live-dot" />
              <b>Otwarta pozycja</b>
              <span>
                {p.symbol} <span className={p.side === 'long' ? 'pos' : 'neg'}>{p.side === 'long' ? 'Long' : 'Short'}</span> ×{p.qty} @ {p.avgPrice.toFixed(2)}
              </span>
              <span className="muted">od {new Date(p.entryTime).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })} · {p.account}</span>
              {done && <span className="badge ok">ocenione ✔</span>}
            </div>
            {(p.executions?.length ?? 0) > 1 && (
              <div className="muted small">
                {describeExecutions(p.side, p.executions!)
                  .slice(1)
                  .map((e) => `${e.kind === 'add' ? 'dołożono +' : 'zmniejszono −'}${e.qty} @ ${e.price.toFixed(2)} (${new Date(e.time).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })})`)
                  .join(' · ')}
              </div>
            )}
            <div className="open-rules">
              {rules.map((r) => {
                const v = review.rules[r.id]
                return (
                  <div key={r.id} className="open-rule">
                    <span>{r.name}</span>
                    <div className="tri">
                      <button className={v === true ? 'yes' : ''} onClick={() => set(r.id, true)}>Tak</button>
                      <button className={v === false ? 'no' : ''} onClick={() => set(r.id, false)}>Nie</button>
                    </div>
                  </div>
                )
              })}
              <DraftInput
                className="grow"
                placeholder="Notatka (opcjonalnie): dlaczego wchodzę?"
                value={review.notes ?? ''}
                onSave={(v) => savePendingReview(p.key, { ...review, notes: v })}
              />
            </div>
            {open.length > 1 ? (
              <div className="paste-zone muted small" tabIndex={0} onPaste={(e) => void addPendingImages(p.key, e)}>
                Kliknij tutaj i wciśnij Ctrl+V, żeby dodać zrzut (np. z terminala Thor) do tej pozycji.
              </div>
            ) : (
              <div className="muted small">Ctrl+V wkleja zrzut ekranu (np. z terminala Thor), trafi do trade'u po zamknięciu pozycji.</div>
            )}
            <ImageStrip
              images={review.images ?? []}
              onRemove={(i) => savePendingReview(p.key, { ...review, images: (review.images ?? []).filter((_, j) => j !== i) })}
            />
          </section>
        )
      })}
    </div>
  )
}
