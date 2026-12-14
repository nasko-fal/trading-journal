import { createContext, useContext } from 'react'
import { ColorType, type AutoscaleInfo, type DeepPartial, type ChartOptions, type UTCTimestamp } from 'lightweight-charts'

export type Theme = 'dark' | 'light'
export const ThemeContext = createContext<Theme>('dark')
export const useTheme = () => useContext(ThemeContext)

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** Chart options built from the current CSS theme variables; call after the theme attribute is applied. */
export function chartTheme(): DeepPartial<ChartOptions> {
  const grid = cssVar('--grid')
  const border = cssVar('--border')
  return {
    layout: { background: { type: ColorType.Solid, color: cssVar('--chart-bg') }, textColor: cssVar('--chart-text'), fontFamily: 'inherit' },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: border },
    timeScale: { borderColor: border, timeVisible: true, secondsVisible: false },
    crosshair: { mode: 0 },
  }
}

export const themeColor = (name: '--green' | '--red' | '--blue' | '--amber' | '--muted' | '--violet') => cssVar(name)

/** lightweight-charts shows timestamps as UTC; shift by the local offset so the axis shows the user's local time. */
export function toChartTime(ms: number): UTCTimestamp {
  const offsetMin = new Date(ms).getTimezoneOffset()
  return Math.floor(ms / 1000 - offsetMin * 60) as UTCTimestamp
}

/** Widen a series' autoscale range so the given prices (e.g. entry and exit) stay on screen. */
export function withPrices(info: AutoscaleInfo | null, prices: number[]): AutoscaleInfo | null {
  if (!info?.priceRange || !prices.length) return info
  return {
    ...info,
    priceRange: {
      minValue: Math.min(info.priceRange.minValue, ...prices),
      maxValue: Math.max(info.priceRange.maxValue, ...prices),
    },
  }
}
