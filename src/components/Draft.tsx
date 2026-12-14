import { useState, type InputHTMLAttributes } from 'react'
import { useUnsaved } from '../lib/unsaved'

/**
 * Edits are drafts until the user clicks Zapisz (or presses Enter / Ctrl+Enter); Anuluj (Esc) drops them.
 * Leaving the page or the view with unsaved drafts asks first.
 */

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'onSubmit'>

/** One-line field with Zapisz / Anuluj shown while it differs from the saved value. */
export function DraftInput({ value, onSave, ...rest }: InputProps & { value: string; onSave: (v: string) => unknown }) {
  const [draft, setDraft] = useState<string | null>(null)
  const dirty = draft !== null && draft !== value
  useUnsaved(dirty)
  const save = async () => {
    if (!dirty) return setDraft(null)
    await onSave(draft)
    setDraft(null)
  }
  return (
    <span className={`draft-input ${dirty ? 'dirty' : ''}`}>
      <input
        {...rest}
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void save()
          if (e.key === 'Escape') setDraft(null)
        }}
      />
      {dirty && (
        <>
          <button className="save-mini" title="Zapisz (Enter)" onClick={() => void save()}>✓ Zapisz</button>
          <button className="cancel-mini" title="Anuluj (Esc)" onClick={() => setDraft(null)}>✕</button>
        </>
      )}
    </span>
  )
}

/** Multi-line field; Zapisz / Anuluj appear under it while it has changes. Ctrl+Enter saves. */
export function DraftTextarea({
  value, onSave, placeholder, rows = 4, autoGrow,
}: { value: string; onSave: (v: string) => unknown; placeholder?: string; rows?: number; autoGrow?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null)
  const v = draft ?? value
  const dirty = draft !== null && draft !== value
  useUnsaved(dirty)
  const save = async () => {
    if (!dirty) return setDraft(null)
    await onSave(draft)
    setDraft(null)
  }
  const shown = autoGrow ? Math.max(rows, v.split('\n').reduce((n, line) => n + Math.ceil((line.length + 1) / 70), 1)) : rows
  return (
    <div className={`draft-text ${dirty ? 'dirty' : ''}`}>
      <textarea
        rows={shown}
        value={v}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save()
          if (e.key === 'Escape') setDraft(null)
        }}
      />
      {dirty && <SaveBar onSave={() => void save()} onCancel={() => setDraft(null)} hint="Ctrl+Enter" />}
    </div>
  )
}

export function SaveBar({ onSave, onCancel, hint, label = 'Zapisz' }: { onSave: () => void; onCancel: () => void; hint?: string; label?: string }) {
  return (
    <div className="save-bar">
      <span className="unsaved-dot">● niezapisane zmiany</span>
      <button className="primary small" onClick={onSave}>{label}</button>
      <button className="small" onClick={onCancel}>Anuluj</button>
      {hint && <span className="muted small">{hint}</span>}
    </div>
  )
}
