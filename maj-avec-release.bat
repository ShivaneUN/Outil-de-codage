@rem Outil de codage : envoyer tes modifications AVEC une nouvelle version (release)
@rem Pour joindre des fichiers a la release (zip, .exe) : glisse-les sur ce fichier .bat.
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
title Outil de codage - mise a jour AVEC nouvelle version
git pull --rebase -q --autostash >nul 2>nul
rem --- numero de version : on propose le suivant (v1.0.3 -> v1.0.4) ---
set "DERN="
for /f "delims=" %%t in ('git describe --tags --abbrev=0 2^>nul') do set "DERN=%%t"
for /f "delims=" %%v in ('powershell -NoProfile -Command "$t='%DERN%'; if($t -match '^v?(\d+)\.(\d+)\.(\d+)$'){ 'v'+$matches[1]+'.'+$matches[2]+'.'+([int]$matches[3]+1) } else { 'v1.0.0' }"') do set "PROPOSE=%%v"
echo.
if defined DERN (echo  Derniere version : %DERN%) else (echo  Aucune version pour l'instant.)
set "VERSION=%PROPOSE%"
set /p "VERSION=  Numero de la nouvelle version [Entree = %PROPOSE%] : "
git rev-parse -q --verify "refs/tags/%VERSION%" >nul 2>nul
if not errorlevel 1 (
  echo  [!] La version %VERSION% existe deja. Relance et choisis un autre numero.
  pause
  exit /b 1
)
set "NOTES=Mise a jour du site"
set /p "NOTES=  Ce qui change, en une phrase [Entree = Mise a jour du site] : "

if defined CHANGE git commit -q -m "%VERSION% : %NOTES%"
git pull --rebase -q
if errorlevel 1 goto conflit
git tag -a "%VERSION%" -m "%VERSION% : %NOTES%"
git push
if errorlevel 1 goto rate
git push origin "%VERSION%"
if errorlevel 1 goto rate

rem --- la page Releases sur GitHub (avec les fichiers glisses sur ce .bat) ---
where gh >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [i] La version %VERSION% est envoyee ^(etiquette Git^).
  echo      Pour que la page "Releases" se cree toute seule, installe GitHub CLI :
  echo      https://cli.github.com  puis, une fois, dans une fenetre de commande :  gh auth login
  echo      En attendant : sur github.com, onglet Releases, "Draft a new release", choisis %VERSION%.
  goto fin
)
gh release create "%VERSION%" %* --title "%VERSION%" --notes "%NOTES%"
if errorlevel 1 (
  echo  [!] La release n'a pas pu etre creee ^(fais "gh auth login" une fois^). Le site, lui, est bien envoye.
  goto fin
)
echo  Release %VERSION% creee sur GitHub.

:fin
echo.
echo  ===== Version %VERSION% envoyee ! Cloudflare met le site a jour tout seul ^(1 a 2 minutes^). =====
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
echo  [!] Envoi rate ^(connexion ou connexion GitHub^). Relance ce fichier.
pause
exit /b 1