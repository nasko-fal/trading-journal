import { useState, type ClipboardEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { useUnsaved } from '../lib/unsaved'
import { pastedImages } from '../lib/images'
import { Lightbox, RemoveShotButton } from './ImageViewer'
import type { Bar, Side, Thought, ThoughtKind, Trade } from '../lib/types'
import { usd, net } from '../lib/stats'
import {
  THOUGHT_KINDS, fromLocalInput, kindOf, marketOf, newThoughtId, sameMarket, thoughtEmoji, toLocalInput, tradesForThought,
} from '../lib/thoughts'
import { OUTCOME_LABEL, evaluateSetup, isSetup } from '../lib/setups'

const hm = (ms: number) => new Date(ms).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
const dm = (ms: number) => new Date(ms).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const parsePrice = (v: string) => {
  const n = parseFloat(v.replace(',', '.').replace(/\s/g, ''))
  return isNaN(n) ? undefined : n
}
const str = (n?: number) => n?.toString() ?? ''
const fmtPts = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)} pkt`

export const saveThought = (th: Thought) => db.thoughts.put({ ...th, updatedAt: Date.now() })
export const patchThought = (th: Thought, patch: Partial<Thought>) => saveThought({ ...th, ...patch })

/** Kinds where direction, SL and TP make sense. */
const SETUP_KINDS: (ThoughtKind | undefined)[] = ['plan', 'pass', 'entry']

/** Ctrl+V of a screenshot (NinjaTrader, TradingView, Win+Shift+S) adds it to the note. */
function usePasteImages(images: string[], setImages: (v: string[]) => void) {
  return async (e: ClipboardEvent) => {
    const added = await pastedImages(e)
    if (added.length) setImages([...images, ...added])
  }
}

/** 1-minute candles of the note's market (MNQ candles serve an NQ note). */
export function useMarketBars(root: string): Bar[] | undefined {
  return useLiveQuery(async () => {
    const keys = (await db.bars.toCollection().primaryKeys()) as string[]
    const key = keys.find((k) => k === root.toUpperCase()) ?? keys.find((k) => sameMarket(k, root))
    return key ? (await db.bars.get(key))?.bars ?? [] : []
  }, [marketOf(root), root])
}

function KindChips({ value, onChange }: { value?: ThoughtKind; onChange: (k?: ThoughtKind) => void }) {
  return (
    <div className="kind-chips">
      {THOUGHT_KINDS.map((k) => (
        <button key={k.id} type="button" className={value === k.id ? 'chip on' : 'chip'} onClick={() => onChange(value === k.id ? undefined : k.id)}>
          {k.emoji} {k.label}
        </button>
      ))}
    </div>
  )
}

type SetupDraft = { side?: Side; price: string; stop: string; target: string }
const emptySetup: SetupDraft = { price: '', stop: '', target: '' }
const setupPatch = (kind: ThoughtKind | undefined, d: SetupDraft) => {
  const s = SETUP_KINDS.includes(kind)
  return { price: parsePrice(d.price), side: s ? d.side : undefined, stop: s ? parsePrice(d.stop) : undefined, target: s ? parsePrice(d.target) : undefined }
}

/** Entry level, direction, SL and TP of a setup. */
function SetupFields({ kind, v, set }: { kind?: ThoughtKind; v: SetupDraft; set: (d: SetupDraft) => void }) {
  const isSetupKind = SETUP_KINDS.includes(kind)
  return (
    <>
      {isSetupKind && (
        <div className="segmented">
          {(['long', 'short'] as const).map((s) => (
            <button key={s} type="button" className={v.side === s ? 'active' : ''} onClick={() => set({ ...v, side: v.side === s ? undefined : s })}>
              {s === 'long' ? '▲ Long' : '▼ Short'}
            </button>
          ))}
        </div>
      )}
      <label className="muted small">
        {isSetupKind ? 'Wejście' : 'Poziom ceny'} <input className="num" inputMode="decimal" value={v.price} placeholder="opcjonalnie" onChange={(e) => set({ ...v, price: e.target.value })} />
      </label>
      {isSetupKind && (
        <>
          <label className="muted small">SL <input className="num" inputMode="decimal" value={v.stop} onChange={(e) => set({ ...v, stop: e.target.value })} /></label>
          <label className="muted small">TP <input className="num" inputMode="decimal" value={v.target} onChange={(e) => set({ ...v, target: e.target.value })} /></label>
        </>
      )}
    </>
  )
}

export function ImageStrip({ images, onRemove }: { images: string[]; onRemove?: (i: number) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!images.length) return null
  return (
    <div className="thought-images">
      {images.map((src, i) => (
        <div key={i} className="thumb">
          <img src={src} alt={`zrzut ${i + 1}`} onClick={() => setOpen(src)} />
          {onRemove && <RemoveShotButton onRemove={() => onRemove(i)} />}
        </div>
      ))}
      {open && <Lightbox src={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

/** Quick entry: instrument, optional kind, setup and screenshots, text. Enter saves, Shift+Enter is a new line. */
export function ThoughtComposer({
  roots, defaultRoot, tradeId, defaultTime, placeholder, onAdded,
}: {
  roots: string[]
  defaultRoot?: string
  /** Link the new note to this trade by hand (notes added from a trade's details) */
  tradeId?: string
  /** Show the time field pre-filled with this time instead of "now" */
  defaultTime?: number
  placeholder?: string
  onAdded?: (root: string) => void
}) {
  const [root, setRoot] = useState(defaultRoot ?? localStorage.getItem('thoughtRoot') ?? roots[0] ?? '')
  const [kind, setKind] = useState<ThoughtKind>()
  const [text, setText] = useState('')
  const [setup, setSetup] = useState<SetupDraft>(emptySetup)
  const [images, setImages] = useState<string[]>([])
  const [customTime, setCustomTime] = useState(defaultTime !== undefined)
  const [time, setTime] = useState(() => toLocalInput(defaultTime ?? Date.now()))
  const paste = usePasteImages(images, setImages)
  useUnsaved(!!text.trim() || images.length > 0)
  const add = async () => {
    const r = root.trim().toUpperCase()
    if ((!text.trim() && !images.length) || !r) return
    const at = (customTime && fromLocalInput(time)) || Date.now()
    await saveThought({
      id: newThoughtId(), time: at, root: r, text: text.trim(), kind, ...setupPatch(kind, setup),
      images: images.length ? images : undefined, tradeId, updatedAt: 0,
    })
    if (!defaultRoot) localStorage.setItem('thoughtRoot', r)
    setText('')
    setKind(undefined)
    setSetup(emptySetup)
    setImages([])
    onAdded?.(r)
  }
  return (
    <div className="composer">
      <div className="composer-row">
        <input className="root-input" list="thought-roots" value={root} placeholder="Instrument" onChange={(e) => setRoot(e.target.value.toUpperCase())} />
        <datalist id="thought-roots">{roots.map((r) => <option key={r} value={r} />)}</datalist>
        <KindChips value={kind} onChange={setKind} />
      </div>
      <textarea
        rows={3}
        value={text}
        placeholder={placeholder ?? 'Co widzisz na rynku? Co planujesz? #tagi · Ctrl+V wkleja zrzut wykresu · Enter zapisuje, Shift+Enter nowa linia'}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => void paste(e)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void add()
          }
        }}
      />
      <ImageStrip images={images} onRemove={(i) => setImages(images.filter((_, j) => j !== i))} />
      <div className="composer-row">
        <SetupFields kind={kind} v={setup} set={setSetup} />
        <label className="muted small">
          <input type="checkbox" checked={customTime} onChange={(e) => { setCustomTime(e.target.checked); if (!e.target.checked) setTime(toLocalInput(Date.now())) }} /> inny czas
        </label>
        {customTime && <input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />}
        <button className="primary" disabled={(!text.trim() && !images.length) || !root.trim()} onClick={() => void add()}>Zapisz wpis</button>
      </div>
    </div>
  )
}

function TradeChip({ t, go, extra }: { t: Trade; go: (h: string) => void; extra?: number }) {
  const p = net(t)
  return (
    <a className="trade-chip" href={`#/trade/${encodeURIComponent(t.id)}`} onClick={(e) => { e.preventDefault(); go(`trade/${encodeURIComponent(t.id)}`) }}>
      → <span className={t.side === 'long' ? 'pos' : 'neg'}>{t.side === 'long' ? 'Long' : 'Short'}</span> {t.root} ×{t.qty} {dm(t.entryTime)}{' '}
      <span className={p > 0 ? 'pos' : p < 0 ? 'neg' : ''}>{usd(p)}</span>
      {extra ? <span className="muted"> (+{extra} {extra === 1 ? 'konto' : 'konta'})</span> : null}
    </a>
  )
}

