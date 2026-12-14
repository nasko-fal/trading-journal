import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { useReviewFrom, useRules, useTrades, useStrategy, useThoughts } from '../lib/hooks'
import { compliance, fmtDuration, fmtTime, net, usd } from '../lib/stats'
import type { Thought, Trade } from '../lib/types'
import { autoChecks, entryContext, type EntryContext } from '../lib/strategy'
import { localBars } from '../lib/marketData'
import { TradeChart } from './TradeChart'
import { EXECUTION_LABEL, describeExecutions, isScaled } from '../lib/executions'
import { relativeToTrade, sameMarket, thoughtsForTrade, tradesForThought } from '../lib/thoughts'
import { ThoughtComposer, ThoughtItem, patchThought } from './Thoughts'
import { DraftInput, DraftTextarea } from './Draft'
import { useUnsaved } from '../lib/unsaved'
import { EntryShots } from './EntryShots'

export function TradeDetail({ id, go }: { id: string; go: (h: string) => void }) {
  const trade = useLiveQuery(() => db.trades.get(id), [id])
  const all = useTrades()
  const rules = useRules()
  const reviewFrom = useReviewFrom()
  const strategy = useStrategy()
  const thoughts = useThoughts()
  if (trade === undefined) return <p className="muted">Nie znaleziono trade'u.</p>

  const idx = (all ?? []).findIndex((t) => t.id === id)
  const prev = idx > 0 ? all![idx - 1] : undefined // newer
  const next = idx >= 0 && all && idx < all.length - 1 ? all[idx + 1] : undefined // older
  const update = (patch: Partial<Trade>) => db.trades.update(id, patch)
  const setRule = (rid: string, v: boolean | undefined) => {
    const r = { ...(trade.rules ?? {}) }
    if (v === undefined) delete r[rid]
    else r[rid] = v
    update({ rules: r })
  }
  const p = net(trade)
  const c = compliance(trade, rules, reviewFrom, strategy)
  const auto = autoChecks(trade, strategy)
  const conf = trade.confirmations ?? []
  const toggleConf = (cid: string) => update({ confirmations: conf.includes(cid) ? conf.filter((x) => x !== cid) : [...conf, cid] })

  return (
    <div className="detail">
      <div className="toolbar">
        <button onClick={() => go('trades')}>← Lista</button>
        <button disabled={!next} onClick={() => next && go(`trade/${encodeURIComponent(next.id)}`)}>‹ Starszy</button>
        <button disabled={!prev} onClick={() => prev && go(`trade/${encodeURIComponent(prev.id)}`)}>Nowszy ›</button>
        <h2>
          {trade.symbol} <span className={trade.side === 'long' ? 'pos' : 'neg'}>{trade.side === 'long' ? 'Long' : 'Short'}</span> × {trade.qty}
          <span className={`pnl ${p > 0 ? 'pos' : p < 0 ? 'neg' : ''}`}>{usd(p)}</span>
          {trade.riskUsd ? <span className="muted"> ({(p / trade.riskUsd).toFixed(2)}R)</span> : null}
        </h2>
      </div>
      <div className="meta">
        <span>Konto: <b>{trade.account}</b></span>
        <span>{isScaled(trade.executions) ? 'Śr. wejście' : 'Wejście'}: <b>{fmtTime(trade.entryTime)}</b> @ {trade.entryPrice.toFixed(2)}</span>
        <span>{isScaled(trade.executions) ? 'Śr. wyjście' : 'Wyjście'}: <b>{fmtTime(trade.exitTime)}</b> @ {trade.exitPrice.toFixed(2)}</span>
        <span>Czas: <b>{fmtDuration(trade.exitTime - trade.entryTime)}</b></span>
        {trade.fees ? <span>Opłaty: <b>{usd(trade.fees)}</b></span> : null}
        <a href={`#/chart/${encodeURIComponent(trade.root)}?focus=${encodeURIComponent(trade.id)}`}>Wszystkie trade'y {trade.root} na wykresie →</a>
      </div>

      <TradeChart key={trade.id} trade={trade} thoughts={thoughtsForTrade(trade, all ?? [], thoughts ?? [])} />

      <EntryShots trade={trade} />

      <DecisionProcess trade={trade} trades={all ?? []} thoughts={thoughts ?? []} go={go} />

      {isScaled(trade.executions) && (
        <section className="panel">
          <h3>Egzekucje</h3>
          <table className="compare">
            <thead>
              <tr><th>Czas</th><th>Co</th><th>Strona</th><th>Ilość</th><th>Cena</th><th>Pozycja po</th></tr>
            </thead>
            <tbody>
              {describeExecutions(trade.side, trade.executions!).map((e, i) => (
                <tr key={i}>
                  <td>{fmtTime(e.time)}</td>
                  <td>{EXECUTION_LABEL[e.kind]}</td>
                  <td className={e.side === 'buy' ? 'pos' : 'neg'}>{e.side === 'buy' ? 'Kupno' : 'Sprzedaż'}</td>
                  <td>{e.qty}</td>
                  <td>{e.price.toFixed(2)}</td>
                  <td>{e.position}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="journal">
        <section className="panel">
          <h3>Zasady <span className={`badge ${c}`}>{c === 'ok' ? 'zgodny' : c === 'broken' ? 'złamane' : c === 'skipped' ? 'przed datą odcięcia' : 'do oceny'}</span></h3>
          {rules.filter((r) => r.active).map((r) => {
            const v = trade.rules?.[r.id]
            return (
              <div key={r.id} className="rule">
                <div>
                  <div>{r.name}</div>
                  {r.description && <div className="muted small">{r.description}</div>}
                </div>
                <div className="tri">
                  <button className={v === true ? 'yes' : ''} onClick={() => setRule(r.id, v === true ? undefined : true)}>Tak</button>
                  <button className={v === false ? 'no' : ''} onClick={() => setRule(r.id, v === false ? undefined : false)}>Nie</button>
                </div>
              </div>
            )
          })}
          {!rules.some((r) => r.active) && <p className="muted">Dodaj zasady w Ustawieniach.</p>}
          {auto.length > 0 && <div className="muted small section-label">Sprawdzane automatycznie</div>}
          {auto.map((a) => (
            <div key={a.id} className="rule">
              <div>
                <div>{a.name}</div>
                <div className="muted small">{a.detail}</div>
              </div>
              <span className={`badge ${a.ok ? 'ok' : 'broken'}`}>{a.ok ? '✔ OK' : '✘ złamana'}</span>
            </div>
          ))}
          <div className="muted small section-label">Potwierdzenia (opcjonalnie, do statystyk)</div>
          <div className="chips">
            {strategy.confirmations.filter((k) => k.active || conf.includes(k.id)).map((k) => (
              <button key={k.id} title={k.hint} className={conf.includes(k.id) ? 'chip on' : 'chip'} onClick={() => toggleConf(k.id)}>{k.name}</button>
            ))}
          </div>
          <EntryContextView key={trade.id + 'ctx'} trade={trade} />
          <div className="rule">
            <div>Ocena wykonania</div>
            <div className="stars">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} className={(trade.rating ?? 0) >= n ? 'on' : ''} onClick={() => update({ rating: trade.rating === n ? undefined : n })}>★</button>
              ))}
            </div>
          </div>
          <div className="rule">
            <div>
              <div>Planowane ryzyko (USD)</div>
              <div className="muted small">Do liczenia wyniku w R</div>
            </div>
            <DraftInput
              key={trade.id + 'risk'}
              className="num"
              inputMode="decimal"
              value={trade.riskUsd?.toString() ?? ''}
              onSave={(v) => {
                const n = parseFloat(v.replace(',', '.'))
                return update({ riskUsd: isNaN(n) || n <= 0 ? undefined : n })
              }}
            />
          </div>
        </section>
        <section className="panel">
          <h3>Notatki</h3>
          <DraftTextarea key={trade.id} rows={8} value={trade.notes ?? ''} placeholder="Dlaczego wszedłem? Co widziałem na wykresie? Co zrobiłbym inaczej?" onSave={(notes) => update({ notes })} />
          <h3>Tagi</h3>
          <Tags key={trade.id + 'tags'} value={trade.tags ?? []} onChange={(tags) => update({ tags })} />
        </section>
      </div>
    </div>
  )
}


function Tags({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [input, setInput] = useState('')
  useUnsaved(!!input.trim())
  const add = () => {
    const t = input.trim()
    if (t && !value.includes(t)) onChange([...value, t])
    setInput('')
  }
  return (
    <div className="tags">
      {value.map((t) => (
        <span key={t} className="tag">
          {t} <button onClick={() => onChange(value.filter((x) => x !== t))}>×</button>
        </span>
      ))}
      <input
        value={input}
        placeholder="np. FOMO, setup A, news…"
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && add()}
      />
      {input.trim() && <button className="save-mini" title="Dodaj tag (Enter)" onClick={add}>+ Dodaj</button>}
    </div>
  )
}


function EntryContextView({ trade }: { trade: Trade }) {
  const [ctx, setCtx] = useState<EntryContext | null | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    // 4 days back so the previous session (for pivots) is there even on a Monday
    localBars(trade.root, trade.entryTime, trade.entryTime, 4).then((bars) => !cancelled && setCtx(entryContext(trade, bars) ?? null))
    return () => {
      cancelled = true
    }
  }, [trade])
  if (ctx === undefined) return null
  if (ctx === null) return <p className="muted small">Kontekst wejścia (VWAP, pivot, wolumen) pojawi się, gdy będą świece z tego dnia.</p>
  const f = (n: number) => n.toFixed(2)
  return (
    <div className="context">
      <div className="muted small section-label">Kontekst w chwili wejścia (z lokalnych świec)</div>
      {ctx.vwap && (
        <div>
          VWAP: cena {ctx.vwap.above ? 'nad' : 'pod'} VWAP ({f(ctx.vwap.value)}), {ctx.vwap.sigma >= 0 ? '+' : ''}{ctx.vwap.sigma.toFixed(2)}σ
          {(trade.side === 'long') !== ctx.vwap.above && <span className="muted"> · przeciwnie do kierunku trade'u</span>}
        </div>
      )}
      {ctx.pivot && <div>Najbliższy pivot: {ctx.pivot.name} {f(ctx.pivot.level)} ({ctx.pivot.dist >= 0 ? '+' : ''}{f(ctx.pivot.dist)} pkt)</div>}
      {ctx.volumeRatio !== undefined && <div>Wolumen świecy wejścia: {ctx.volumeRatio.toFixed(1)}× średniej z 20 poprzednich</div>}
    </div>
  )
}

