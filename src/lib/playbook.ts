/**
 * Strategy playbook: the trader's written strategy, the elements it is built from (with a status that says
 * whether each one is core, being tested or dropped) and a log of ideas to think through.
 * Stored as one setting, so it goes into backups and the folder data file like everything else.
 */

export type ElementStatus = 'core' | 'testing' | 'idea' | 'dropped'
export type IdeaStatus = 'open' | 'testing' | 'accepted' | 'rejected'

export const ELEMENT_STATUS: Record<ElementStatus, { label: string; hint: string }> = {
  core: { label: 'Rdzeń', hint: 'Bez tego nie wchodzę' },
  testing: { label: 'Testuję', hint: 'Używam, ale jeszcze nie wiem, czy coś daje' },
  idea: { label: 'Pomysł', hint: 'Do rozważenia, jeszcze nie używam' },
  dropped: { label: 'Odrzucone', hint: 'Przesada albo nie działa' },
}

export const IDEA_STATUS: Record<IdeaStatus, string> = { open: 'Do przemyślenia', testing: 'Testuję', accepted: 'Przyjęte', rejected: 'Odrzucone' }

export const CATEGORIES = ['Kontekst i przygotowanie', 'Potwierdzenie wejścia', 'Ryzyko i prowadzenie pozycji', 'Dyscyplina'] as const

/** Link to journal data, so the element shows real results from trades. */
export type ElementLink = { kind: 'confirmation' | 'rule'; id: string } | { kind: 'auto'; prefix: string }

export interface StrategyElement {
  id: string
  category: string
  name: string
  note: string
  status: ElementStatus
  link?: ElementLink
}

export interface Idea {
  id: string
  createdAt: number
  title: string
  text: string
  status: IdeaStatus
  conclusion: string
}

export interface StrategySection {
  id: string
  title: string
  hint: string
  body: string
}

export interface StrategyDoc {
  id: string
  name: string
  updatedAt: number
  sections: StrategySection[]
  elements: StrategyElement[]
  ideas: Idea[]
}

export const SECTION_TEMPLATE: Omit<StrategySection, 'body'>[] = [
  { id: 'edge', title: 'Idea i przewaga', hint: 'Dlaczego to ma działać? Na czym zarabiam, czyj błąd wykorzystuję?' },
  { id: 'markets', title: 'Rynki, instrumenty i sesje', hint: 'Co handluję, kiedy, a kiedy nie' },
  { id: 'prep', title: 'Przygotowanie (tydzień / dzień)', hint: 'Co robię przed sesją' },
  { id: 'entry', title: 'Wejście', hint: 'Setup i warunki, które muszą być spełnione' },
  { id: 'risk', title: 'Ryzyko, SL, TP i prowadzenie pozycji', hint: 'Ile ryzykuję, gdzie SL, jak wychodzę, kiedy dokładam' },
  { id: 'avoid', title: 'Czego unikam', hint: 'Sytuacje, w których nie handluję' },
  { id: 'review', title: 'Przegląd i rozwój', hint: 'Jak i kiedy oceniam strategię, co zmieniam' },
]

const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2))

export function emptyStrategy(name: string): StrategyDoc {
  return { id: uid(), name, updatedAt: Date.now(), sections: SECTION_TEMPLATE.map((s) => ({ ...s, body: '' })), elements: [], ideas: [] }
}

/**
 * Empty starting template. The trader's own strategy is never part of the code: it lives only in their
 * browser and data file, and can be moved between computers with export / import (strategyToFile / strategyFromFile).
 */
export function seedStrategy(): StrategyDoc {
  return { ...emptyStrategy('Moja strategia'), id: 'main' }
}

export const STRATEGY_FILE_APP = 'trading-journal-strategy'

export function strategyToFile(doc: StrategyDoc): string {
  return JSON.stringify({ app: STRATEGY_FILE_APP, version: 1, exportedAt: new Date().toISOString(), strategy: doc }, null, 2)
}

export function strategyFromFile(json: string): StrategyDoc {
  const data = JSON.parse(json)
  const d = data?.app === STRATEGY_FILE_APP ? data.strategy : undefined
  if (!d || typeof d.name !== 'string' || !Array.isArray(d.sections)) throw new Error('To nie jest plik strategii z dziennika.')
  return {
    id: typeof d.id === 'string' ? d.id : uid(),
    name: d.name,
    updatedAt: Date.now(),
    sections: d.sections,
    elements: Array.isArray(d.elements) ? d.elements : [],
    ideas: Array.isArray(d.ideas) ? d.ideas : [],
  }
}
