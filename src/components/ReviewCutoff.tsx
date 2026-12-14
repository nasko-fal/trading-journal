import { useState } from 'react'
import { setSetting } from '../lib/db'
import { dayKey } from '../lib/stats'
import { useSetting } from '../lib/hooks'

const toMs = (v: string) => {
  const [y, m, d] = v.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** Picker for the date from which trades are expected to be reviewed. */
export function ReviewCutoffPicker({ onSaved }: { onSaved?: () => void }) {
  const current = useSetting<number | null>('reviewFrom', null)
  const [v, setV] = useState(() => dayKey(current ?? Date.now()))
  const save = async (ms: number | null) => {
    await setSetting('reviewFrom', ms)
    await setSetting('reviewFromSet', true)
    onSaved?.()
  }
  return (
    <div className="toolbar">
      <label>
        Oceniam trade'y od <input type="date" value={v} onChange={(e) => setV(e.target.value)} />
      </label>
      <button className="primary" onClick={() => v && save(toMs(v))}>Zapisz</button>
      <button onClick={() => save(null)}>Oceniam wszystkie</button>
    </div>
  )
}

/** Shown once on the dashboard until the user picks a cut-off date. */
export function ReviewCutoffBanner() {
  const set = useSetting<boolean>('reviewFromSet', false)
  if (set) return null
  return (
    <section className="panel highlight">
      <h3>Od kiedy chcesz oceniać trade'y?</h3>
      <p className="muted">
        Starsze trade'y zostaną w wynikach i kalendarzu, ale nie będą czekały na ocenę zasad ani psuły statystyk dyscypliny. Zmienisz to w Ustawieniach.
      </p>
      <ReviewCutoffPicker />
    </section>
  )
}
