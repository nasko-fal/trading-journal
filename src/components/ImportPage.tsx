import { useState } from 'react'
import { db, mergeBars } from '../lib/db'
import { FolderSyncPanel } from './FolderSync'
import { parseCsv, tradeId, type ParseResult } from '../lib/parse'
import { backfillExecutions, reconcileTrades } from '../lib/reconcile'
import { parseBars } from '../lib/parse/bars'
import type { DateOrder } from '../lib/parse/util'
import { fmtTime, usd } from '../lib/stats'
import type { Trade } from '../lib/types'

export function ImportPage({ go }: { go: (h: string) => void }) {
  const [account, setAccount] = useState(() => localStorage.getItem('lastAccount') ?? '')
  const [dateOrder, setDateOrder] = useState<DateOrder>('auto')
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [result, setResult] = useState<(ParseResult & { newIds: Set<string> }) | null>(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const analyze = async (csv = text, acc = account, order = dateOrder) => {
    setError('')
    setDone('')
    if (!csv) return setResult(null)
    try {
      const r = parseCsv(csv, { account: acc.trim() || 'Konto', dateOrder: order })
      const ids = r.trades.map(tradeId)
      const existing = await db.trades.bulkGet(ids)
      setResult({ ...r, newIds: new Set(ids.filter((_, i) => !existing[i])) })
    } catch (e) {
      setResult(null)
      setError((e as Error).message)
    }
  }

  const onFile = async (f: File | undefined) => {
    if (!f) return
    const t = await f.text()
    setText(t)
    setFileName(f.name)
    analyze(t)
  }

  const doImport = async () => {
    if (!result) return
    const now = Date.now()
    const toAdd: Trade[] = result.trades
      .map((t) => ({ ...t, id: tradeId(t) }))
      .filter((t) => result.newIds.has(t.id))
      .map((t) => ({ ...t, fees: t.fees ?? 0, importedAt: now, rules: {}, notes: '', tags: [] }))
    await db.trades.bulkPut(toAdd)
    await backfillExecutions(result.trades.map((t) => ({ ...t, id: tradeId(t) })))
    await reconcileTrades()
    localStorage.setItem('lastAccount', account)
    setDone(`Zaimportowano ${toAdd.length} nowych trade'ów.`)
    setResult(null)
    setText('')
  }

  const needsAccount = result?.format === 'tradovate-performance'

  return (
    <div className="import">
      <FolderSyncPanel />
      <section className="panel">
        <h3>Import trade'ów</h3>
        <div
          className="drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            onFile(e.dataTransfer.files[0])
          }}
        >
          <p>Upuść plik CSV tutaj albo</p>
          <input type="file" accept=".csv,.txt" onChange={(e) => onFile(e.target.files?.[0])} />
          {fileName && <p className="muted">{fileName}</p>}
        </div>
        <div className="form-row">
          <label>
            Nazwa konta {needsAccount && <b>(raport Performance nie zawiera konta)</b>}
            <input value={account} placeholder="np. MFFU 50K Rapid #1" onChange={(e) => setAccount(e.target.value)} onBlur={() => analyze()} />
          </label>
          <label>
            Format daty
            <select
              value={dateOrder}
              onChange={(e) => {
                setDateOrder(e.target.value as DateOrder)
                analyze(text, account, e.target.value as DateOrder)
              }}
            >
              <option value="auto">Automatycznie</option>
              <option value="mdy">MM/DD/RRRR (USA)</option>
              <option value="dmy">DD/MM/RRRR (PL)</option>
            </select>
          </label>
        </div>
        {error && <div className="notice error">{error}</div>}
        {done && (
          <div className="notice ok">
            {done} <button onClick={() => go('trades?filter=unreviewed')}>Oceń zasady →</button>
          </div>
        )}
        {result && (
          <div>
            <p>
              Rozpoznano: <b>{result.formatLabel}</b>. Znaleziono {result.trades.length} trade'ów, w tym <b>{result.newIds.size} nowych</b>
              {result.trades.length - result.newIds.size > 0 && ` (${result.trades.length - result.newIds.size} już jest w dzienniku)`}.
            </p>
            {result.warnings.length > 0 && (
              <details className="notice">
                <summary>{result.warnings.length} ostrzeżeń</summary>
                <ul>{result.warnings.slice(0, 50).map((w, i) => <li key={i}>{w}</li>)}</ul>
              </details>
            )}
            <table className="trades">
              <thead>
                <tr><th>Wejście</th><th>Konto</th><th>Instrument</th><th>Kierunek</th><th>Ilość</th><th>Wej.</th><th>Wyj.</th><th>P&L</th><th></th></tr>
              </thead>
              <tbody>
                {result.trades.slice(0, 200).map((t, i) => (
                  <tr key={i} className={result.newIds.has(tradeId(t)) ? '' : 'dim'}>
                    <td>{fmtTime(t.entryTime)}</td><td>{t.account}</td><td>{t.symbol}</td>
                    <td>{t.side === 'long' ? 'Long' : 'Short'}</td><td>{t.qty}</td>
                    <td>{t.entryPrice.toFixed(2)}</td><td>{t.exitPrice.toFixed(2)}</td>
                    <td className={t.pnl > 0 ? 'pos' : t.pnl < 0 ? 'neg' : ''}>{usd(t.pnl)}</td>
                    <td>{result.newIds.has(tradeId(t)) ? 'nowy' : 'duplikat'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="primary" disabled={!result.newIds.size} onClick={doImport}>
              Importuj {result.newIds.size} trade'ów
            </button>
          </div>
        )}
      </section>

      <section className="panel help">
        <h3>Skąd wziąć plik?</h3>
        <h4>Tradovate (My Funded Futures)</h4>
        <ol>
          <li>Zaloguj się do Tradovate, kliknij nazwę konta u góry, potem ikonę zębatki → <b>Account Reports</b>.</li>
          <li>Wybierz zakładkę <b>Performance</b> (najlepsza, ma P&L z platformy) albo <b>Orders</b>.</li>
          <li>Ustaw zakres dat i kliknij <b>Download Report</b> (CSV).</li>
          <li>Raport Performance nie zawiera nazwy konta, więc wpisz ją powyżej przed importem.</li>
        </ol>
        <h4>NinjaTrader 8</h4>
        <ol>
          <li>Control Center → <b>New → Trade Performance</b>, wybierz konto i daty, kliknij Generate.</li>
          <li>Zakładka <b>Trades</b>, prawy klik na tabeli → <b>Export…</b> → CSV.</li>
        </ol>
        <p className="muted">Ponowny import tego samego pliku nie tworzy duplikatów. Czasy są czytane w strefie czasowej Twojej przeglądarki, więc eksportuj z platformy ustawionej na czas lokalny.</p>
      </section>

      <BarsImport />
    </div>
  )
}

function BarsImport() {
  const [root, setRoot] = useState('MES')
  const [msg, setMsg] = useState('')
  const onFile = async (f: File | undefined) => {
    if (!f) return
    try {
      const bars = parseBars(await f.text())
      const key = root.trim().toUpperCase()
      const total = await mergeBars(key, bars)
      setMsg(`Zapisano ${bars.length} świec dla ${key} (razem ${total}).`)
    } catch (e) {
      setMsg((e as Error).message)
    }
  }
  return (
    <section className="panel help">
      <h3>Świece z pliku (opcjonalnie)</h3>
      <p>
        Dodatek do NinjaTradera pobiera świece sam. Jeśli go nie używasz albo brakuje jakiegoś dnia, możesz wgrać świece 1m ręcznie. W NinjaTraderze: Tools → Historical Data → Export, format „Minute”.
      </p>
      <div className="form-row">
        <label>
          Instrument (root)
          <input value={root} onChange={(e) => setRoot(e.target.value)} placeholder="MES, MNQ, ES…" />
        </label>
        <label>
          Plik
          <input type="file" accept=".csv,.txt" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
      </div>
      {msg && <div className="notice">{msg}</div>}
    </section>
  )
}
