# Dziennik tradingowy

Darmowy dziennik do śledzenia trade'ów: wykres z Twoimi wejściami i wyjściami, zasady strategii do odhaczania, notatnik i statystyki. Działa w przeglądarce, nie trzeba nic instalować ani zakładać konta.

> ### 🔒 Twoje dane zostają u Ciebie
> **Nie zbieram żadnych danych.** Dziennik nie ma serwera, bazy danych ani kont. Wszystko, co widzisz w dzienniku (trade'y, notatki, zasady, wykresy), leży **na dysku Twojego komputera**: w przeglądarce i w pliku w folderze, który sam wskażesz. Strona tylko wczytuje aplikację, a przeglądarka blokuje jej wysyłanie czegokolwiek gdziekolwiek. Nikt inny nie widzi Twoich trade'ów, autor też nie.

**Link do dziennika: https://nasko-fal.github.io/trading-journal/**

Otwieraj go w **Chrome** albo **Edge**. W innych przeglądarkach nie działa połączenie z NinjaTraderem.

**Dziennik jest zrobiony z myślą o Windowsie**, bo na nim działa NinjaTrader 8. Na Macu sam dziennik otworzysz w Chrome, ale NinjaTradera i dodatku trzeba używać w Windowsie (np. przez Parallels). Ten wariant nie był testowany.

**[📖 Zobacz, jak działa dziennik: instrukcja ze zrzutami ekranu](instrukcja/README.md)**

**[▶ Demo z przykładowymi danymi](https://nasko-fal.github.io/trading-journal/?demo)**

[![Pulpit dziennika na przykładowych danych](instrukcja/obrazki/01-pulpit.png)](instrukcja/README.md)

## Instalacja krok po kroku

### 1. Dodatek do NinjaTradera

Dzięki niemu trade'y same trafiają do dziennika, bez eksportowania plików.

1. Otwórz plik dodatku: https://github.com/nasko-fal/trading-journal/blob/main/ninjatrader/TradeJournalExporter.cs
   i kliknij ikonę pobierania (strzałka w dół, *Download raw file*) w prawym górnym rogu, nad kodem.
2. Przenieś pobrany plik (zwykle jest w *Pobrane*) do folderu:
   `Dokumenty\NinjaTrader 8\bin\Custom\AddOns`
   (pełna ścieżka: `C:\Users\<Twoja nazwa>\Documents\NinjaTrader 8\bin\Custom\AddOns`)
3. Uruchom NinjaTradera. W głównym oknie (Control Center) kliknij **New → NinjaScript Editor**.
4. W edytorze naciśnij **F5** albo kliknij ikonę **Compile** na pasku u góry i poczekaj kilka sekund. Gdy na dole nie ma błędów, edytor możesz zamknąć.

Od teraz dodatek uruchamia się sam przy każdym starcie NinjaTradera.

### 2. Połączenie dziennika z NinjaTraderem

1. Otwórz zakładkę **Import**: https://nasko-fal.github.io/trading-journal/#/import
2. W sekcji *Automatyczny import z folderu* kliknij **Połącz folder**.
3. Wskaż folder `Dokumenty\NinjaTrader 8\journal` i zezwól przeglądarce na dostęp.
4. Opcjonalnie kliknij obok **Włącz powiadomienia** i zezwól. Dostaniesz powiadomienie, gdy otworzysz pozycję (przypomnienie o odhaczeniu zasad) i gdy ją zamkniesz (wynik i link do notatki), nawet jeśli karta dziennika jest w tle.

### 3. Zapis danych w pliku (ważne)

Bez tego dane są tylko w przeglądarce i znikną, jeśli ją wyczyścisz.

1. Otwórz **Ustawienia**: https://nasko-fal.github.io/trading-journal/#/settings i znajdź sekcję **Gdzie są Twoje dane**.
2. Kliknij **Wybierz folder i włącz zapis** i wskaż ten sam folder `journal`.

Dziennik zapisuje wtedy wszystko do pliku `dziennik-dane.json` i robi codzienną kopię w folderze `kopie`.

### 4. Starsze trade'y (opcjonalnie)

Żeby wczytać trade'y sprzed instalacji dodatku:

1. W NinjaTraderze wybierz **New → Trade Performance**.
2. Wybierz **Display → Trades** i ustaw zakres dat.
3. Kliknij prawym przyciskiem na tabeli → **Export…** i zapisz plik CSV w folderze `Dokumenty\NinjaTrader 8\journal`.

Dziennik sam go wczyta, a dodatek w ciągu kilku minut dociągnie świece do wykresów. NinjaTrader musi być wtedy połączony z danymi.

### 5. Twoje zasady

W [Ustawieniach](https://nasko-fal.github.io/trading-journal/#/settings) wpisz swoje zasady, limit straty na trade i godziny, w których nie wchodzisz w pozycje. Na start są tam przykładowe zasady, zmień je na swoje.

## Jak tego używać na co dzień

- Otwórz dziennik przed sesją i zostaw kartę otwartą. Nowe trade'y pojawiają się same w ciągu kilkunastu sekund.
- Gdy otworzysz pozycję, na górze dziennika pojawi się karta **Otwarta pozycja**. Odhacz w niej, które zasady spełniłeś.
- W NinjaTraderze możesz otworzyć okno **New → Zasady przed wejściem**. To ta sama lista zasad, widoczna obok wykresu. Ostrzeże Cię, jeśli wchodzisz w pozycję bez odhaczenia zasad.
- Jeśli na górze dziennika pojawi się przycisk **Synchronizuj folder**, kliknij go. Przeglądarka czasem prosi o ponowną zgodę na dostęp do folderu.

Szczegóły wszystkich funkcji są w zakładce **Pomoc**: https://nasko-fal.github.io/trading-journal/#/help

## Aktualizacje

- **Dziennik** aktualizuje się sam. Wystarczy odświeżyć stronę.
- **Dodatek do NinjaTradera**: jeśli pojawi się nowa wersja, pobierz plik jeszcze raz z [tego linku](https://github.com/nasko-fal/trading-journal/blob/main/ninjatrader/TradeJournalExporter.cs), podmień go w folderze `AddOns` i naciśnij F5 (albo *Compile*) w NinjaScript Editor.

## Coś nie działa?

- **Nie widzę trade'ów:** sprawdź, czy NinjaTrader jest włączony, a w zakładce [Import](https://nasko-fal.github.io/trading-journal/#/import) jest połączony folder `journal`.
- **Brak folderu `journal`:** dodatek nie jest skompilowany. Powtórz krok 1 i sprawdź, czy po F5 na dole edytora nie ma błędów.
- **Pusty dziennik po zmianie przeglądarki lub komputera:** w [Ustawieniach](https://nasko-fal.github.io/trading-journal/#/settings) wskaż ten sam folder z plikiem `dziennik-dane.json`, a dziennik wczyta dane.
