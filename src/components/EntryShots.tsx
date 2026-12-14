import { useEffect, useState } from 'react'
import { useSetting } from '../lib/hooks'
import { readShot, shotsForTrade, type ChartShot } from '../lib/chartShots'
import { folderPermission, getFolder, requestFolderPermission } from '../lib/folderSync'
import { fmtTime } from '../lib/stats'
import type { Trade } from '../lib/types'
import { db } from '../lib/db'
import { pastedImages } from '../lib/images'
import { usePasteAnywhere } from './PasteZone'
import { Lightbox, RemoveShotButton } from './ImageViewer'

type Loaded = { shot: ChartShot; url?: string }

/**
 * Chart screenshots of this trade: the ones the NinjaTrader AddOn took at the entry, add-on and exit fills,
 * and ones pasted by hand with Ctrl+V (e.g. from the Thor terminal), kept with the trade in the browser.
 */
export function EntryShots({ trade }: { trade: Trade }) {
  const all = useSetting<ChartShot[]>('chartShots', [])
  const shots = shotsForTrade(trade, all)
  const key = shots.map((s) => s.file).join('|')
  const [items, setItems] = useState<Loaded[] | null>(null)
  const [access, setAccess] = useState<'ok' | 'ask' | 'no-folder'>('ok')
  const [open, setOpen] = useState<string | null>(null)

  const load = async (ask: boolean) => {
    const h = await getFolder()
    if (!h) {
      setAccess('no-folder')
      return
    }
    let perm = await folderPermission(h)
    if (perm !== 'granted' && ask) perm = await requestFolderPermission(h)
    if (perm !== 'granted') {
      setAccess('ask')
      return
    }
    setAccess('ok')
    const loaded = await Promise.all(
      shots.map(async (shot) => {
        const blob = await readShot(h, shot.file)
        return { shot, url: blob ? URL.createObjectURL(blob) : undefined }
      }),
    )
    setItems(loaded)
  }

  useEffect(() => {
    if (!shots.length) return
    void load(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  useEffect(() => () => items?.forEach((i) => i.url && URL.revokeObjectURL(i.url)), [items])

  const pasted = trade.images ?? []
  const addPasted = async (e: ClipboardEvent) => {
    const added = await pastedImages(e)
    if (!added.length) return
    // read again: the trade may have changed while the image was being scaled
    const cur = (await db.trades.get(trade.id))?.images ?? []
    await db.trades.update(trade.id, { images: [...cur, ...added] })
  }
  usePasteAnywhere((e) => void addPasted(e), true, true)
  const remove = (i: number) => db.trades.update(trade.id, { images: pasted.filter((_, j) => j !== i) })

  return (
    <section className="panel">
      <h3>Zrzuty wykresu</h3>
      <p className="muted small">Ctrl+V wkleja zrzut ekranu (np. z terminala Thor, Win+Shift+S) do tego trade'u.</p>
      {shots.length > 0 && access === 'no-folder' && <p className="muted small">Zrzuty leżą w folderze NinjaTradera. Połącz go w zakładce Import, żeby je zobaczyć.</p>}
      {shots.length > 0 && access === 'ask' && (
        <p>
          <button onClick={() => void load(true)}>Pokaż zrzuty</button>{' '}
          <span className="muted small">Zrzuty leżą w folderze NinjaTradera, przeglądarka zapyta o dostęp do niego.</span>
        </p>
      )}
      {items && (
        <div className="thought-images">
          {items.map(({ shot, url }) => (
            <figure key={shot.file} className="thumb shot">
              {url ? <img src={url} alt="zrzut wykresu" onClick={() => setOpen(url)} /> : <div className="muted small missing">Brak pliku {shot.file}</div>}
              <figcaption className="muted small">
                {shot.kind === 'add' ? 'Dołożenie' : shot.kind === 'exit' ? 'Wyjście' : 'Wejście'} {fmtTime(shot.time)}{shot.chart ? ` · ${shot.chart}` : ''}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {pasted.length > 0 && (
        <div className="thought-images">
          {pasted.map((src, i) => (
            <figure key={i} className="thumb shot">
              <img src={src} alt={`wklejony zrzut ${i + 1}`} onClick={() => setOpen(src)} />
              <RemoveShotButton onRemove={() => void remove(i)} />
              <figcaption className="muted small">Wklejony zrzut {i + 1}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {open && <Lightbox src={open} onClose={() => setOpen(null)} />}
    </section>
  )
}
