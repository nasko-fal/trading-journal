import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { confirmLeave, hasUnsaved } from './unsaved'
import { withDefaults, type StrategySettings } from './strategy'
import { dueInsights } from './insights'
import type { StatsBasis } from './stats'

export function useHashRoute(): [string, (h: string) => void] {
  const get = () => window.location.hash.replace(/^#\/?/, '') || 'dashboard'
  const [route, setRoute] = useState(get)
  useEffect(() => {
    const on = (e: HashChangeEvent) => {
      // unsaved edits: stay on the view unless the user agrees to drop them
      if (hasUnsaved() && !confirmLeave()) {
        history.replaceState(null, '', e.oldURL)
        return
      }
      setRoute(get())
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return [route, (h: string) => (window.location.hash = '/' + h)]
}

export const useTrades = () => useLiveQuery(() => db.trades.orderBy('entryTime').reverse().toArray(), [], undefined)
export const useRules = () => useLiveQuery(() => db.rules.orderBy('order').toArray(), [], [])
export const useReviewFrom = () => useSetting<number | null>('reviewFrom', null)
export const useSetting = <T,>(key: string, fallback: T): T => {
  const v = useLiveQuery(() => db.settings.get(key), [key])
  return (v?.value as T) ?? fallback
}
export const useStrategy = (): StrategySettings => withDefaults(useSetting<Partial<StrategySettings> | null>('strategy', null))

/** Win/loss statistics before or after fees; gross by default, like NinjaTrader's performance panel. */
export function useStatsBasis(): [StatsBasis, (b: StatsBasis) => void] {
  const [b, setB] = useState<StatsBasis>(() => (localStorage.getItem('statsBasis') as StatsBasis) || 'gross')
  return [b, (v: StatsBasis) => {
    localStorage.setItem('statsBasis', v)
    setB(v)
  }]
}

/** Notebook entries (deleted ones left out), oldest first. */
export const useThoughts = () =>
  useLiveQuery(async () => (await db.thoughts.orderBy('time').toArray()).filter((t) => !t.deleted), [], undefined)
export const useDayPlans = () => useLiveQuery(() => db.dayPlans.toArray(), [], undefined)

/** Spostrzeżenia (deleted ones left out), newest day first. */
export const useInsights = () =>
  useLiveQuery(
    async () => (await db.insights.toArray()).filter((i) => !i.deleted).sort((a, b) => (a.day === b.day ? b.createdAt - a.createdAt : a.day < b.day ? 1 : -1)),
    [],
    undefined,
  )
export const useWellbeing = () => useLiveQuery(() => db.wellbeing.toArray(), [], undefined)

/** Insights whose reminder is due, for the badge on the tab. */
export function useDueInsightCount(): number {
  const list = useInsights()
  return useMemo(() => dueInsights(list ?? []).length, [list])
}
