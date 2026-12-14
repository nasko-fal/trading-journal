import { useEffect, useRef } from 'react'
import { isTextTarget } from '../lib/images'

/**
 * Calls onPaste for a Ctrl+V anywhere on the page, except in text fields (they paste text, the notebook
 * pastes its own screenshots) and pastes another handler already took. `first` handlers (an open trade's
 * details) take the paste before the others (the open position card shown on every page).
 */
export function usePasteAnywhere(onPaste: (e: ClipboardEvent) => void, enabled = true, first = false) {
  const ref = useRef(onPaste)
  useEffect(() => {
    ref.current = onPaste
  })
  useEffect(() => {
    if (!enabled) return
    const h = (e: ClipboardEvent) => {
      if (e.defaultPrevented || isTextTarget(e.target)) return
      ref.current(e)
    }
    document.addEventListener('paste', h, first)
    return () => document.removeEventListener('paste', h, first)
  }, [enabled, first])
}