const TAG_SPLIT = /((?:^|[^\p{L}\p{N}_&])#[\p{L}\p{N}_-]{2,})/u
const TAG_PART = /^([^#]?)#([\p{L}\p{N}_-]{2,})$/u

/** Text with #tags as clickable chips. */
function NoteText({ text, onTag }: { text: string; onTag?: (tag: string) => void }) {
  if (!text) return null
  return (
    <div className="thought-text">
      {text.split(TAG_SPLIT).map((p, i) => {
        const m = p.match(TAG_PART)
        if (!m) return <span key={i}>{p}</span>
        return (
          <span key={i}>
            {m[1]}
            <button className="hashtag" disabled={!onTag} onClick={() => onTag?.(m[2].toLowerCase())} title="Pokaż wpisy z tym tagiem">#{m[2]}</button>
          </span>
        )
      })}
    </div>
  )
}

/** Direction, levels and, for a skipped setup, how it would have played out on the candles. */
function SetupLine({ th }: { th: Thought }) {
  if (th.side === undefined && th.stop === undefined && th.target === undefined) return null
  return (
    <div className="setup-line small">
      {th.side && <span className={th.side === 'long' ? 'pos' : 'neg'}>{th.side === 'long' ? '▲ Long' : '▼ Short'}</span>}
      {th.price !== undefined && <span>wejście {th.price}</span>}
      {th.stop !== undefined && <span className="neg">SL {th.stop}</span>}
      {th.target !== undefined && <span className="pos">TP {th.target}</span>}
      {th.price !== undefined && th.stop !== undefined && th.target !== undefined && th.price !== th.stop && (
        <span className="muted">RR {(Math.abs(th.target - th.price) / Math.abs(th.price - th.stop)).toFixed(1)}</span>
      )}
      {th.kind === 'pass' && isSetup(th) && <SkippedOutcome th={th} />}
    </div>
  )
}

function SkippedOutcome({ th }: { th: Thought }) {
  const bars = useMarketBars(th.root)
  if (!bars) return null
  const o = evaluateSetup(th, bars)
  const cls = o.status === 'win' ? 'ok' : o.status === 'loss' ? 'broken' : ''
  return (
    <span
      className={`badge ${cls}`}
      title="Wejście, gdy cena dotknie poziomu po wpisie; potem SL albo TP, co pierwsze (oba w jednej świecy liczę jako SL). Świece 1m z dziennika, do 8 h po wpisie."
    >
      Gdybym wszedł: {o.status === 'nodata' ? 'brak świec (dodatek pobierze je po sesji)' : OUTCOME_LABEL[o.status]}
      {o.points !== undefined && ` · ${fmtPts(o.points)}`}
      {o.r !== undefined && (o.status === 'win' || o.status === 'loss') && ` (${o.r >= 0 ? '+' : ''}${o.r.toFixed(1)}R)`}
      {o.status === 'open' && o.mfe !== undefined && ` · najlepiej ${fmtPts(o.mfe)}, najgorzej ${fmtPts(o.mae ?? 0)}`}
      {o.fillTime && ` · wejście ${hm(o.fillTime)}`}
    </span>
  )
}

/**
 * One notebook entry with editing, deleting and its link to a trade.
 * `label` replaces the time (e.g. "5 min przed wejściem"); `index` is the number shown on the chart.
 */
export function ThoughtItem({
  th, trades, go, label, index, showLink = true, onTag,
}: {
  th: Thought
  trades: Trade[]
  go: (h: string) => void
  label?: string
  index?: number
  showLink?: boolean
  onTag?: (tag: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const linked = tradesForThought(th, trades)
  const k = kindOf(th.kind)
  // trades this note could belong to: same market, a day either side
  const candidates = trades
    .filter((t) => sameMarket(t.root, th.root) && Math.abs(t.entryTime - th.time) < 86400_000)
    .sort((a, b) => a.entryTime - b.entryTime)
  const linkValue = th.detached ? '__none' : th.tradeId ?? ''
  const setLink = (v: string) =>
    patchThought(th, v === '' ? { tradeId: undefined, detached: undefined } : v === '__none' ? { tradeId: undefined, detached: true } : { tradeId: v, detached: undefined })

  if (editing) return <ThoughtEditor th={th} onDone={() => setEditing(false)} />
  return (
    <div className={`thought kind-${th.kind ?? 'none'}`}>
      <div className="thought-head">
        {index !== undefined && <span className="thought-num">{index}</span>}
        <span className="thought-time">{label ?? hm(th.time)}</span>
        <span title={k?.label}>{thoughtEmoji(th.kind)}</span>
        {k && <span className="muted small">{k.label}</span>}
        <span className="badge">{th.root}</span>
        {th.price !== undefined && th.side === undefined && <span className="badge">@ {th.price}</span>}
        <span className="thought-actions">
          <button className="icon" title="Edytuj" onClick={() => setEditing(true)}>✎</button>
          {confirmDel ? (
            <>
              <button className="danger small" onClick={() => patchThought(th, { deleted: true, text: '', images: undefined })}>Usuń</button>
              <button className="small" onClick={() => setConfirmDel(false)}>Anuluj</button>
            </>
          ) : (
            <button className="icon" title="Usuń" onClick={() => setConfirmDel(true)}>🗑</button>
          )}
        </span>
      </div>
      <NoteText text={th.text} onTag={onTag} />
      <SetupLine th={th} />
      <ImageStrip images={th.images ?? []} />
      {showLink && (
        <div className="thought-link">
          {linked[0] && <TradeChip t={linked[0]} go={go} extra={linked.length - 1} />}
          {!linked.length && <span className="muted small">{th.detached ? 'nie łączę z trade\'em' : 'bez trade\'u'}</span>}
          {(candidates.length > 0 || th.tradeId || th.detached) && (
            <select className="small" value={linkValue} onChange={(e) => void setLink(e.target.value)} title="Z którym trade'em łączyć ten wpis">
              <option value="">Automatycznie</option>
              <option value="__none">Nie łącz z żadnym</option>
              {candidates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.side === 'long' ? 'Long' : 'Short'} {t.root} ×{t.qty} {dm(t.entryTime)} · {t.account}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </div>
  )
}

function ThoughtEditor({ th, onDone }: { th: Thought; onDone: () => void }) {
  const [text, setText] = useState(th.text)
  const [kind, setKind] = useState(th.kind)
  const [root, setRoot] = useState(th.root)
  const [setup, setSetup] = useState<SetupDraft>({ side: th.side, price: str(th.price), stop: str(th.stop), target: str(th.target) })
  const [images, setImages] = useState(th.images ?? [])
  const [time, setTime] = useState(toLocalInput(th.time))
  const paste = usePasteImages(images, setImages)
  useUnsaved(true)
  const save = async () => {
    if (!text.trim() && !images.length) return
    await patchThought(th, {
      text: text.trim(), kind, root: root.trim().toUpperCase() || th.root, ...setupPatch(kind, setup),
      images: images.length ? images : undefined, time: fromLocalInput(time) ?? th.time,
    })
    onDone()
  }
  return (
    <div className="thought editing">
      <div className="composer-row">
        <input className="root-input" value={root} onChange={(e) => setRoot(e.target.value.toUpperCase())} />
        <input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <KindChips value={kind} onChange={setKind} />
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} onPaste={(e) => void paste(e)} placeholder="Ctrl+V wkleja zrzut wykresu" />
      <ImageStrip images={images} onRemove={(i) => setImages(images.filter((_, j) => j !== i))} />
      <div className="composer-row">
        <SetupFields kind={kind} v={setup} set={setSetup} />
        <button className="primary" onClick={() => void save()}>Zapisz</button>
        <button onClick={onDone}>Anuluj</button>
      </div>
    </div>
  )
}
