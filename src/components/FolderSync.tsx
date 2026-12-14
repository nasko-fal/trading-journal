import { useEffect, useState } from 'react'
import { useSetting } from '../lib/hooks'
import {
  folderPermission, folderSyncSupported, forgetFolder, getFolder, pickFolder, requestFolderPermission, syncFolder, writeRulesFile, type SyncResult,
} from '../lib/folderSync'
import { fmtTime, usd } from '../lib/stats'
import { db, type MergeResult } from '../lib/db'
import { syncDataFile } from '../lib/dataFile'

const INTERVAL_MS = 10_000

function notify(title: string, body: string, onClick?: () => void) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const n = new Notification(title, { body, tag: title })
  n.onclick = () => {
    window.focus()
    onClick?.()
    n.close()
  }
}

const sideLabel = (s: string) => (s === 'long' ? 'Long' : 'Short')

/** Runs once per app session: auto-sync on load and every minute while the tab is open. */
export function useAutoSync(go: (h: string) => void) {
  const [needsClick, setNeedsClick] = useState(false)
  const [toast, setToast] = useState('')
  const [toastTarget, setToastTarget] = useState('trades?filter=unreviewed')
  const announce = async (r: SyncResult) => {
    for (const p of r.newOpen) {
      // only fresh positions (not ones found when opening the journal hours later)
      if (Date.now() - p.entryTime > 15 * 60_000) continue
      notify(`Nowa pozycja: ${p.root} ${sideLabel(p.side)} ×${p.qty}`, 'Oceń zasady, póki jesteś w trade.')
      setToast(`Nowa pozycja ${p.root} – oceń zasady`)
      setToastTarget('dashboard')
    }
    for (const p of r.scaledIn) {
      const last = p.executions?.at(-1)
      const added = last ? ` +${last.qty} @ ${last.price}` : ''
      notify(`Dołożono: ${p.root} ${sideLabel(p.side)} ×${p.qty}`, `Dołożenie${added}, średnia ${p.avgPrice.toFixed(2)}. Czy było zgodne z planem?`)
      setToast(`Dołożono do ${p.root}${added} – teraz ×${p.qty}`)
      setToastTarget('dashboard')
    }
    if (r.newTradeIds.length) {
      const trades = (await db.trades.bulkGet(r.newTradeIds)).filter((t) => t !== undefined)
      const fresh = trades.filter((t) => Date.now() - t.exitTime < 15 * 60_000)
      if (fresh.length === 1) {
        const t = fresh[0]
        const net = t.pnl - (t.fees ?? 0)
        notify(`Trade zamknięty: ${t.root} ${usd(net)}`, 'Kliknij, żeby dopisać notatkę.', () => go(`trade/${encodeURIComponent(t.id)}`))
        setToast(`Trade zamknięty: ${usd(net)} – dopisz notatkę`)
        setToastTarget(`trade/${encodeURIComponent(t.id)}`)
      } else if (r.newTrades) {
        setToast(`Nowe trade'y z folderu: ${r.newTrades}`)
        setToastTarget('trades?filter=unreviewed')
      }
    }
  }
  const announceMerge = async (r: MergeResult | null) => {
    if (!r || !(r.added || r.reviews || r.thoughts || r.insights)) return
    setToast(`Wczytano z pliku danych: trade'y ${r.added}, oceny ${r.reviews}${r.thoughts ? `, wpisy z notatnika ${r.thoughts}` : ''}${r.insights ? `, spostrzeżenia ${r.insights}` : ''}`)
    setToastTarget('trades')
  }
  useEffect(() => {
    if (!folderSyncSupported()) return
    let stop = false
    let merged = false
    const run = async () => {
      const h = await getFolder()
      if (!h || stop) return
      const perm = await folderPermission(h)
      if (perm !== 'granted') {
        setNeedsClick(true)
        return
      }
      setNeedsClick(false)
      // once per session: pull in the data file (another browser, other days), then save back what this one has
      if (!merged) {
        merged = true
        await announceMerge(await syncDataFile(h))
      }
      await announce(await syncFolder(h))
      await writeRulesFile(h).catch(() => {}) // read-only folder: the AddOn keeps its last rules
    }
    run()
    const id = window.setInterval(run, INTERVAL_MS)
    return () => {
      stop = true
      window.clearInterval(id)
    }
  }, [])
  const resume = async () => {
    const h = await getFolder()
    if (!h) return
    if ((await requestFolderPermission(h)) === 'granted') {
      setNeedsClick(false)
      await announceMerge(await syncDataFile(h))
      const r = await syncFolder(h)
      await writeRulesFile(h).catch(() => {})
      if (r.newTrades || r.newOpen.length || r.scaledIn.length) await announce(r)
      else setToast('Folder zsynchronizowany')
    }
  }
  return { needsClick, resume, toast, toastTarget, clearToast: () => setToast('') }
}

