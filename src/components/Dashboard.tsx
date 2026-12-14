import { useEffect, useMemo, useState } from 'react'
import { useReviewFrom, useRules, useTrades, useStrategy, useSetting, useStatsBasis } from '../lib/hooks'
import { accountValue, type AccountValue, type AccountSettings, type ReportedBalances } from '../lib/accounts'
import { ReviewCutoffBanner } from './ReviewCutoff'
import { compliance, computeStats, net, pct, usd, type StatsBasis } from '../lib/stats'
import { Calendar } from './Calendar'
import { CHART_KINDS, PerformanceChart, type ChartKind } from './PerformanceChart'
import { Breakdown, FilterBar, Heatmap, useFilters } from './Analysis'
import { applyFilters, equityAndDrawdown, streaks } from '../lib/analysis'
import type { Trade } from '../lib/types'
import { autoChecks, type Confirmation } from '../lib/strategy'

export function Dashboard({ go }: { go: (h: string) => void }) {
  const all = useTrades()
  const rules = useRules()
  const reviewFrom = useReviewFrom()
  const strategy = useStrategy()
  const accountSettings = useSetting<AccountSettings>('accounts', {})
  const reported = useSetting<ReportedBalances>('accountReported', {})
  const [basis, setBasis] = useStatsBasis()
  const [account, setAccount] = useState('')
  const [review, setReview] = useState<'' | 'reviewed' | 'unreviewed'>(() => (localStorage.getItem('dashReview') as '' | 'reviewed' | 'unreviewed') || '')
  const accounts = useMemo(() => [...new Set((all ?? []).map((t) => t.account))].sort(), [all])
  const [filters, setFilters] = useFilters()
  const [stickyEl, stickyRef] = useState<HTMLDivElement | null>(null)
  const stuck = useStuck(stickyEl)
  const [chart, setChart] = useState<ChartKind>(() => (localStorage.getItem('dashChart') as ChartKind) || 'equity')
  const trades = useMemo(
    () =>
      applyFilters(all ?? [], filters).filter((t) => {
        if (account && t.account !== account) return false
        if (!review) return true
        const c = compliance(t, rules, reviewFrom, strategy)
        return review === 'reviewed' ? c === 'ok' || c === 'broken' : c === 'unreviewed'
      }),
    [all, filters, account, review, rules, reviewFrom, strategy],
  )
  if (all === undefined) return null
  if (!all.length)
    return (
      <div className="empty">
        <h2>Witaj w dzienniku</h2>
        <p>Nie masz jeszcze żadnych trade'ów. Zacznij od importu raportu z Tradovate lub NinjaTradera.</p>
        <button className="primary" onClick={() => go('import')}>Importuj trade'y</button>
      </div>
    )

  const s = computeStats(trades, basis)
  const groups: Record<string, Trade[]> = { ok: [], broken: [], unreviewed: [], skipped: [] }
  for (const t of trades) groups[compliance(t, rules, reviewFrom, strategy)].push(t)
  const ok = computeStats(groups.ok, basis)
  const broken = computeStats(groups.broken, basis)
  const reviewed = groups.ok.length + groups.broken.length
  const activeRules = rules.filter((r) => r.active)
  const { maxDrawdown } = equityAndDrawdown(trades, basis)
  const streak = streaks(trades, basis)

  return (
    <div className="dashboard">
      <ReviewCutoffBanner />
      <div ref={stickyRef} className={`sticky-filters${stuck ? ' stuck' : ''}`}>
      <div className="toolbar">
        <select value={account} onChange={(e) => setAccount(e.target.value)}>
          <option value="">Wszystkie konta</option>
          {accounts.map((a) => <option key={a}>{a}</option>)}
        </select>
        <div className="segmented">
          {([['', 'Wszystkie'], ['reviewed', 'Tylko ocenione'], ['unreviewed', 'Tylko nieocenione']] as const).map(([v, label]) => (
            <button
              key={v}
              className={review === v ? 'active' : ''}
              onClick={() => {
                setReview(v)
                localStorage.setItem('dashReview', v)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="segmented" title="Na czym liczyć win rate, średnie i profit factor. Brutto = jak panel NinjaTradera i firmy propowej.">
          {([['gross', 'Statystyki brutto'], ['net', 'netto']] as const).map(([v, label]) => (
            <button key={v} className={basis === v ? 'active' : ''} onClick={() => setBasis(v)}>
              {label}
            </button>
          ))}
        </div>
        {groups.unreviewed.length > 0 && (
          <button onClick={() => go('trades?filter=unreviewed')} className="warn">
            {groups.unreviewed.length} trade'ów czeka na ocenę zasad →
          </button>
        )}
      </div>
      <FilterBar trades={all} filters={filters} onChange={setFilters} />
      </div>

      <section className="cards">
        <AccountCard values={(account ? [account] : accounts).map((a) => accountValue(a, all, accountSettings, reported))} go={go} />
        <Card label="Wynik netto" value={usd(s.net)} tone={s.net} sub={`brutto ${usd(s.gross)}, opłaty ${usd(-s.fees)}`} />
        <Card label="Trade'y" value={String(s.count)} />
        <Card label="Win rate" value={pct(s.winRate)} sub={`${s.wins} W / ${s.losses} L`} />
        <Card label="Profit factor" value={isFinite(s.profitFactor) ? s.profitFactor.toFixed(2) : '∞'} />
        <Card label="Śr. zysk / strata" value={`${usd(s.avgWin)} / ${usd(s.avgLoss)}`} />
        <Card label="Oczekiwana wartość" value={usd(s.expectancy)} tone={s.expectancy} sub={s.avgR !== undefined ? `śr. ${s.avgR.toFixed(2)}R` : 'na trade'} />
        <Card label="Max drawdown" value={usd(maxDrawdown)} tone={maxDrawdown} sub="od szczytu krzywej" />
        <Card label="Najdłuższe serie" value={`${streak.wins} W / ${streak.losses} L`} sub="z rzędu" />
      </section>

      <section className="panel">
        <h3>
          <div className="segmented">
            {CHART_KINDS.map(([k, label]) => (
              <button key={k} className={chart === k ? 'active' : ''} onClick={() => { setChart(k); localStorage.setItem('dashChart', k) }}>{label}</button>
            ))}
          </div>
          <span className="muted small">{basis === 'gross' ? 'brutto' : 'netto'}, {trades.length} trade'ów</span>
        </h3>
        <PerformanceChart trades={trades} kind={chart} basis={basis} />
      </section>

      <Breakdown trades={trades} basis={basis} filters={filters} onFilter={setFilters} />
      <Heatmap trades={trades} basis={basis} filters={filters} onFilter={setFilters} />

      <section className="panel">
        <h3>Dyscyplina</h3>
        <div className="discipline">
          <div className="big">
            <div className="label">Trade'y zgodne ze wszystkimi zasadami</div>
            <div className="value">{reviewed ? pct(groups.ok.length / reviewed) : '—'}</div>
            <div className="sub">{groups.ok.length} z {reviewed} ocenionych</div>
          </div>
          <table className="compare">
            <thead>
              <tr><th></th><th>Z zasadami</th><th>Bez zasad</th></tr>
            </thead>
            <tbody>
              <tr><td>Trade'y</td><td>{ok.count}</td><td>{broken.count}</td></tr>
              <tr><td>Wynik</td><td className={cls(ok.net)}>{usd(ok.net)}</td><td className={cls(broken.net)}>{usd(broken.net)}</td></tr>
              <tr><td>Win rate</td><td>{pct(ok.winRate)}</td><td>{pct(broken.winRate)}</td></tr>
              <tr><td>Śr. na trade</td><td className={cls(ok.expectancy)}>{usd(ok.expectancy)}</td><td className={cls(broken.expectancy)}>{usd(broken.expectancy)}</td></tr>
            </tbody>
          </table>
          <table className="compare">
            <thead>
              <tr><th>Zasada</th><th>Przestrzegana</th><th>Wynik gdy złamana</th></tr>
            </thead>
            <tbody>
              {activeRules.map((r) => {
                const marked = trades.filter((t) => t.rules?.[r.id] !== undefined)
                const kept = marked.filter((t) => t.rules[r.id])
                const brokenPnl = marked.filter((t) => !t.rules[r.id]).reduce((a, t) => a + net(t), 0)
                return (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>{marked.length ? pct(kept.length / marked.length) : '—'}</td>
                    <td className={cls(brokenPnl)}>{usd(brokenPnl)}</td>
                  </tr>
                )
              })}
              {autoChecks(trades[0] ?? all[0], strategy).map((a) => {
                const res = trades.map((t) => ({ t, ok: autoChecks(t, strategy).find((x) => x.id === a.id)?.ok ?? true }))
                const kept = res.filter((r) => r.ok).length
                const brokenPnl = res.filter((r) => !r.ok).reduce((x, r) => x + net(r.t), 0)
                return (
                  <tr key={a.id}>
                    <td>{a.name} <span className="muted small">(auto)</span></td>
                    <td>{res.length ? pct(kept / res.length) : '—'}</td>
                    <td className={cls(brokenPnl)}>{usd(brokenPnl)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Confirmations trades={trades} basis={basis} list={strategy.confirmations} />

      <section className="panel">
        <h3>Kalendarz P&L</h3>
        <Calendar trades={trades} go={go} />
      </section>
    </div>
  )
}

const cls = (n: number) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '')

function Card({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: number }) {
  return (
    <div className="card">
      <div className="label">{label}</div>
      <div className={`value ${tone !== undefined ? cls(tone) : ''}`}>{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  )
}

/** Account value = starting balance + net P&L, compared with the balance the platform reports. */
function AccountCard({ values, go }: { values: AccountValue[]; go: (h: string) => void }) {
  const known = values.filter((v) => v.reported || v.computed !== undefined)
  if (!known.length)
    return (
      <div className="card clickable" onClick={() => go('settings')} title="Ustaw saldo startowe konta">
        <div className="label">Wartość konta</div>
        <div className="value">—</div>
        <div className="sub">Ustaw saldo startowe w Ustawieniach →</div>
      </div>
    )
  const value = known.reduce((s, v) => s + (v.reported?.cash ?? v.computed!), 0)
  const diff = known.reduce((s, v) => s + (v.diff ?? 0), 0)
  const one = values.length === 1 ? values[0] : undefined
  const sub = one
    ? one.start !== undefined
      ? `start ${usd(one.start)} ${one.net >= 0 ? '+' : '−'} ${usd(Math.abs(one.net))}`
      : 'saldo z NinjaTradera'
    : `${known.length} z ${values.length} kont`
  return (
    <div className="card clickable" onClick={() => go('settings')} title="Salda kont: Ustawienia → Konta">
      <div className="label">Wartość konta</div>
      <div className="value">{usd(value)}</div>
      <div className="sub">{sub}</div>
      {Math.abs(diff) >= 0.01 && <div className="sub warn-text">różnica z platformą: {usd(diff)}</div>}
    </div>
  )
}

/** Which confirmations (and how many at once) the winning trades had. */
function Confirmations({ trades, basis, list }: { trades: Trade[]; basis: StatsBasis; list: Confirmation[] }) {
  const marked = trades.filter((t) => t.confirmations?.length)
  if (!marked.length) return null
  const row = (label: string, list: Trade[]) => {
    const st = computeStats(list, basis)
    return (
      <tr key={label}>
        <td>{label}</td>
        <td>{st.count}</td>
        <td>{st.count ? pct(st.winRate) : '—'}</td>
        <td className={cls(st.expectancy)}>{st.count ? usd(st.expectancy) : '—'}</td>
      </tr>
    )
  }
  const n = (t: Trade) => t.confirmations?.length ?? 0
  return (
    <section className="panel">
      <h3>Potwierdzenia</h3>
      <p className="muted small">Na podstawie {marked.length} trade'ów z zaznaczonymi potwierdzeniami. Pokazuje, które narzędzia i ile naraz faktycznie poprawiają wynik.</p>
      <div className="conf-grid">
        <table className="compare">
          <thead><tr><th>Potwierdzenie</th><th>Trade'y</th><th>Win rate</th><th>Śr. na trade</th></tr></thead>
          <tbody>{list.map((c) => row(c.name, marked.filter((t) => t.confirmations!.includes(c.id))))}</tbody>
        </table>
        <table className="compare">
          <thead><tr><th>Ile potwierdzeń</th><th>Trade'y</th><th>Win rate</th><th>Śr. na trade</th></tr></thead>
          <tbody>
            {row('1', marked.filter((t) => n(t) === 1))}
            {row('2', marked.filter((t) => n(t) === 2))}
            {row('3', marked.filter((t) => n(t) === 3))}
            {row('4 i więcej', marked.filter((t) => n(t) >= 4))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** True while a `position: sticky` element is pinned below the top bar (used to show its shadow only then). */
function useStuck(el: HTMLElement | null) {
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    if (!el) return
    const check = () => {
      const top = parseFloat(getComputedStyle(el).top) || 0
      setStuck(window.scrollY > 0 && el.getBoundingClientRect().top <= top + 0.5)
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    return () => {
      window.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
    }
  }, [el])
  return stuck
}
