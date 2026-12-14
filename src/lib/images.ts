/** Scales a pasted screenshot down to max 2560 px wide (sharp enough to zoom in) and stores it as JPEG, so the data file stays small. */
export async function imageToDataUrl(file: Blob, maxW = 2560): Promise<string> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxW / bmp.width)
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * scale)
  c.height = Math.round(bmp.height * scale)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.82)
}

/** Images from a paste event (screenshot from Thor, NinjaTrader, TradingView, Win+Shift+S) as data: URLs; [] when there are none. */
export async function pastedImages(e: Pick<ClipboardEvent, 'clipboardData' | 'preventDefault'>): Promise<string[]> {
  const files = [...(e.clipboardData?.items ?? [])]
    .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
    .map((i) => i.getAsFile())
    .filter((f): f is File => !!f)
  if (!files.length) return []
  e.preventDefault()
  return Promise.all(files.map((f) => imageToDataUrl(f)))
}

/** True when a paste lands in a text field, which handles it itself. */
export const isTextTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes((t as HTMLInputElement).type)))
