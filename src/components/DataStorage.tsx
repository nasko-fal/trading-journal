import { useEffect, useState } from 'react'
import { useSetting } from '../lib/hooks'
import { folderSyncSupported, getFolder, pickFolder, syncFolder } from '../lib/folderSync'
import {
  DATA_FILE, SNAPSHOT_DIR, disableDataFile, enableDataFile, requestPersistentStorage, saveToFolder,
  type DataFileStatus,
} from '../lib/dataFile'
import { fmtTime } from '../lib/stats'
import { mergeBackup } from '../lib/db'
import { reconcileTrades } from '../lib/reconcile'

/** Lets the user pick a .json file (e.g. a daily copy from the kopie folder). */
function pickJson(): Promise<File | undefined> {
  return new Promise((res) => {
    const i = document.createElement('input')
    i.type = 'file'
    i.accept = '.json,application/json'
    i.onchange = () => res(i.files?.[0])
    i.click()
  })
}

function usePersisted() {
  const [persisted, setPersisted] = useState<boolean | null>(null)
  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted, () => setPersisted(null))
  }, [])
  return [persisted, setPersisted] as const
}

/** Settings panel: where the data lives and how it survives clearing the browser. */
export function DataStoragePanel() {
  const enabled = useSetting('dataFileEnabled', false)
  const status = useSetting<DataFileStatus | null>('dataFileStatus', null)
  const handle = useSetting<{ name: string } | undefined>('folderHandle', undefined)
  const [persisted, setPersisted] = usePersisted()
  const [msg, setMsg] = useState('')
  const supported = folderSyncSupported()

  const run = (f: () => Promise<void>) => async () => {
    setMsg('')
    try {
      await f()
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setMsg((e as Error).message)
    }
  }

  const enable = run(async () => {
    const h = (await getFolder()) ?? (await pickFolder())
    const r = await enableDataFile(h)
    if (r.kind === 'merged') {
      setMsg(`Wczytano z pliku w folderze: trade'y ${r.added}, oceny ${r.reviews}, wpisy z notatnika ${r.thoughts}, spostrzeżenia ${r.insights}. Nic z przeglądarki nie zostało nadpisane.`)
      void syncFolder(h)
    } else setMsg(`Zapisano. Od teraz każda zmiana trafia do pliku ${DATA_FILE}.`)
  })
  const mergeCopy = run(async () => {
    const f = await pickJson()
    if (!f) return
    const r = await mergeBackup(await f.text())
    await reconcileTrades()
    setMsg(`Scalono z ${f.name}: trade'y ${r.added}, oceny ${r.reviews}, wpisy z notatnika ${r.thoughts}, spostrzeżenia ${r.insights}. Nic z przeglądarki nie zostało nadpisane.`)
  })
  const saveNow = run(async () => {
    const h = await getFolder()
    if (h && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('Brak zgody na zapis w folderze.')
    if (!(await saveToFolder())) throw new Error('Nie udało się zapisać pliku.')
    setMsg('Zapisano.')
  })
  const persist = run(async () => {
    const ok = await requestPersistentStorage()
    setPersisted(ok)
    if (!ok) setMsg('Przeglądarka odmówiła. Chrome zwykle zgadza się, gdy dodasz stronę do zakładek albo zainstalujesz ją jako aplikację.')
  })

  return (
    <section className="panel">
      <h3>Gdzie są Twoje dane</h3>
      <p className="muted">
        Dziennik działa w przeglądarce i trzyma dane w jej pamięci. Wyczyszczenie danych przeglądarki (historia → „pliki cookie i inne dane witryn”)
        usunęłoby je, dlatego dziennik może na bieżąco zapisywać pełną kopię do pliku w folderze na Twoim dysku. Plik nigdzie nie jest wysyłany.
      </p>

      <h4>1. Plik z danymi w folderze {enabled ? '✅' : ''}</h4>
      {!supported ? (
        <p className="muted">
          Ta przeglądarka nie pozwala stronom zapisywać plików w folderze (działa w Chrome i Edge). Tutaj zostaje ręczna kopia zapasowa poniżej.
        </p>
      ) : enabled ? (
        <>
          <p className="muted">
            Każda zmiana zapisuje się po 2 sekundach do <code>{handle?.name ?? 'folder'}\{DATA_FILE}</code>, a raz dziennie powstaje kopia w{' '}
            <code>{SNAPSHOT_DIR}\</code> (ostatnie 14 dni). Przy każdym uruchomieniu dziennik dociąga z pliku to, czego brakuje w tej przeglądarce,
            więc dane są te same w każdej przeglądarce, która ma dostęp do folderu.
            {status && (status.ok ? ` Ostatni zapis: ${fmtTime(status.at)}.` : ` Ostatnia próba ${fmtTime(status.at)} nie udała się: ${status.error}`)}
          </p>
          <div className="toolbar">
            <button onClick={saveNow}>Zapisz teraz</button>
            <button onClick={mergeCopy} title="Np. dzienna kopia z folderu kopie albo eksport z innej przeglądarki">Scal z kopią…</button>
            <button onClick={run(disableDataFile)}>Wyłącz zapis do pliku</button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            {handle
              ? <>Zapis trafi do połączonego folderu <b>{handle.name}</b> (tego samego, z którego czyta import z NinjaTradera). Przeglądarka zapyta o zgodę na zapis.</>
              : <>Wybierz folder, np. <code>Dokumenty\NinjaTrader 8\journal</code>.</>}{' '}
            Jeśli w folderze jest już plik {DATA_FILE} (np. z innej przeglądarki albo po wyczyszczeniu danych), dziennik dociągnie z niego wszystko, czego tu brakuje, bez nadpisywania ocen.
          </p>
          <div className="toolbar">
            <button className="primary" onClick={enable}>{handle ? 'Włącz zapis do pliku' : 'Wybierz folder i włącz zapis'}</button>
            <button onClick={mergeCopy}>Scal z kopią…</button>
          </div>
        </>
      )}
      <h4>2. Trwała pamięć przeglądarki {persisted ? '✅' : ''}</h4>
      <p className="muted">
        {persisted
          ? 'Przeglądarka nie usunie danych sama z siebie (np. przy braku miejsca na dysku). Ręczne wyczyszczenie danych nadal je usuwa, dlatego warto mieć też plik.'
          : 'Prosi przeglądarkę, żeby nie kasowała danych dziennika sama z siebie, np. przy braku miejsca na dysku.'}
      </p>
      {persisted === false && (
        <div className="toolbar">
          <button onClick={persist}>Włącz trwałą pamięć</button>
        </div>
      )}
      {msg && <div className="notice">{msg}</div>}
    </section>
  )
}
