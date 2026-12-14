import { useMemo, useState } from 'react'
import { useReviewFrom, useRules, useTrades, useStrategy, useStatsBasis } from '../lib/hooks'
import { compliance, computeStats, dayKey, fmtDuration, fmtTime, net, pct, usd } from '../lib/stats'

const LABEL = { ok: '✔ zgodny', broken: '✘ złamane', unreviewed: '• do oceny', skipped: '– bez oceny' }

export function TradesList({ go, query }: { go: (h: string) => void; query: URLSearchParams }) {
  const all = useTrades()
  const [basis] = useStatsBasis()
  const rules = useRules()
  const reviewFrom = useReviewFrom()
  const strategy = useStrategy()
  const [account, setAccount] = useState('')
  const [root, setRoot] = useState('')
  const [filter, setFilter] = useState(query.get('filter') ?? '')
  const [day, setDay] = useState(query.get('day') ?? '')
  const [tag, setTag] = useState('')

  const accounts = useMemo(() => [...new Set((all ?? []).map((t) => t.account))].sort(), [all])
  const roots = useMemo(() => [...new Set((all ?? []).map((t) => t.root))].sort(), [all])
  const tags = useMemo(() => [...new Set((all ?? []).flatMap((t) => t.tags ?? []))].sort(), [all])
  const trades = useMemo(
    () =>
      (all ?? []).filter(
        (t) =>
          (!account || t.account === account) &&
          (!root || t.root === root) &&
          (!filter || compliance(t, rules, reviewFrom, strategy) === filter) &&
          (!day || dayKey(t.exitTime) === day) &&
          (!tag || t.tags?.includes(tag)),
      ),
    [all, account, root, filter, day, tag, rules, reviewFrom, strategy],
  )
  if (all === undefined) return null
  const s = computeStats(trades, basis)

  return (
    <div>
      <div className="toolbar">
        <select value={account} onChange={(e) => setAccount(e.target.value)}>
          <option value="">Wszystkie konta</option>
          {accounts.map((a) => <option key={a}>{a}</option>)}
        </select>
        <select value={root} onChange={(e) => setRoot(e.target.value)}>
          <option value="">Wszystkie instrumenty</option>
          {roots.map((a) => <option key={a}>{a}</option>)}
        </select>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">Wszystkie</option>
          <option value="ok">Zgodne z zasadami</option>
          <option value="broken">Złamane zasady</option>
          <option value="unreviewed">Do oceny</option>
          <option value="skipped">Sprzed daty odcięcia</option>
        </select>
        {tags.length > 0 && (
          <select value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">Wszystkie tagi</option>
            {tags.map((a) => <option key={a}>{a}</option>)}
          </select>
        )}
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        {day && <button onClick={() => setDay('')}>× dzień</button>}
        <span className="summary">
          {s.count} trade'ów · <span className={s.net >= 0 ? 'pos' : 'neg'}>{usd(s.net)}</span> · WR {pct(s.winRate)}
        </span>
      </div>
      {!trades.length ? (
        <p className="muted">Brak trade'ów dla wybranych filtrów.</p>
      ) : (
        <table className="trades">
          <thead>
            <tr>
              <th>Wejście</th><th>Konto</th><th>Instrument</th><th>Kierunek</th><th>Ilość</th>
              <th>Cena wej.</th><th>Cena wyj.</th><th>Czas</th><th>P&L</th><th>Zasady</th><th>Tagi</th>
            </tr>
          </thead>
          <tbody>
            {trades.map((t) => {
              const c = compliance(t, rules, reviewFrom, strategy)
              const p = net(t)
              return (
                <tr key={t.id} onClick={() => go(`trade/${encodeURIComponent(t.id)}`)}>
                  <td>{fmtTime(t.entryTime)}</td>
                  <td>{t.account}</td>
                  <td>{t.symbol}</td>
                  <td className={t.side === 'long' ? 'pos' : 'neg'}>{t.side === 'long' ? 'Long' : 'Short'}</td>
                  <td>{t.qty}</td>
                  <td>{t.entryPrice.toFixed(2)}</td>
                  <td>{t.exitPrice.toFixed(2)}</td>
                  <td>{fmtDuration(t.exitTime - t.entryTime)}</td>
                  <td className={p > 0 ? 'pos' : p < 0 ? 'neg' : ''}>{usd(p)}</td>
                  <td><span className={`badge ${c}`}>{LABEL[c]}</span></td>
                  <td>{t.tags?.join(', ')}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
