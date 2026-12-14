import { useState } from 'react'
import { useDueInsightCount, useHashRoute, useSetting } from './lib/hooks'
import type { DataFileStatus } from './lib/dataFile'
import { ThemeContext, type Theme } from './components/chartTheme'
import { Dashboard } from './components/Dashboard'
import { TradesList } from './components/TradesList'
import { TradeDetail } from './components/TradeDetail'
import { ImportPage } from './components/ImportPage'
import { SettingsPage } from './components/SettingsPage'
import { StrategiesPage } from './components/StrategiesPage'
import { useAutoSync } from './components/FolderSync'
import { OpenPositions } from './components/OpenPositions'
import { InstrumentChart } from './components/InstrumentChart'
import { Notebook } from './components/Notebook'
import { InsightsPage } from './components/InsightsPage'
import { HelpPage } from './components/HelpPage'

const TABS = [
  ['dashboard', 'Pulpit'],
  ['trades', "Trade'y"],
  ['chart', 'Wykres'],
  ['notebook', 'Notatnik'],
  ['insights', 'Spostrzeżenia'],
  ['strategies', 'Strategie'],
  ['import', 'Import'],
  ['settings', 'Ustawienia'],
  ['help', 'Pomoc'],
] as const

export default function App() {
  const [route, go] = useHashRoute()
  const sync = useAutoSync(go)
  const dueInsights = useDueInsightCount()
  const fileStatus = useSetting<DataFileStatus | null>('dataFileStatus', null)
  const [theme, setThemeState] = useState<Theme>(() => {
    const t = (localStorage.getItem('theme') as Theme) || 'dark'
    document.documentElement.dataset.theme = t // set before charts read the CSS variables
    return t
  })
  const setTheme = (t: Theme) => {
    document.documentElement.dataset.theme = t
    localStorage.setItem('theme', t)
    setThemeState(t)
  }
  const [path, query = ''] = route.split('?')
  const [page, arg] = path.split('/')
  return (
    <ThemeContext.Provider value={theme}>
    <div className="app">
      <header className="topbar">
        <div className="brand">📒 Dziennik tradingowy</div>
        <nav>
          {TABS.map(([id, label]) => (
            <a key={id} href={`#/${id}`} className={page === id || (page === 'trade' && id === 'trades') ? 'active' : ''}>
              {label}
              {id === 'insights' && dueInsights > 0 && <span className="nav-badge" title="Wpisy czekające na powrót">{dueInsights}</span>}
            </a>
          ))}
        </nav>
        <div className="sync">
          {sync.needsClick && <button className="warn" onClick={sync.resume}>↻ Synchronizuj folder</button>}
          {fileStatus && !fileStatus.ok && (
            <button className="warn" title={fileStatus.error} onClick={() => go('settings')}>⚠ Plik z danymi nie zapisuje się</button>
          )}
          {sync.toast && (
            <button className="toast" onClick={() => { sync.clearToast(); go(sync.toastTarget) }}>{sync.toast} →</button>
          )}
          <button className="theme" title="Zmień motyw" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? '☀️ Jasny' : '🌙 Ciemny'}
          </button>
        </div>
      </header>
      <main>
        <OpenPositions />
        {page === 'dashboard' && <Dashboard go={go} />}
        {page === 'trades' && <TradesList key={query} go={go} query={new URLSearchParams(query)} />}
        {page === 'trade' && arg && <TradeDetail id={decodeURIComponent(arg)} go={go} />}
        {page === 'chart' && (
          <InstrumentChart key={`${arg ?? ''}?${query}`} root={arg ? decodeURIComponent(arg) : undefined} focus={new URLSearchParams(query).get('focus') ?? undefined} go={go} />
        )}
        {page === 'notebook' && <Notebook go={go} />}
        {page === 'insights' && <InsightsPage />}
        {page === 'strategies' && <StrategiesPage />}
        {page === 'import' && <ImportPage go={go} />}
        {page === 'settings' && <SettingsPage />}
        {page === 'help' && <HelpPage />}
      </main>
    </div>
    </ThemeContext.Provider>
  )
}
