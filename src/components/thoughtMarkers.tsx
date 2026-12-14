import { useEffect, useState } from 'react'
import type { IChartApi, SeriesMarker, Time, UTCTimestamp } from 'lightweight-charts'
import type { Thought } from '../lib/types'
import { kindOf, thoughtEmoji } from '../lib/thoughts'
import { themeColor, toChartTime } from './chartTheme'

/**
 * Notebook entries as chart markers: a square at the note's candle (at its price level if it has one),
 * labelled with its emoji and number. Notes outside the candles are left out.
 */
export function thoughtMarkers(
  thoughts: Thought[],
  snap: (ms: number) => UTCTimestamp,
  first: number,
  last: number,
  numbered: boolean,
): { markers: SeriesMarker<Time>[]; byTime: Map<number, { th: Thought; n: number }[]> } {
  const color = themeColor('--violet')
  const markers: SeriesMarker<Time>[] = []
  const byTime = new Map<number, { th: Thought; n: number }[]>()
  thoughts.forEach((th, i) => {
    const t = toChartTime(th.time)
    if (t < first || t > last + 86400) return
    const time = snap(th.time)
    const text = numbered ? `${thoughtEmoji(th.kind)}${i + 1}` : ''
    markers.push(
      th.price !== undefined
        ? { time, position: 'atPriceMiddle', price: th.price, shape: 'square', color, text }
        : { time, position: 'aboveBar', shape: 'square', color, text },
    )
    byTime.set(time, [...(byTime.get(time) ?? []), { th, n: i + 1 }])
  })
  return { markers, byTime }
}

export type HoverNotes = { x: number; y: number; items: { th: Thought; n: number }[] } | null

/** Shows the full text of the notes under the crosshair. */
export function useThoughtHover(chart: IChartApi | null, byTime: Map<number, { th: Thought; n: number }[]> | null): HoverNotes {
  const [hover, setHover] = useState<HoverNotes>(null)
  useEffect(() => {
    if (!chart || !byTime) return
    const on = (p: { time?: Time; point?: { x: number; y: number } }) => {
      const items = p.time !== undefined ? byTime.get(p.time as number) : undefined
      setHover(items && p.point ? { x: p.point.x, y: p.point.y, items } : null)
    }
    chart.subscribeCrosshairMove(on)
    return () => {
      try {
        chart.unsubscribeCrosshairMove(on)
      } catch {
        // chart already removed
      }
      setHover(null)
    }
  }, [chart, byTime])
  return hover
}

export function NotesTooltip({ hover }: { hover: HoverNotes }) {
  if (!hover) return null
  return (
    <div className="notes-tooltip" style={{ left: Math.max(8, hover.x + 14), top: Math.max(8, hover.y - 10) }}>
      {hover.items.map(({ th, n }) => (
        <div key={th.id}>
          <b>{thoughtEmoji(th.kind)} {n}.</b>{' '}
          <span className="muted">
            {new Date(th.time).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}
            {kindOf(th.kind) ? ` · ${kindOf(th.kind)!.label}` : ''}
            {th.price !== undefined ? ` · @ ${th.price}` : ''}
          </span>
          <div className="notes-text">{th.text}</div>
        </div>
      ))}
    </div>
  )
}
