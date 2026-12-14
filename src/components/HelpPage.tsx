import type { ReactNode } from 'react'

/** "Pomoc" tab: how the journal works. The README only covers installation. */

const SECTIONS: { id: string; title: string; body: ReactNode }[] = [
  {
    id: 'start',
    title: 'Pierwsze kroki',
    body: (
      <ol>
        <li>
          <b>Zapis do pliku:</b> <i>Ustawienia → Gdzie są Twoje dane → Wybierz folder i włącz zapis</i>. Dane będą też w pliku, nie tylko w przeglądarce
          (patrz <i>Twoje dane</i> niżej).
        </li>
        <li>
          <b>Trade'y:</b> zainstaluj dodatek do NinjaTradera i połącz folder (<i>Import → Automatyczny import z folderu</i>) albo wgrywaj raporty CSV ręcznie w zakładce <i>Import</i>.
        </li>
        <li>
          <b>Zasady:</b> w <i>Ustawieniach</i> ustaw limit straty, okna bez wejść, swoje twarde zasady i potwierdzenia. Domyślne wartości to tylko przykład.
        </li>
        <li>
          <b>Strategia:</b> opisz ją w zakładce <i>Strategie</i>.
        </li>
      </ol>
    ),
  },
  {
    id: 'tabs',
    title: 'Zakładki',
    body: (
      <ul>
        <li><b>Pulpit:</b> wynik, win rate, profit factor, oczekiwana wartość, R-multiple, krzywa kapitału, kalendarz P&L i statystyki dyscypliny (wynik trade'ów zgodnych i niezgodnych z zasadami, przy których potwierdzeniach i przy ilu naraz idzie Ci najlepiej).</li>
        <li><b>Trade'y:</b> lista z filtrami. W szczegółach trade'u: wykres z wejściem i wyjściem, zasady Tak/Nie, potwierdzenia, notatki, tagi, ocena wykonania, ryzyko (SL w USD, potrzebne do R), zrzuty wykresu i proces decyzyjny z Notatnika.</li>
        <li><b>Wykres:</b> świece instrumentu (1m, 3m, 5m, 15m, 1h, 1d) ze wszystkimi trade'ami, VWAP sesyjnym z wstęgami 1-3σ, dziennymi pivotami i wpisami z Notatnika.</li>
        <li><b>Notatnik:</b> wpisy na bieżąco i plan dnia (patrz niżej).</li>
        <li><b>Spostrzeżenia:</b> wnioski o własnym tradingu i samopoczucie dnia (patrz niżej).</li>
        <li><b>Strategie:</b> opis strategii (idea, rynki, przygotowanie, wejście, ryzyko, czego unikam, przegląd), elementy ze statusem Rdzeń / Testuję / Pomysł / Odrzucone z wynikami z trade'ów i dziennik pomysłów. Można prowadzić kilka strategii i przenosić je przyciskami <i>Eksportuj</i> / <i>Importuj</i>.</li>
        <li><b>Import:</b> raporty CSV, świece i połączenie z folderem NinjaTradera.</li>
        <li><b>Ustawienia:</b> zasady, potwierdzenia, okna bez wejść, konta, zapis do pliku i kopia zapasowa.</li>
      </ul>
    ),
  },
  {
    id: 'rules',
    title: 'Zasady w trzech warstwach',
    body: (
      <>
        <ol>
          <li><b>Sprawdzane automatycznie:</b> maks. strata na trade (domyślnie 200 USD + bufor) i brak wejść przez 15 min od otwarcia USA (9:30 Nowy Jork) i Europy (9:00 Frankfurt). Okna możesz dodawać i zmieniać. Złamanie oznacza trade jako niezgodny bez klikania.</li>
          <li><b>Twarde zasady</b> zaznaczane Tak/Nie przy każdym trade. Trzymaj tu tylko kilka rzeczy, których nie wolno pominąć.</li>
          <li><b>Potwierdzenia</b> (np. VWAP, Pivot, CVD, Wolumen) jako opcjonalne chipy. Nie wpływają na zgodność trade'u, służą do statystyk.</li>
        </ol>
        <p>Przy trade widać też kontekst wejścia ze świec: pozycję względem VWAP sesyjnego (w σ), najbliższy pivot i wolumen świecy wejścia.</p>
      </>
    ),
  },
  {
    id: 'notebook',
    title: 'Notatnik',
    body: (
      <>
        <p>Piszesz na bieżąco, co widzisz na rynku i co myślisz przed pozycją: obserwacja, plan, decyzja, rezygnacja, emocje, opcjonalnie poziom ceny.</p>
        <ul>
          <li><b>Łączenie z trade'em:</b> wpisy na ten sam rynek (MNQ = NQ) od wyjścia z poprzedniego trade'u (maks. 12 h wstecz) do wyjścia z kolejnego same łączą się z trade'em, który z nich wyniknął. Powiązanie można zmienić ręcznie. Na wykresach wpisy są fioletowymi znacznikami.</li>
          <li><b>Plan dnia</b> przed sesją (bias, kluczowe poziomy, newsy, maks. strata dnia, scenariusze) i wieczorne podsumowanie, czy plan wyszedł.</li>
          <li><b>Zrzuty:</b> Ctrl+V w polu wpisu wkleja screenshot.</li>
          <li><b>Tagi</b> w treści (<code>#FOMC</code>, <code>#otwarcie</code>, <code>#FOMO</code>): pasek tagów do filtrowania i wyszukiwarka.</li>
          <li><b>Odpuszczone setupy:</b> przy „Rezygnuję” podajesz kierunek, wejście, SL i TP. Dziennik sprawdza na świecach 1m (do 8 h po wpisie), czy setup trafiłby TP czy SL (oba w jednej świecy liczą się jako SL).</li>
          <li><b>Statystyki notatnika:</b> trade'y z planem przed wejściem i bez, z zapisanymi emocjami, wynik wg tagów, suma R odpuszczonych setupów, dni z planem i bez.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'insights',
    title: 'Spostrzeżenia',
    body: (
      <>
        <p>Emocje, pomysły i wnioski o własnym tradingu (o konkretnym momencie na rynku piszesz w Notatniku). Wpis ma kategorię (Spostrzeżenie, Emocje, Pomysł, Błąd, Zasada do przetestowania) i ocenę na plus / neutralnie / na minus.</p>
        <ul>
          <li><b>Sprawdź na danych:</b> warunki opisujące trade'y, których dotyczy wpis (SL, kierunek, rynek, godziny, dni tygodnia, kontrakty, czas w pozycji, tag, potwierdzenie, samopoczucie), i porównanie z resztą trade'ów. Wpis typu „SL do 100 USD” sam ustawia warunek.</li>
          <li><b>Status pomysłu:</b> Do sprawdzenia, Testuję, Potwierdzone, Odrzucone. Potwierdzony wpis jednym kliknięciem trafia do strategii jako element Rdzeń i opcjonalnie jako twarda zasada.</li>
          <li><b>Samopoczucie dnia</b> (samopoczucie, sen, stres 1-5) i widok <i>Samopoczucie a wynik</i>.</li>
          <li><b>Przypomnienia:</b> wpis wraca po wybranym czasie z pytaniem, czy nadal jest aktualny. Liczba czekających wpisów jest na zakładce.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'saving',
    title: 'Zapisywanie',
    body: (
      <p>
        Wpisany tekst (notatki, plan dnia, zasady, ustawienia, strategie) zapisuje się dopiero po <i>Zapisz</i> (Enter w polach jednowierszowych, Ctrl+Enter w dłuższych). <i>Anuluj</i> albo Esc cofa zmiany, a wyjście z niezapisanymi zmianami pyta o potwierdzenie. Kliknięcia (Tak/Nie, gwiazdki, potwierdzenia) zapisują się od razu.
      </p>
    ),
  },
  {
    id: 'import',
    title: 'Import trade\'ów i świec',
    body: (
      <ul>
        <li><b>Raporty CSV:</b> Tradovate <i>Performance</i> (zalecany), Tradovate <i>Orders</i>, NinjaTrader <i>Trades</i>. Ponowny import nie tworzy duplikatów.</li>
        <li><b>Świece 1m</b> pobiera sam dodatek do NinjaTradera (dzisiejsze odświeża co 5 minut, więc wykres trwa dalej po zamknięciu pozycji). Można też wgrać plik w zakładce <i>Import</i>: NinjaTrader → Tools → Historical Data → Export (format Minute) albo <i>Export chart data</i> z TradingView (czas w formacie ISO). Interwały 3m/5m/15m/1h/1d są składane z 1m.</li>
        <li><b>Dlaczego nie API Tradovate?</b> Konta propowe nie są dostępne przez osobisty klucz API. Klucz wymaga własnego, zasilonego konta live z płatnym dodatkiem, a świece z API licencji CME.</li>
      </ul>
    ),
  },
  {
    id: 'ninja',
    title: 'Dodatek do NinjaTradera',
    body: (
      <>
        <p>
          Dodatek zapisuje do <code>Dokumenty\NinjaTrader 8\journal</code> każdy fill z każdego konta (<code>fills-RRRR-MM-DD.csv</code>), a ok. 90 s po ostatnim fillu świece 1m instrumentu (<code>bars-…</code>). Dziennik czyta ten folder przy każdym otwarciu i co ~10 s. Gdy otworzysz pozycję, na górze pojawia się karta <i>Otwarta pozycja</i>, w której od razu odhaczasz zasady. Jeśli przeglądarka zapomni zgodę na folder, pojawi się przycisk <i>Synchronizuj folder</i>.
        </p>
        <ul>
          <li><b>Zrzuty wykresu:</b> ok. 1,5 s po fillu, który otwiera pozycję, dokłada do niej albo ją zamyka, dodatek zapisuje zrzut każdego otwartego wykresu tego instrumentu (aktywna karta, okno nie może być zminimalizowane). Zrzuty widać w szczegółach trade'u. Obrazy zostają w folderze NinjaTradera.</li>
          <li><b>Okno „Zasady przed wejściem”</b> (Control Center → New): Twoje twarde zasady jako checklista, potwierdzenia, limit straty i okna bez wejść. Pasek jest pomarańczowy, dopóki nie odhaczysz wszystkich zasad, zielony gdy wszystko odhaczone, czerwony w oknie bez wejść. Zlecenie otwierające pozycję bez kompletu zasad albo w oknie bez wejść wywołuje ostrzeżenie z przyciskiem <i>Anuluj zlecenie</i>. Opcja <i>Blokuj wejście bez zasad</i> anuluje je od razu (pewnie działa dla zleceń limit i stop). Odhaczone zasady trafiają do trade'u, o ile nie oceniłeś go już w dzienniku.</li>
          <li><b>Historia sprzed instalacji:</b> w Trade Performance wybierz <i>Display → Trades</i>, ustaw zakres dat, kliknij prawym → <i>Export…</i> i zapisz CSV do folderu <code>journal</code>. Dodatek w ciągu ~5 min pobierze świece dla tych dni (Ninja musi być połączona).</li>
          <li>Do folderu możesz też wrzucać inne eksporty (np. Tradovate Performance). Duplikaty są pomijane.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'data',
    title: 'Twoje dane',
    body: (
      <ul>
        <li>Dane są tylko na Twoim komputerze. Nie ma serwera ani logowania, a strona blokuje każde połączenie poza własnym adresem (Content Security Policy), więc nic nie może zostać nigdzie wysłane.</li>
        <li><b>Zapis do pliku</b> (Chrome/Edge, <i>Ustawienia → Gdzie są Twoje dane</i>): każda zmiana trafia po ~2 s do <code>dziennik-dane.json</code> w wybranym folderze, a raz dziennie do <code>kopie\dziennik-RRRR-MM-DD.json</code> (14 ostatnich dni).</li>
        <li><b>Po wyczyszczeniu przeglądarki</b> wystarczy znowu wskazać ten sam folder: dziennik wczyta wszystko z pliku. Jeśli i plik, i przeglądarka mają trade'y, zapyta, które zachować.</li>
        <li><b>Inny komputer albo przeglądarka:</b> <i>Ustawienia → Pobierz kopię zapasową</i>, a na nowym miejscu <i>Przywróć z pliku</i> (albo wskaż ten sam folder z plikiem danych). Połączenie z folderem NinjaTradera trzeba wskazać ponownie.</li>
        <li>Przeglądarka trzyma dane osobno dla każdego adresu strony, więc dziennik otwierany pod innym adresem (np. wersja lokalna i online) jest pusty, dopóki nie przeniesiesz danych kopią zapasową albo plikiem z folderu. W Firefoksie i Safari zapis do folderu nie działa, zostaje ręczna kopia.</li>
      </ul>
    ),
  },
]

export function HelpPage() {
  const jump = (id: string) => document.getElementById(`help-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return (
    <div className="help">
      <div className="toolbar">
        <h2>Pomoc</h2>
      </div>
      <div className="toolbar small">
        {SECTIONS.map((s) => (
          <button key={s.id} onClick={() => jump(s.id)}>{s.title}</button>
        ))}
      </div>
      {SECTIONS.map((s) => (
        <section key={s.id} id={`help-${s.id}`} className="panel">
          <h3>{s.title}</h3>
          {s.body}
        </section>
      ))}
    </div>
  )
}
