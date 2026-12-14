import type { IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, SeriesAttachedParameter, SeriesType, Time, UTCTimestamp } from 'lightweight-charts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

/** One fill drawn at its exact price and time, not just on its candle. */
export interface FillMark {
  /** Chart time (see toChartTime) of the fill itself, in seconds */
  time: number
  /** Chart time of the candle that contains the fill */
  barTime: UTCTimestamp
  price: number
  /** true: an arrow from below pointing up (buy), false: from above pointing down (sell) */
  up: boolean
  color: string
  text: string
}

export interface FillLink {
  from: { time: number; barTime: UTCTimestamp; price: number }
  to: { time: number; barTime: UTCTimestamp; price: number }
  color: string
}

/**
 * Draws fills where they really happened: the arrow tip sits on the fill price, and inside the
 * candle the arrow is shifted by how far into the candle the fill came (a fill 30 s into a 1m
 * candle sits in the middle of it). A short horizontal tick marks the exact price.
 */
export class FillsPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null
  private series: ISeriesApi<SeriesType> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly view: IPrimitivePaneView

  private readonly marks: FillMark[]
  private readonly link: FillLink | null
  /** Candle length in seconds */
  private readonly barSeconds: number

  constructor(marks: FillMark[], link: FillLink | null, barSeconds: number) {
    this.marks = marks
    this.link = link
    this.barSeconds = barSeconds
    this.view = { zOrder: () => 'top', renderer: () => this.renderer() }
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart
    this.series = p.series
    this.requestUpdate = p.requestUpdate
    this.requestUpdate()
  }

  detached() {
    this.chart = this.series = this.requestUpdate = null
  }

  paneViews() {
    return [this.view]
  }

  /** x of an exact time: the candle's left edge plus the elapsed part of the candle */
  private x(time: number, barTime: UTCTimestamp): number | null {
    if (!this.chart) return null
    const center = this.chart.timeScale().timeToCoordinate(barTime)
    if (center === null) return null
    const spacing = this.chart.timeScale().options().barSpacing
    const frac = Math.min(1, Math.max(0, (time - barTime) / this.barSeconds))
    return center + (frac - 0.5) * spacing
  }

  private renderer(): IPrimitivePaneRenderer | null {
    const series = this.series
    if (!series) return null
    const pts = this.marks.map((m) => ({ m, x: this.x(m.time, m.barTime), y: series.priceToCoordinate(m.price) }))
    const link = this.link && {
      x1: this.x(this.link.from.time, this.link.from.barTime),
      y1: series.priceToCoordinate(this.link.from.price),
      x2: this.x(this.link.to.time, this.link.to.barTime),
      y2: series.priceToCoordinate(this.link.to.price),
      color: this.link.color,
    }
    return {
      draw: (target: Target) =>
        target.useMediaCoordinateSpace(({ context: ctx }) => {
          if (link && link.x1 !== null && link.y1 !== null && link.x2 !== null && link.y2 !== null) {
            ctx.save()
            ctx.strokeStyle = link.color
            ctx.lineWidth = 2
            ctx.setLineDash([2, 3])
            ctx.beginPath()
            ctx.moveTo(link.x1, link.y1)
            ctx.lineTo(link.x2, link.y2)
            ctx.stroke()
            ctx.restore()
          }
          ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
          ctx.textAlign = 'center'
          for (const { m, x, y } of pts) {
            if (x === null || y === null) continue
            const dir = m.up ? 1 : -1 // arrow body below the point for buys, above for sells
            ctx.fillStyle = m.color
            ctx.strokeStyle = m.color
            // price tick
            ctx.lineWidth = 2
            ctx.beginPath()
            ctx.moveTo(x - 7, y)
            ctx.lineTo(x + 7, y)
            ctx.stroke()
            // arrow: tip on the point, head 7 px, shaft 8 px
            ctx.beginPath()
            ctx.moveTo(x, y + dir * 2)
            ctx.lineTo(x - 5, y + dir * 9)
            ctx.lineTo(x + 5, y + dir * 9)
            ctx.closePath()
            ctx.fill()
            ctx.fillRect(x - 1.5, y + dir * 9 - (dir < 0 ? 8 : 0), 3, 8)
            // exact point: a dot with a light ring, readable over candles of any colour
            ctx.beginPath()
            ctx.arc(x, y, 3.5, 0, Math.PI * 2)
            ctx.fill()
            ctx.lineWidth = 1.5
            ctx.strokeStyle = '#fff'
            ctx.stroke()
            if (m.text) {
              // label on a pill in the fill's colour, past the arrow
              const w = ctx.measureText(m.text).width + 10, h = 16
              const top = m.up ? y + 20 : y - 20 - h
              ctx.fillStyle = m.color
              ctx.beginPath()
              ctx.roundRect(x - w / 2, top, w, h, 3)
              ctx.fill()
              ctx.fillStyle = '#fff'
              ctx.textBaseline = 'middle'
              ctx.fillText(m.text, x, top + h / 2 + 0.5)
            }
          }
        }),
    }
  }
}