export function FolderSyncPanel() {
  const last = useSetting<(SyncResult & { at: number }) | null>('folderLastSync', null)
  const handle = useSetting<{ name: string } | undefined>('folderHandle', undefined)
  const [msg, setMsg] = useState('')

  if (!folderSyncSupported())
    return (
      <section className="panel">
        <h3>Automatyczny import z folderu</h3>
        <p className="muted">Ta przeglądarka nie obsługuje dostępu do folderów. Otwórz dziennik w Chrome albo Edge.</p>
      </section>
    )

  const connect = async () => {
    try {
      const h = await pickFolder()
      const r = await syncFolder(h)
      await writeRulesFile(h).catch(() => {})
      setMsg(describe(r))
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setMsg((e as Error).message)
    }
  }
  const syncNow = async () => {
    const h = await getFolder()
    if (!h) return
    if ((await requestFolderPermission(h)) !== 'granted') return setMsg('Brak dostępu do folderu.')
    setMsg(describe(await syncFolder(h)))
  }

  return (
    <section className="panel">
      <h3>Automatyczny import z folderu</h3>
      <p className="muted">
        Wskaż folder <code>Dokumenty\NinjaTrader 8\journal</code>, do którego zapisuje dodatek <b>TradeJournalExporter</b> (instrukcja w README).
        Dziennik sprawdza go przy każdym otwarciu i co minutę. Możesz też wrzucać tam ręczne eksporty CSV z Tradovate lub Ninji.
      </p>
      <div className="toolbar">
        <button className="primary" onClick={connect}>{handle ? 'Zmień folder' : 'Połącz folder'}</button>
        {handle && <button onClick={syncNow}>Synchronizuj teraz</button>}
        {handle && <button onClick={() => forgetFolder()}>Odłącz</button>}
        {handle && <span className="muted">Folder: <b>{handle.name}</b></span>}
        <NotifyButton />
      </div>
      {last && <p className="muted small">Ostatnia synchronizacja: {fmtTime(last.at)}. {describe(last)}</p>}
      {msg && <div className="notice">{msg}</div>}
    </section>
  )
}

function describe(r: SyncResult) {
  const parts = [`nowe trade'y: ${r.newTrades}`, `pliki świec: ${r.barFiles}`]
  if (r.otherFiles) parts.push(`inne eksporty: ${r.otherFiles}`)
  if (r.errors.length) parts.push(`błędy: ${r.errors.join('; ')}`)
  return parts.join(', ')
}

function NotifyButton() {
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'denied'))
  if (!('Notification' in window)) return null
  if (perm === 'granted') return <span className="muted small">🔔 Powiadomienia włączone</span>
  if (perm === 'denied') return <span className="muted small">🔕 Powiadomienia zablokowane w ustawieniach strony</span>
  return <button onClick={async () => setPerm(await Notification.requestPermission())}>🔔 Włącz powiadomienia</button>
}
