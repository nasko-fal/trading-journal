@echo off
chcp 65001 >nul
title Dziennik tradingowy
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Brak Node.js. Zainstaluj wersje LTS z https://nodejs.org i uruchom ten plik ponownie.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)"
if errorlevel 1 (
  echo Masz za stara wersje Node.js. Zainstaluj aktualna wersje LTS z https://nodejs.org i uruchom ten plik ponownie.
  pause
  exit /b 1
)

rem Pobierz najnowsza wersje, jesli folder jest repozytorium git (bledy pomijamy, np. brak internetu)
if exist ".git" (
  where git >nul 2>nul && git pull --ff-only
)

echo Sprawdzam zaleznosci (za pierwszym razem potrwa to chwile)...
call npm install --no-audit --no-fund --loglevel=error || (pause & exit /b 1)

echo Buduje dziennik...
call npm run build || (pause & exit /b 1)

echo.
echo Dziennik dziala pod adresem http://localhost:4321
echo Zostaw to okno otwarte. Zamkniecie okna wylacza dziennik.
echo.
call npx vite preview --port 4321 --strictPort --open
