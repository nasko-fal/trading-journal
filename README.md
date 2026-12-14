# Dziennik tradingowy

Dziennik tradingowy dla kont propowych (Tradovate, NinjaTrader): trade'y na wykresie, zasady strategii, notatnik, statystyki. Działa w przeglądarce **Chrome albo Edge**, bez instalacji, konta i logowania.

## Jak zacząć

1. Otwórz stronę dziennika (link w sekcji *About* po prawej albo `https://<login>.github.io/<nazwa-repo>/`).
2. W dzienniku: *Ustawienia → Gdzie są Twoje dane → Wybierz folder i włącz zapis*, żeby dane były też w pliku na Twoim komputerze.
3. Jeśli handlujesz w NinjaTraderze, zainstaluj dodatek (niżej). Bez niego importujesz raporty CSV w zakładce *Import*.

Opis wszystkich funkcji jest w zakładce **Pomoc**. Nowe wersje pojawiają się same po odświeżeniu strony.

**Twoje dane nie trafiają na żaden serwer.** Strona tylko dostarcza aplikację. Trade'y, notatki i pliki z folderu NinjaTradera czyta i zapisuje Twoja przeglądarka na Twoim komputerze, a strona blokuje wysyłanie czegokolwiek gdziekolwiek.

## Dodatek do NinjaTradera

Zapisuje fille, świece 1m i zrzuty wykresów do `Dokumenty\NinjaTrader 8\journal`, a dziennik sam je stamtąd czyta. Dodaje też okno *Zasady przed wejściem*.

1. Pobierz [`ninjatrader/TradeJournalExporter.cs`](ninjatrader/TradeJournalExporter.cs) (przycisk *Download raw file*) i skopiuj do `Dokumenty\NinjaTrader 8\bin\Custom\AddOns\`.
2. W NinjaTraderze: **New → NinjaScript Editor**, naciśnij **F5** (kompilacja). Dodatek startuje sam, także po każdym uruchomieniu Ninji.
3. W dzienniku: *Import → Automatyczny import z folderu → Połącz folder* i wskaż `Dokumenty\NinjaTrader 8\journal`.
