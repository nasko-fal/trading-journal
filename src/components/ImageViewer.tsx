import { useEffect, useRef, useState } from 'react'

const MIN = 1
const MAX = 8

/**
 * Full-screen screenshot viewer: mouse wheel (or +/−) zooms at the cursor, dragging moves the zoomed image,
 * double-click zooms in or back out. Esc, × or a click beside the image closes it.
 */
export function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ s: 1, x: 0, y: 0 })
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null)

  /** Zoom by factor f keeping the screen point (mx, my) still (the centre when not given). */
  const zoomBy = (f: number, mx?: number, my?: number) =>
    setView((v) => {
      const ns = Math.min(MAX, Math.max(MIN, v.s * f))
      if (ns === MIN) return { s: 1, x: 0, y: 0 }
      const r = box.current!.getBoundingClientRect()
      const px = (mx ?? r.left + r.width / 2) - (r.left + r.width / 2)
      const py = (my ?? r.top + r.height / 2) - (r.top + r.height / 2)
      const k = ns / v.s
      return { s: ns, x: px - k * (px - v.x), y: py - k * (py - v.y) }
    })

  useEffect(() => {
    const el = box.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoomBy(e.deltaY < 0 ? 1.25 : 1 / 1.25, e.clientX, e.clientY)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
      else if (e.key === '+' || e.key === '=') zoomBy(1.25)
      else if (e.key === '-') zoomBy(1 / 1.25)
      else if (e.key === '0') setView({ s: 1, x: 0, y: 0 })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key)
    return () => {
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key)
    }
    // zoomBy only uses the ref and the state setter, so listeners added once stay correct
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div
      ref={box}
      className="lightbox zoomable"
      onMouseDown={(e) => {
        if (e.button !== 0) return
        drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }
      }}
      onMouseMove={(e) => {
        const d = drag.current
        if (!d) return
        const dx = e.clientX - d.x
        const dy = e.clientY - d.y
        if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true
        if (d.moved && view.s > 1) setView({ ...view, x: d.vx + dx, y: d.vy + dy })
      }}
      onMouseUp={(e) => {
        const d = drag.current
        drag.current = null
        // a plain click beside the image closes; on the image it does nothing
        if (d && !d.moved && e.target === e.currentTarget) onClose()
      }}
    >
      <img
        src={src}
        alt="zrzut wykresu"
        draggable={false}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, cursor: view.s > 1 ? 'grab' : 'zoom-in' }}
        onDoubleClick={(e) => (view.s > 1 ? setView({ s: 1, x: 0, y: 0 }) : zoomBy(2.5, e.clientX, e.clientY))}
      />
      <div className="lightbox-bar" onMouseDown={(e) => e.stopPropagation()} onMouseUp={(e) => e.stopPropagation()}>
        <button onClick={() => zoomBy(1 / 1.25)} title="Oddal (−)">−</button>
        <span>{Math.round(view.s * 100)}%</span>
        <button onClick={() => zoomBy(1.25)} title="Przybliż (+)">+</button>
        <button onClick={() => setView({ s: 1, x: 0, y: 0 })} disabled={view.s === 1} title="Cały zrzut (0)">Dopasuj</button>
        <span className="muted small">Kółko myszy przybliża, przeciągnij, żeby przesunąć, Esc zamyka</span>
        <button onClick={onClose} title="Zamknij (Esc)">×</button>
      </div>
    </div>
  )
}

/** × on a screenshot thumbnail; the first click asks, the second ("Usuń") deletes. */
export function RemoveShotButton({ onRemove }: { onRemove: () => void }) {
  const [ask, setAsk] = useState(false)
  useEffect(() => {
    if (!ask) return
    const t = setTimeout(() => setAsk(false), 5000)
    return () => clearTimeout(t)
  }, [ask])
  if (!ask) return <button className="icon remove-shot" title="Usuń zrzut" onClick={() => setAsk(true)}>×</button>
  return (
    <div className="remove-confirm">
      <span>Usunąć zrzut?</span>
      <button className="danger small" onClick={() => { setAsk(false); onRemove() }}>Usuń</button>
      <button className="small" onClick={() => setAsk(false)}>Nie</button>
    </div>
  )
}
