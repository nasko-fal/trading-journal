import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { useStatsBasis } from '../lib/hooks'
import { pct, usd, type StatsBasis } from '../lib/stats'
import { marketOf, sameMarket } from '../lib/thoughts'
import { planDays, planGroups, skippedSetups, tradeGroups, type Group } from '../lib/notebookStats'
import { OUTCOME_LABEL } from '../lib/setups'
import type { Bar, DayPlan, Thought, Trade } from '../lib/types'

/** Sum on the same basis (gross / net) as the averages */
const total = (g: Group, basis: StatsBasis) => (basis === 'gross' ? g.stats.gross : g.stats.net)
const cls = (n: number) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '')
const dm = (ms: number) => new Date(ms).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function GroupTable({ rows, empty, basis }: { rows: Group[]; empty?: string; basis: StatsBasis }) {
  const shown = rows.filter((r) => r.stats.count > 0)
  if (!shown.length) return <p className="muted small">{empty ?? 'Za mało danych.'}</p>
  return (
    <table className="compare">
      <thead>
        <tr><th></th><th>Trade'y</th><th>Win rate</th><th>Wynik</th><th>Średnio</th><th>Profit factor</th></tr>
      </thead>
      <tbody>
        {shown.map((r) => (
          <tr key={r.label}>
            <td>{r.label}{r.hint && <div className="muted small">{r.hint}</div>}</td>
            <td>{r.stats.count}</td>
            <td>{pct(r.stats.winRate)}</td>
            <td className={cls(total(r, basis))}>{usd(total(r, basis))}</td>
            <td className={cls(r.stats.expectancy)}>{usd(r.stats.expectancy)}</td>
            <td>{Number.isFinite(r.stats.profitFactor) ? r.stats.profitFactor.toFixed(2) : '∞'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** What the notebook says about results: planning, emotions, tags, skipped setups and day plans. */
export function NotebookStats({ trades, thoughts, plans, onTag }: { trades: Trade[]; thoughts: Thought[]; plans: DayPlan[]; onTag: (t: string) => void }) {
  const [basis] = useStatsBasis()
  const groups = useMemo(() => tradeGroups(trades, thoughts, basis), [trades, thoughts, basis])

  // candles only for the markets of skipped setups
  const passMarkets = [...new Set(thoughts.filter((th) => th.kind === 'pass').map((th) => marketOf(th.root)))].sort().join(',')
  const barSets = useLiveQuery(async () => {
    if (!passMarkets) return []
    const keys = (await db.bars.toCollection().primaryKeys()) as string[]
    const want = keys.filter((k) => passMarkets.split(',').includes(marketOf(k)))
    return (await db.bars.bulkGet(want)).filter((b) => !!b)
  }, [passMarkets])
  const skipped = useMemo(() => {
    const barsFor = (root: string): Bar[] => (barSets ?? []).find((b) => b.root === root.toUpperCase())?.bars ?? (barSets ?? []).find((b) => sameMarket(b.root, root))?.bars ?? []
    return skippedSetups(thoughts, barsFor)
  }, [thoughts, barSets])
  const days = useMemo(() => planGroups(planDays(trades, plans)), [trades, plans])

  return (
    <div className="notebook-stats">
      <div className="toolbar small">
        <span className="muted">Wynik {basis === 'gross' ? 'brutto' : 'netto'} (przełącznik na Pulpicie). Liczą się wpisy przed wejściem, połączone z trade'em.</span>
      </div>

      <section className="panel">
        <h3>🎯 Plan przed wejściem</h3>
        <GroupTable rows={groups.process} basis={basis} />
      </section>

      <section className="panel">
        <h3>💭 Emocje przed wejściem</h3>
        <GroupTable rows={groups.emotion} basis={basis} empty="Brak trade'ów z wpisem „Emocje” przed wejściem. Oznacz je typem Emocje albo tagiem, np. #FOMO, #zemsta, #spokój." />
        <p className="muted small">Konkretne emocje najlepiej tagować (#FOMO, #strach, #nuda): wynik każdego tagu jest niżej.</p>
      </section>

      <section className="panel">
        <h3>#️⃣ Tagi z wpisów przed wejściem</h3>
        {groups.tags.length ? (
          <table className="compare">
            <thead>
              <tr><th>Tag</th><th>Trade'y</th><th>Win rate</th><th>Wynik</th><th>Średnio</th></tr>
            </thead>
            <tbody>
              {groups.tags.map((g) => (
                <tr key={g.label}>
                  <td><button className="hashtag" onClick={() => onTag(g.label.slice(1))}>{g.label}</button></td>
                  <td>{g.stats.count}</td>
                  <td>{pct(g.stats.winRate)}</td>
                  <td className={cls(total(g, basis))}>{usd(total(g, basis))}</td>
                  <td className={cls(g.stats.expectancy)}>{usd(g.stats.expectancy)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted small">Dodawaj #tagi we wpisach (np. #FOMC, #otwarcie, #FOMO), a zobaczysz tu wynik trade'ów dla każdego tagu.</p>
        )}
      </section>

      <section className="panel">
        <h3>✋ Odpuszczone setupy</h3>
        <div className="cards">
          <div className="card"><div className="label">Wpisy „Rezygnuję”</div><div className="value">{skipped.passes}</div><div className="sub">wziętych trade'ów: {trades.length}</div></div>
          <div className="card"><div className="label">Z kierunkiem i poziomem</div><div className="value">{skipped.setups}</div><div className="sub">da się je sprawdzić na świecach</div></div>
          <div className="card"><div className="label">Zarobiłyby / straciłyby</div><div className="value"><span className="pos">{skipped.wins}</span> / <span className="neg">{skipped.losses}</span></div><div className="sub">{skipped.open} bez SL/TP w 8 h · {skipped.nofill} bez wejścia</div></div>
          <div className="card"><div className="label">Suma odpuszczonych</div><div className={`value ${cls(skipped.sumR)}`}>{skipped.sumR >= 0 ? '+' : ''}{skipped.sumR.toFixed(1)}R</div><div className="sub">dodatnia = odpuszczasz dobre setupy</div></div>
        </div>
        {skipped.outcomes.length > 0 && (
          <table className="compare">
            <thead>
              <tr><th>Kiedy</th><th>Setup</th><th>Wynik</th><th>Wpis</th></tr>
            </thead>
            <tbody>
              {[...skipped.outcomes].reverse().slice(0, 30).map(({ th, outcome: o }) => (
                <tr key={th.id}>
                  <td>{dm(th.time)}</td>
                  <td>
                    <span className={th.side === 'long' ? 'pos' : 'neg'}>{th.side === 'long' ? 'Long' : 'Short'}</span> {th.root} @ {th.price}
                    {th.stop !== undefined && ` · SL ${th.stop}`}{th.target !== undefined && ` · TP ${th.target}`}
                  </td>
                  <td className={o.status === 'win' ? 'pos' : o.status === 'loss' ? 'neg' : 'muted'}>
                    {OUTCOME_LABEL[o.status]}{o.r !== undefined && (o.status === 'win' || o.status === 'loss') ? ` (${o.r >= 0 ? '+' : ''}${o.r.toFixed(1)}R)` : ''}
                  </td>
                  <td className="wrap muted">{th.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {skipped.passes > skipped.setups && (
          <p className="muted small">Przy „Rezygnuję” zaznacz kierunek i wpisz wejście (najlepiej też SL i TP), żeby dziennik sprawdził, co by się stało.</p>
        )}
      </section>

      <section className="panel">
        <h3>📋 Plan dnia</h3>
        {days.some((d) => d.days) ? (
          <table className="compare">
            <thead>
              <tr><th></th><th>Dni</th><th>Zielone</th><th>Wynik</th><th>Średnio na dzień</th></tr>
            </thead>
            <tbody>
              {days.filter((d) => d.days).map((d) => (
                <tr key={d.label}>
                  <td>{d.label}{d.hint && <div className="muted small">{d.hint}</div>}</td>
                  <td>{d.days}</td>
                  <td>{pct(d.green / d.days)}</td>
                  <td className={cls(d.pnl)}>{usd(d.pnl)}</td>
                  <td className={cls(d.avg)}>{usd(d.avg)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted small">Brak dni z trade'ami.</p>
        )}
      </section>
    </div>
  )
}
