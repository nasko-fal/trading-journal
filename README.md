# Dziennik tradingowy

Dziennik tradingowy dla kont propowych (Tradovate, NinjaTrader) działający w przeglądarce: trade'y na wykresie, zasady strategii, notatnik, statystyki. Dane zostają na Twoim komputerze.

## Jak zacząć

Dziennik to strona internetowa, którą otwierasz w **Chrome albo Edge**. Nic nie instalujesz, nie zakładasz konta i nie logujesz się.

1. Otwórz link do dziennika (stronę tego repozytorium na GitHub Pages).
2. W dzienniku: *Ustawienia → Gdzie są Twoje dane → Wybierz folder i włącz zapis*, żeby dane były też w pliku na Twoim komputerze, a nie tylko w przeglądarce.
3. Jeśli handlujesz w NinjaTraderze, zainstaluj [dodatek](#dodatek-do-ninjatradera). Bez niego importujesz raporty CSV ręcznie w zakładce *Import*.

**Twoje dane nie trafiają na żaden serwer.** Strona tylko dostarcza aplikację. Trade'y, notatki i pliki z folderu NinjaTradera czyta i zapisuje Twoja przeglądarka na Twoim komputerze, a strona blokuje wysyłanie czegokolwiek gdziekolwiek. Autor nie widzi niczyich danych.

Pierwsze otwarcie daje pusty dziennik z przykładowymi zasadami do zmiany w *Ustawieniach*. Opis wszystkich funkcji jest w zakładce **Pomoc**. Nowe wersje pojawiają się same po odświeżeniu strony.

## Dodatek do NinjaTradera

Zapisuje fille, świece 1m i zrzuty wykresów do `Dokumenty\NinjaTrader 8\journal`, a dziennik sam je stamtąd czyta. Dodaje też okno *Zasady przed wejściem*.

1. Skopiuj [`ninjatrader/TradeJournalExporter.cs`](ninjatrader/TradeJournalExporter.cs) do `Dokumenty\NinjaTrader 8\bin\Custom\AddOns\`.
2. W NinjaTraderze: **New → NinjaScript Editor**, naciśnij **F5** (kompilacja). Dodatek startuje sam, także po każdym uruchomieniu Ninji.
3. W dzienniku: *Import → Automatyczny import z folderu → Połącz folder* i wskaż `Dokumenty\NinjaTrader 8\journal`.

## Uruchomienie bez internetu (opcjonalnie)

Zainstaluj [Node.js LTS](https://nodejs.org), pobierz repozytorium (*Code → Download ZIP*), rozpakuj i kliknij dwukrotnie `uruchom-dziennik.bat`. Dziennik działa wtedy pod `http://localhost:4321`. To osobny adres, więc dane z wersji online trzeba przenieść kopią zapasową (*Ustawienia → Pobierz kopię zapasową* / *Przywróć z pliku*).

## Dla programisty

```bash
npm install
npm run dev     # http://localhost:5173
npm test
npm run build
```
