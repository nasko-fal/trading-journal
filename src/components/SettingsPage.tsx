import { DraftInput } from './Draft'
import { useState } from 'react'
import { db, exportBackup, importBackup, setSetting } from '../lib/db'
import { useRules, useSetting, useStrategy, useTrades } from '../lib/hooks'
import { accountValue, parseAmount, startFromReported, type AccountSettings, type ReportedBalances } from '../lib/accounts'
import { fmtTime, usd } from '../lib/stats'
import { TIME_ZONES, tzLabel, type Confirmation, type OpenWindow, type StrategySettings } from '../lib/strategy'
import { ReviewCutoffPicker } from './ReviewCutoff'
import { DataStoragePanel } from './DataStorage'

export function SettingsPage() {
  const rules = useRules()
  const [newRule, setNewRule] = useState('')
  const [msg, setMsg] = useState('')

  const addRule = async () => {
    const name = newRule.trim()
    if (!name) return
    await db.rules.add({ id: crypto.randomUUID(), name, active: true, order: rules.length ? Math.max(...rules.map((r) => r.order)) + 1 : 0 })
    setNewRule('')
  }
  const move = async (i: number, d: number) => {
    const a = rules[i], b = rules[i + d]
    if (!a || !b) return
    await db.transaction('rw', db.rules, async () => {
      await db.rules.update(a.id, { order: b.order })
      await db.rules.update(b.id, { order: a.order })
    })
  }
  const download = async () => {
    const blob = new Blob([await exportBackup()], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `dziennik-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const restore = async (f?: File) => {
    if (!f) return
    try {
      await importBackup(await f.text())
      setMsg('Przywrócono kopię zapasową.')
    } catch (e) {
      setMsg((e as Error).message)
    }
  }

  return (
    <div className="settings">
      <AccountsPanel />

      <StrategyPanel />

      <section className="panel">
        <h3>Twarde zasady (zaznaczane ręcznie)</h3>
        <p className="muted">Przy każdym trade zaznaczasz, czy zasada była spełniona. Trzymaj tu tylko kilka rzeczy, których nie wolno pominąć; wskaźniki (VWAP, pivoty, CVD…) zaznaczasz jako potwierdzenia przy trade. Wyłączona zasada nie liczy się do statystyk, ale stare oceny zostają. Aktywne zasady, potwierdzenia i okna bez wejść trafiają też do okna <b>Zasady przed wejściem</b> w NinjaTraderze (gdy folder jest połączony).</p>
        {rules.map((r, i) => (
          <div key={r.id} className="rule-edit">
            <input type="checkbox" checked={r.active} title="Aktywna" onChange={(e) => db.rules.update(r.id, { active: e.target.checked })} />
            <DraftInput className="grow" value={r.name} onSave={(v) => v.trim() && db.rules.update(r.id, { name: v.trim() })} />
            <DraftInput className="grow muted" value={r.description ?? ''} placeholder="opis (opcjonalnie)" onSave={(v) => db.rules.update(r.id, { description: v })} />
            <button onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
            <button onClick={() => move(i, 1)} disabled={i === rules.length - 1}>↓</button>
            <button onClick={() => confirmDelete(r.name) && db.rules.delete(r.id)}>Usuń</button>
          </div>
        ))}
        <div className="rule-edit">
          <input className="grow" value={newRule} placeholder="Nowa zasada, np. Trade zgodny z trendem z 15m" onChange={(e) => setNewRule(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addRule()} />
          <button className="primary" onClick={addRule}>Dodaj</button>
        </div>
      </section>

      <ConfirmationsPanel />

      <section className="panel">
        <h3>Data odcięcia ocen</h3>
        <p className="muted">Trade'y sprzed tej daty liczą się do wyniku, ale nie czekają na ocenę zasad i nie wchodzą do statystyk dyscypliny (chyba że je ocenisz).</p>
        <ReviewCutoffPicker />
      </section>

      <section className="panel">
        <h3>Prywatność</h3>
        <ul className="privacy">
          <li>Wszystkie dane (trade'y, oceny, notatki, świece) są zapisane <b>tylko na tym komputerze</b>: w przeglądarce i, jeśli włączysz, w pliku w Twoim folderze. Nie ma serwera, konta ani bazy danych.</li>
          <li>Strona ma wbudowaną blokadę (Content Security Policy): przeglądarka nie pozwoli jej połączyć się z żadnym innym adresem, więc dane nie mogą zostać nigdzie wysłane.</li>
          <li>Dostęp do folderu działa lokalnie: dziennik czyta z niego eksporty i (jeśli włączysz) zapisuje tam plik <code>dziennik-dane.json</code> z kopiami w <code>kopie\</code>.</li>
        </ul>
      </section>

      <DataStoragePanel />

      <section className="panel">
        <h3>Ręczna kopia zapasowa</h3>
        <p className="muted">Pobierz cały dziennik jako plik JSON (np. żeby przenieść go na inny komputer albo do innej przeglądarki) i przywróć go stąd.</p>
        <div className="toolbar">
          <button className="primary" onClick={download}>Pobierz kopię zapasową (JSON)</button>
          <label className="button">
            Przywróć z pliku
            <input type="file" accept=".json" hidden onChange={(e) => restore(e.target.files?.[0])} />
          </label>
          <button className="danger" onClick={async () => window.confirm("Usunąć wszystkie trade'y? Zasady i ustawienia zostaną.") && (await db.trades.clear())}>
            Usuń wszystkie trade'y
          </button>
        </div>
        {msg && <div className="notice">{msg}</div>}
      </section>
    </div>
  )
}

const confirmDelete = (name: string) => window.confirm(`Usunąć zasadę „${name}”? Oceny tej zasady w trade'ach przestaną się liczyć.`)

function StrategyPanel() {
  const s = useStrategy()
  const save = (patch: Partial<StrategySettings>) => setSetting('strategy', { ...s, ...patch })
  const setWin = (id: string, patch: Partial<OpenWindow>) => save({ openWindows: s.openWindows.map((w) => (w.id === id ? { ...w, ...patch } : w)) })
  return (
    <section className="panel">
      <h3>Sprawdzane automatycznie</h3>
      <p className="muted">Dziennik sam sprawdza te zasady na podstawie trade'u. Złamanie którejś oznacza trade jako niezgodny, bez klikania.</p>
      <div className="strategy-row">
        <label>Maksymalna strata na trade (USD, 0 = wyłączone)</label>
        <DraftInput className="num" inputMode="decimal" value={String(s.maxLossUsd)} onSave={(v) => {
          const n = parseFloat(v.replace(',', '.'))
          return save({ maxLossUsd: isNaN(n) || n < 0 ? 0 : n })
        }} />
        <label>bufor na poślizg</label>
        <DraftInput className="num" inputMode="decimal" value={String(s.maxLossBufferUsd)} onSave={(v) => {
          const n = parseFloat(v.replace(',', '.'))
          return save({ maxLossBufferUsd: isNaN(n) || n < 0 ? 0 : n })
        }} />
        <span className="muted small">trade jest niezgodny dopiero przy stracie większej niż limit + bufor</span>
      </div>
      <h4>Okna bez wejść</h4>
      <p className="muted small">Np. otwarcie rynku albo stała pora danych makro. Liczone w dni robocze, w czasie wybranej giełdy (zmiana czasu liczona sama).</p>
      {s.openWindows.map((w) => (
        <div key={w.id} className="strategy-row">
          <input type="checkbox" title="Włączone" checked={w.active} onChange={(e) => setWin(w.id, { active: e.target.checked })} />
          <DraftInput className="name" value={w.name} onSave={(v) => v.trim() && setWin(w.id, { name: v.trim() })} />
          <span>bez wejść przez</span>
          <DraftInput className="num" inputMode="numeric" value={String(w.minutes)} onSave={(v) => setWin(w.id, { minutes: Math.min(1440, Math.max(0, parseInt(v) || 0)) })} />
          <span>min od godz.</span>
          <input type="time" value={w.time} onChange={(e) => e.target.value && setWin(w.id, { time: e.target.value })} />
          <span>czasu</span>
          <select value={w.tz} onChange={(e) => setWin(w.id, { tz: e.target.value })}>
            {!TIME_ZONES.some((z) => z.tz === w.tz) && <option value={w.tz}>{tzLabel(w.tz)}</option>}
            {TIME_ZONES.map((z) => <option key={z.tz} value={z.tz}>{z.label}</option>)}
          </select>
          <button onClick={() => window.confirm(`Usunąć okno „${w.name}”?`) && save({ openWindows: s.openWindows.filter((x) => x.id !== w.id) })}>Usuń</button>
        </div>
      ))}
      <button onClick={() => save({ openWindows: [...s.openWindows, { id: crypto.randomUUID().slice(0, 8), name: 'Nowe okno', tz: 'America/New_York', time: '08:30', minutes: 5, active: true }] })}>+ Dodaj okno</button>
    </section>
  )
}

function ConfirmationsPanel() {
  const s = useStrategy()
  const [name, setName] = useState('')
  const list = s.confirmations
  const save = (confirmations: Confirmation[]) => setSetting('strategy', { ...s, confirmations })
  const patch = (id: string, p: Partial<Confirmation>) => save(list.map((c) => (c.id === id ? { ...c, ...p } : c)))
  const move = (i: number, d: number) => {
    const next = [...list]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    return save(next)
  }
  const add = async () => {
    const n = name.trim()
    if (!n) return
    await save([...list, { id: crypto.randomUUID().slice(0, 8), name: n, active: true }])
    setName('')
  }
  return (
    <section className="panel">
      <h3>Potwierdzenia (zaznaczane przy trade, do statystyk)</h3>
      <p className="muted">Narzędzia i sygnały, które widzisz przed wejściem. Nie wpływają na zgodność trade'u, służą do statystyk na Pulpicie i w Spostrzeżeniach. Wyłączone znika z trade'u, ale stare zaznaczenia dalej się liczą.</p>
      {list.map((c, i) => (
        <div key={c.id} className="rule-edit">
          <input type="checkbox" title="Pokazuj przy trade" checked={c.active} onChange={(e) => patch(c.id, { active: e.target.checked })} />
          <DraftInput className="grow" value={c.name} onSave={(v) => v.trim() && patch(c.id, { name: v.trim() })} />
          <DraftInput className="grow muted" value={c.hint ?? ''} placeholder="opis (opcjonalnie)" onSave={(v) => patch(c.id, { hint: v.trim() || undefined })} />
          <button onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
          <button onClick={() => move(i, 1)} disabled={i === list.length - 1}>↓</button>
          <button onClick={() => window.confirm(`Usunąć potwierdzenie „${c.name}”? Zaznaczenia przy trade'ach przestaną być widoczne w statystykach.`) && save(list.filter((x) => x.id !== c.id))}>Usuń</button>
        </div>
      ))}
      <div className="rule-edit">
        <input className="grow" value={name} placeholder="Nowe potwierdzenie, np. Order block" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="primary" onClick={add}>Dodaj</button>
      </div>
    </section>
  )
}

function AccountsPanel() {
  const trades = useTrades() ?? []
  const settings = useSetting<AccountSettings>('accounts', {})
  const reported = useSetting<ReportedBalances>('accountReported', {})
  const names = [...new Set([...trades.map((t) => t.account), ...Object.keys(reported)])].sort()
  const setStart = (a: string, start?: number) => setSetting('accounts', { ...settings, [a]: { ...settings[a], start } })
  const setReported = (a: string, cash?: number) => {
    const next = { ...reported }
    if (cash === undefined) delete next[a]
    else next[a] = { cash, at: Date.now(), source: 'manual' }
    return setSetting('accountReported', next)
  }
  const amount = (v: string) => {
    const n = parseAmount(v)
    return v.trim() === '' || isNaN(n) ? undefined : n
  }
  return (
    <section className="panel">
      <h3>Konta</h3>
      <p className="muted">
        Wartość konta = saldo startowe + wynik netto trade'ów z dziennika. Saldo wg platformy przychodzi samo z dodatku NinjaTradera
        (plik <code>accounts.csv</code> w folderze) albo możesz je wpisać ręcznie. Różnica oznacza, że w dzienniku brakuje części
        trade'ów (np. sprzed importu) albo opłat, wypłat czy resetu konta.
      </p>
      {!names.length && <p className="muted">Brak kont. Zaimportuj trade'y, a konta pojawią się tutaj.</p>}
      {names.length > 0 && (
        <table className="compare accounts">
          <thead>
            <tr><th>Konto</th><th>Saldo startowe</th><th>Wynik w dzienniku</th><th>Wartość konta</th><th>Saldo wg platformy</th><th>Różnica</th><th></th></tr>
          </thead>
          <tbody>
            {names.map((a) => {
              const v = accountValue(a, trades, settings, reported)
              const fit = startFromReported(v)
              return (
                <tr key={a}>
                  <td>{a}</td>
                  <td>
                    <DraftInput className="num" inputMode="decimal" placeholder="np. 50000" value={v.start?.toString() ?? ''}
                      onSave={(x) => amount(x) !== v.start && setStart(a, amount(x))} />
                  </td>
                  <td className={v.net > 0 ? 'pos' : v.net < 0 ? 'neg' : ''}>{usd(v.net)}</td>
                  <td>{v.computed !== undefined ? usd(v.computed) : '—'}</td>
                  <td>
                    <DraftInput className="num" inputMode="decimal" placeholder="z platformy" value={v.reported?.cash?.toString() ?? ''}
                      onSave={(x) => amount(x) !== v.reported?.cash && setReported(a, amount(x))} />
                    {v.reported && (
                      <div className="muted small">{v.reported.source === 'ninjatrader' ? 'NinjaTrader' : 'wpisane'}, {fmtTime(v.reported.at)}</div>
                    )}
                  </td>
                  <td className={v.diff ? 'warn-text' : ''}>{v.diff !== undefined ? usd(v.diff) : '—'}</td>
                  <td>
                    {fit !== undefined && fit !== v.start && (
                      <button title="Ustaw saldo startowe tak, żeby wartość konta zgadzała się z platformą" onClick={() => setStart(a, fit)}>
                        Dopasuj start ({usd(fit)})
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}