/** The notes that led to this trade (and were written during it), plus a way to add one after the fact. */
function DecisionProcess({ trade, trades, thoughts, go }: { trade: Trade; trades: Trade[]; thoughts: Thought[]; go: (h: string) => void }) {
  const [adding, setAdding] = useState(false)
  const mine = thoughtsForTrade(trade, trades, thoughts)
  const day = new Date(trade.entryTime).toDateString()
  // same-market notes from that day that belong to no trade: offer to attach them
  const loose = thoughts.filter(
    (th) => sameMarket(th.root, trade.root) && new Date(th.time).toDateString() === day && !tradesForThought(th, trades).length,
  )
  return (
    <section className="panel decision">
      <h3>
        🧠 Proces decyzyjny <span className="muted small">{mine.length ? `${mine.length} ${plWpis(mine.length)} z notatnika` : ''}</span>
        <a className="small push" href="#/notebook">Notatnik →</a>
      </h3>
      {!mine.length && (
        <p className="muted small">
          Brak wpisów z notatnika przed tym trade'em. Następnym razem zapisuj w zakładce Notatnik, co widzisz i dlaczego rozważasz wejście: wpisy podepną się same.
        </p>
      )}
      <div className="timeline">
        {mine.map((th, i) => (
          <ThoughtItem key={th.id} th={th} trades={trades} go={go} index={i + 1} label={relativeToTrade(th.time, trade)} showLink={false} />
        ))}
      </div>
      {loose.length > 0 && (
        <details className="loose">
          <summary className="muted small">Inne wpisy {trade.root} z tego dnia bez trade'u ({loose.length})</summary>
          {loose.map((th) => (
            <div key={th.id} className="loose-row">
              <span className="muted small">{new Date(th.time).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}</span>
              <span className="grow">{th.text}</span>
              <button className="small" onClick={() => void patchThought(th, { tradeId: trade.id, detached: undefined })}>Podepnij</button>
            </div>
          ))}
        </details>
      )}
      {adding ? (
        <ThoughtComposer
          roots={[trade.root]}
          defaultRoot={trade.root}
          tradeId={trade.id}
          defaultTime={trade.entryTime - 60_000}
          placeholder="Dopisz, co myślałeś przed wejściem albo w trakcie (Enter zapisuje)"
          onAdded={() => setAdding(false)}
        />
      ) : (
        <button className="small" onClick={() => setAdding(true)}>+ Dopisz wpis do tego trade'u</button>
      )}
    </section>
  )
}

const plWpis = (n: number) => (n === 1 ? 'wpis' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'wpisy' : 'wpisów')
