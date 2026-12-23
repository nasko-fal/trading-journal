# Jak działa dziennik

Dziennik pobiera trade'y z NinjaTradera, pokazuje je na wykresie i liczy statystyki. Nie składa zleceń i nie daje sygnałów.

Główne funkcje: **Pulpit**, **Trade'y** i **Wykres**. Reszta to opcjonalne [dodatki](#dodatki-opcjonalne).

**[Demo z przykładowymi danymi](https://nasko-fal.github.io/trading-journal/?demo)** (bez instalacji)

Instalacja: [główne README](../README.md). Dane na zrzutach są zmyślone.

## Pulpit

Wynik, win rate, profit factor, drawdown i krzywa kapitału. Statystyki wg godziny, dnia tygodnia, instrumentu, kierunku i sesji. Filtry przeliczają całą stronę.

![Pulpit](obrazki/01-pulpit.png)

Kalendarz z wynikiem każdego dnia i tygodnia:

![Kalendarz](obrazki/03-kalendarz.png)

## Trade'y

Lista trade'ów z filtrami po koncie, instrumencie, dniu i tagu.

![Lista trade'ów](obrazki/04-lista.png)

Szczegóły trade'u: wejście i wyjście na wykresie, interwały od 1m do 1d, VWAP i pivoty.

![Trade na wykresie](obrazki/05-trade-wykres.png)

**Zrzuty z NinjaTradera robią się automatycznie.** Dodatek zapisuje obraz wykresu przy wejściu, dołożeniu i wyjściu z pozycji, a dziennik pokazuje go pod trade'em. Wykres musi być otwarty i niezminimalizowany.

![Zrzut wykresu zapisany przy wyjściu (obraz przykładowy)](obrazki/05-zrzut-ninjatrader.png)

## Wykres

Wszystkie trade'y z jednego instrumentu na jednym wykresie. Lista po prawej służy do przybliżania i ukrywania trade'ów.

![Wykres instrumentu](obrazki/08-wykres.png)

---

# Dodatki (opcjonalne)

Główne funkcje działają bez nich.

## Ocena trade'u

Zasady Tak/Nie, notatka i tagi przy każdym trade. Pulpit porównuje potem wynik trade'ów z zasadami i bez. Zasady, limit straty i godziny bez wejść są w Ustawieniach.

![Ocena trade'u](obrazki/06-trade-ocena.png)

## Otwarta pozycja

Karta widoczna, gdy pozycja jest otwarta: zasady, notatka i zrzuty wklejane przez Ctrl+V.

![Otwarta pozycja](obrazki/07-otwarta-pozycja.png)

## Notatnik

Plan dnia i notatki z sesji. Notatki same łączą się z trade'ami.

![Notatnik](obrazki/10-notatnik.png)

## Spostrzeżenia

Wnioski o tradingu, sprawdzane na danych z trade'ów, oraz ocena samopoczucia.

![Spostrzeżenia](obrazki/12-spostrzezenia.png)

## Strategie

Opis strategii i lista jej elementów z wynikami.

![Strategie](obrazki/13-strategie.png)

## Okno „Zasady przed wejściem”

Lista zasad w NinjaTraderze, obok wykresu. Ostrzega przy zleceniu bez odhaczonych zasad.

---

## Dane

Dane są zapisane tylko lokalnie, na komputerze, na którym działa dziennik: w przeglądarce i, po włączeniu zapisu w Ustawieniach, w pliku na dysku. Bez zapisu do pliku znikają po wyczyszczeniu przeglądarki.
