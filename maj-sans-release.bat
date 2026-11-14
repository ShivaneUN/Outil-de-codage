@rem Outil de codage : envoyer tes modifications SANS nouvelle version (release)
@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where git >nul 2>nul
if errorlevel 1 (
  echo  [!] Git n'est pas installe : https://git-scm.com/download/win ^(boutons "Next"^), puis relance.
  pause
  exit /b 1
)

rem --- ce fichier doit etre DANS le dossier de ton depot (a cote de A-publier) ---
set "DEPOT=%~dp0"
if not exist "%DEPOT%.git" if exist "%~dp0Outil-de-codage\.git" set "DEPOT=%~dp0Outil-de-codage\"
if not exist "%DEPOT%.git" (
  echo  [!] Ce fichier n'est pas dans le dossier de ton depot GitHub.
  echo      Mets-le dans le dossier qui contient A-publier ^(ton depot Outil-de-codage^), puis relance.
  pause
  exit /b 1
)
cd /d "%DEPOT%"
rem un ancien telechargement du depot dans le depot lui-meme ne doit pas partir sur GitHub
if exist "Outil-de-codage\.git" findstr /x /c:"Outil-de-codage/" ".git\info\exclude" >nul 2>nul || echo Outil-de-codage/>>".git\info\exclude"
if exist "NOUVEAUX" findstr /x /c:"NOUVEAUX/" ".git\info\exclude" >nul 2>nul || echo NOUVEAUX/>>".git\info\exclude"

rem --- nom et e-mail pour GitHub (demandes une seule fois) ---
for /f "delims=" %%i in ('git config --global user.name 2^>nul') do set "GNOM=%%i"
if not defined GNOM (
  set /p "GNOM=  Ton nom (affiche sur GitHub) : "
  call git config --global user.name "%%GNOM%%"
)
for /f "delims=" %%i in ('git config --global user.email 2^>nul') do set "GMAIL=%%i"
if not defined GMAIL (
  set /p "GMAIL=  Ton e-mail GitHub : "
  call git config --global user.email "%%GMAIL%%"
)

rem --- ce que tu as modifie dans le dossier ---
git add -A
set "CHANGE="
git diff --cached --quiet
if errorlevel 1 set "CHANGE=1"
if defined CHANGE (
  echo.
  echo  Ce qui va partir sur GitHub :
  git -c core.quotepath=off diff --cached --name-status
  echo.
)
for /f "delims=" %%d in ('powershell -NoProfile -Command "Get-Date -Format \"yyyy-MM-dd HH:mm\""') do set "QUAND=%%d"
title Outil de codage - mise a jour (sans release)
if not defined CHANGE (
  echo.
  echo  Rien n'a change dans le dossier : tout est deja sur GitHub.
  git pull --rebase -q >nul 2>nul
  pause
  exit /b 0
)
git commit -q -m "Mise a jour du site (%QUAND%)"
git pull --rebase -q
if errorlevel 1 goto conflit
git push
if errorlevel 1 goto rate
echo.
echo  ===== Envoye ! Cloudflare met le site a jour tout seul ^(1 a 2 minutes^). =====
echo.
pause
exit /b 0

:conflit
git rebase --abort >nul 2>nul
echo  [!] Le depot a change sur GitHub ^(modifie ailleurs^) au meme endroit que toi.
echo      Tes modifications sont gardees ici ^(enregistrees en local^). Ecris-moi ce message, je t'aide a les reunir.
pause
exit /b 1

:rate
echo  [!] Envoi rate ^(connexion ou connexion GitHub^). Rien n'est perdu : relance ce fichier.
pause
exit /b 1