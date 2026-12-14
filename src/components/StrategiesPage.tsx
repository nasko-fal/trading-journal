import { useMemo, useState } from 'react'
import { DraftInput, DraftTextarea } from './Draft'
import { setSetting } from '../lib/db'
import { useRules, useSetting, useStrategy, useTrades } from '../lib/hooks'
import {
  CATEGORIES, ELEMENT_STATUS, IDEA_STATUS, emptyStrategy, seedStrategy, strategyFromFile, strategyToFile,
  type ElementStatus, type Idea, type IdeaStatus, type StrategyDoc, type StrategyElement,
} from '../lib/playbook'
import { autoChecks, type StrategySettings } from '../lib/strategy'
import { computeStats, net, pct, usd } from '../lib/stats'
import type { Rule, Trade } from '../lib/types'

type Tab = 'plan' | 'elements' | 'ideas'

export function StrategiesPage() {
  const stored = useSetting<StrategyDoc[] | null>('playbook', null)
  const seed = useMemo(() => [seedStrategy()], [])
  const docs = stored ?? seed
  const [currentId, setCurrentId] = useState('')
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('playbookTab') as Tab) || 'plan')
  const doc = docs.find((d) => d.id === currentId) ?? docs[0]

  const saveAll = (next: StrategyDoc[]) => setSetting('playbook', next)
  const save = (patch: Partial<StrategyDoc>) => saveAll(docs.map((d) => (d.id === doc.id ? { ...d, ...patch, updatedAt: Date.now() } : d)))
  const addStrategy = () => {
    const name = window.prompt('Nazwa nowej strategii', 'Nowa strategia')?.trim()
    if (!name) return
    const d = emptyStrategy(name)
    saveAll([...docs, d])
    setCurrentId(d.id)
  }
  const [msg, setMsg] = useState('')
  const exportFile = () => {
    const blob = new Blob([strategyToFile(doc)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `strategia-${doc.name.toLowerCase().replace(/[^a-z0-9ąćęłńóśźż]+/g, '-')}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const importFile = async (f?: File) => {
    if (!f) return
    try {
      const d = strategyFromFile(await f.text())
      const same = docs.find((x) => x.id === d.id)
      // the untouched starting template is simply replaced
      if (same && stored && !window.confirm(`Strategia „${same.name}” już jest. Zastąpić ją wersją z pliku? (Anuluj = dodaj jako nową)`)) d.id = crypto.randomUUID()
      saveAll(docs.some((x) => x.id === d.id) ? docs.map((x) => (x.id === d.id ? d : x)) : [...docs, d])
      setCurrentId(d.id)
      setMsg(`Zaimportowano „${d.name}”.`)
    } catch (e) {
      setMsg((e as Error).message)
    }
  }
  const removeStrategy = () => {
    if (docs.length < 2 || !window.confirm(`Usunąć strategię „${doc.name}” z opisem, elementami i pomysłami?`)) return
    saveAll(docs.filter((d) => d.id !== doc.id))
    setCurrentId('')
  }

  return (
    <div className="playbook">
      <div className="toolbar">
        {docs.length > 1 && (
          <select value={doc.id} onChange={(e) => setCurrentId(e.target.value)}>
            {docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
        <DraftInput key={doc.id} className="title-input" value={doc.name} onSave={(v) => v.trim() && save({ name: v.trim() })} />
        <div className="segmented">
          {([['plan', 'Opis'], ['elements', `Elementy (${doc.elements.length})`], ['ideas', `Pomysły (${doc.ideas.filter((i) => i.status === 'open' || i.status === 'testing').length})`]] as const).map(([v, label]) => (
            <button key={v} className={tab === v ? 'active' : ''} onClick={() => { setTab(v); localStorage.setItem('playbookTab', v) }}>{label}</button>
          ))}
        </div>
        <span className="grow" />
        <button onClick={addStrategy}>+ Nowa strategia</button>
        <button onClick={exportFile} title="Zapisz tę strategię do pliku JSON">Eksportuj</button>
        <label className="button" title="Wczytaj strategię z pliku JSON">
          Importuj
          <input type="file" accept=".json" hidden onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {docs.length > 1 && <button className="danger" onClick={removeStrategy}>Usuń</button>}
      </div>
      {msg && <div className="notice">{msg}</div>}
      <p className="muted small">Strategie są zapisane tylko na tym komputerze (w przeglądarce i w pliku danych w Twoim folderze). Żeby przenieść strategię gdzie indziej, użyj Eksportuj / Importuj.</p>
      {tab === 'plan' && <Plan doc={doc} save={save} />}
      {tab === 'elements' && <Elements doc={doc} save={save} />}
      {tab === 'ideas' && <Ideas doc={doc} save={save} />}
    </div>
  )
}

type Props = { doc: StrategyDoc; save: (p: Partial<StrategyDoc>) => void }

function Plan({ doc, save }: Props) {
  return (
    <div className="plan-grid">
      {doc.sections.map((s) => (
        <section key={s.id} className="panel">
          <h3>{s.title}</h3>
          <AutoText
            key={doc.id + s.id}
            value={s.body}
            placeholder={s.hint}
            onSave={(body) => save({ sections: doc.sections.map((x) => (x.id === s.id ? { ...x, body } : x)) })}
          />
        </section>
      ))}
    </div>
  )
}

function Elements({ doc, save }: Props) {
  const trades = useTrades()
  const rules = useRules()
  const strategy = useStrategy()
  const live = useMemo(() => trades ?? [], [trades])
  const [filter, setFilter] = useState<ElementStatus | ''>('')
  const update = (id: string, patch: Partial<StrategyElement>) => save({ elements: doc.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)) })
  const remove = (e: StrategyElement) => window.confirm(`Usunąć „${e.name}”?`) && save({ elements: doc.elements.filter((x) => x.id !== e.id) })
  const add = (category: string) =>
    save({ elements: [...doc.elements, { id: crypto.randomUUID(), category, name: 'Nowy element', note: '', status: 'idea' }] })
  const cats = [...new Set([...CATEGORIES, ...doc.elements.map((e) => e.category)])]
  const counts = Object.fromEntries((Object.keys(ELEMENT_STATUS) as ElementStatus[]).map((s) => [s, doc.elements.filter((e) => e.status === s).length]))

  return (
    <>
      <div className="toolbar small">
        <span className="muted">Pokaż:</span>
        <button className={filter === '' ? 'active' : ''} onClick={() => setFilter('')}>Wszystkie</button>
        {(Object.keys(ELEMENT_STATUS) as ElementStatus[]).map((s) => (
          <button key={s} className={filter === s ? 'active' : ''} title={ELEMENT_STATUS[s].hint} onClick={() => setFilter(s)}>
            {ELEMENT_STATUS[s].label} ({counts[s]})
          </button>
        ))}
      </div>
      <p className="muted small">
        Każdy element ma status: <b>Rdzeń</b> (bez tego nie wchodzę), <b>Testuję</b>, <b>Pomysł</b> albo <b>Odrzucone</b> (przesada). Elementy powiązane z zasadami lub potwierdzeniami pokazują wyniki z Twoich trade'ów live, żeby decyzja opierała się na danych.
      </p>
      {cats.map((cat) => {
        const items = doc.elements.filter((e) => e.category === cat && (!filter || e.status === filter))
        if (filter && !items.length) return null
        return (
          <section key={cat} className="panel">
            <h3>{cat}</h3>
            {items.map((e) => (
              <div key={e.id} className={`element ${e.status}`}>
                <div className="grow">
                  <DraftInput key={e.id + 'n'} className="el-name" value={e.name} onSave={(v) => v.trim() && update(e.id, { name: v.trim() })} />
                  <DraftInput key={e.id + 'd'} className="el-note muted" value={e.note ?? ''} placeholder="notatka" onSave={(v) => update(e.id, { note: v })} />
                  <ElementResult el={e} trades={live} rules={rules} strategy={strategy} />
                </div>
                <select value={e.status} onChange={(x) => update(e.id, { status: x.target.value as ElementStatus })}>
                  {(Object.keys(ELEMENT_STATUS) as ElementStatus[]).map((s) => <option key={s} value={s}>{ELEMENT_STATUS[s].label}</option>)}
                </select>
                <button className="icon" title="Usuń" onClick={() => remove(e)}>×</button>
              </div>
            ))}
            {!filter && <button className="link" onClick={() => add(cat)}>+ Dodaj element</button>}
          </section>
        )
      })}
    </>
  )
}

function ElementResult({ el, trades, rules, strategy }: { el: StrategyElement; trades: Trade[]; rules: Rule[]; strategy: StrategySettings }) {
  const l = el.link
  if (!l) return null
  if (l.kind === 'confirmation') {
    const withC = trades.filter((t) => t.confirmations?.includes(l.id))
    const without = trades.filter((t) => t.confirmations?.length && !t.confirmations.includes(l.id))
    if (!withC.length) return <div className="el-stat muted small">Brak trade'ów z tym potwierdzeniem. Zaznaczaj je przy trade'ach.</div>
    const a = computeStats(withC), b = computeStats(without)
    return (
      <div className="el-stat small">
        Z tym: {a.count} tr., WR {pct(a.winRate)}, śr. <span className={a.expectancy >= 0 ? 'pos' : 'neg'}>{usd(a.expectancy)}</span>
        {b.count > 0 && <> · bez: {b.count} tr., WR {pct(b.winRate)}, śr. <span className={b.expectancy >= 0 ? 'pos' : 'neg'}>{usd(b.expectancy)}</span></>}
      </div>
    )
  }
  if (l.kind === 'rule') {
    if (!rules.some((r) => r.id === l.id)) return null
    const marked = trades.filter((t) => t.rules?.[l.id] !== undefined)
    if (!marked.length) return <div className="el-stat muted small">Zasada jeszcze nie oceniana przy trade'ach.</div>
    const broken = marked.filter((t) => !t.rules[l.id])
    return <BrokenStat total={marked.length} broken={broken} />
  }
  if (l.kind !== 'auto' || !trades.length) return null
  const prefix = l.prefix
  const broken = trades.filter((t) => autoChecks(t, strategy).some((c) => c.id.startsWith(prefix) && !c.ok))
  return <BrokenStat total={trades.length} broken={broken} />
}

function BrokenStat({ total, broken }: { total: number; broken: Trade[] }) {
  const pnl = broken.reduce((a, t) => a + net(t), 0)
  return (
    <div className="el-stat small">
      Przestrzegana w {pct((total - broken.length) / total)} ({total} tr.)
      {broken.length > 0 && <> · gdy złamana: {broken.length} tr., wynik <span className={pnl >= 0 ? 'pos' : 'neg'}>{usd(pnl)}</span></>}
    </div>
  )
}

function Ideas({ doc, save }: Props) {
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [show, setShow] = useState<'active' | 'all'>('active')
  const update = (id: string, patch: Partial<Idea>) => save({ ideas: doc.ideas.map((i) => (i.id === id ? { ...i, ...patch } : i)) })
  const add = () => {
    if (!title.trim() && !text.trim()) return
    save({ ideas: [{ id: crypto.randomUUID(), createdAt: Date.now(), title: title.trim() || 'Pomysł', text: text.trim(), status: 'open', conclusion: '' }, ...doc.ideas] })
    setTitle('')
    setText('')
  }
  const list = doc.ideas.filter((i) => show === 'all' || i.status === 'open' || i.status === 'testing')
  return (
    <>
      <p className="muted small">
        Luźne pomysły i spostrzeżenia z datą, oceną i sprawdzeniem na danych zapisujesz w <a href="#/insights">Spostrzeżeniach</a>. Potwierdzone trafiają stamtąd jednym kliknięciem do elementów strategii.
      </p>
      <section className="panel">
        <h3>Nowy pomysł</h3>
        <input className="full" value={title} placeholder="Np. Wchodzić tylko przy 2+ potwierdzeniach?" onChange={(e) => setTitle(e.target.value)} />
        <textarea rows={3} value={text} placeholder="Co chcesz sprawdzić, dlaczego, jak to zmierzysz?" onChange={(e) => setText(e.target.value)} />
        <button className="primary" onClick={add}>Dodaj</button>
      </section>
      <div className="toolbar small">
        <button className={show === 'active' ? 'active' : ''} onClick={() => setShow('active')}>Otwarte i testowane</button>
        <button className={show === 'all' ? 'active' : ''} onClick={() => setShow('all')}>Wszystkie ({doc.ideas.length})</button>
      </div>
      {!list.length && <p className="muted">Brak pomysłów w tym widoku.</p>}
      {list.map((i) => (
        <section key={i.id} className={`panel idea ${i.status}`}>
          <div className="idea-head">
            <DraftInput key={i.id + 't'} className="el-name grow" value={i.title} onSave={(v) => v.trim() && update(i.id, { title: v.trim() })} />
            <span className="muted small">{new Date(i.createdAt).toLocaleDateString('pl-PL')}</span>
            <select value={i.status} onChange={(e) => update(i.id, { status: e.target.value as IdeaStatus })}>
              {(Object.keys(IDEA_STATUS) as IdeaStatus[]).map((s) => <option key={s} value={s}>{IDEA_STATUS[s]}</option>)}
            </select>
            <button className="icon" title="Usuń" onClick={() => window.confirm('Usunąć ten pomysł?') && save({ ideas: doc.ideas.filter((x) => x.id !== i.id) })}>×</button>
          </div>
          <AutoText key={i.id + 'x'} value={i.text} rows={3} placeholder="Opis" onSave={(t) => update(i.id, { text: t })} />
          <AutoText key={i.id + 'c'} value={i.conclusion} rows={2} placeholder="Wniosek: co wyszło, co zmieniam w strategii?" onSave={(c) => update(i.id, { conclusion: c })} />
        </section>
      ))}
    </>
  )
}

function AutoText({ value, onSave, placeholder, rows = 6 }: { value: string; onSave: (v: string) => void; placeholder?: string; rows?: number }) {
  return <DraftTextarea value={value ?? ''} onSave={onSave} placeholder={placeholder} rows={rows} autoGrow />
}
