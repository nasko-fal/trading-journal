import { useEffect, useRef } from 'react'

/** Components holding edits the user hasn't saved yet; leaving the page or the view asks first. */
const unsaved = new Set<object>()
export const hasUnsaved = () => unsaved.size > 0
export const confirmLeave = () => !unsaved.size || window.confirm('Masz niezapisane zmiany. Wyjść bez zapisywania?')

if (typeof window !== 'undefined')
  window.addEventListener('beforeunload', (e) => {
    if (unsaved.size) e.preventDefault()
  })

/** Marks this component as holding unsaved changes while `dirty` is true. */
export function useUnsaved(dirty: boolean) {
  const token = useRef({})
  useEffect(() => {
    const t = token.current
    if (dirty) unsaved.add(t)
    else unsaved.delete(t)
    return () => void unsaved.delete(t)
  }, [dirty])
}

