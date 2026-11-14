@rem Outil de codage : envoyer une mise a jour SANS nouvelle version (release)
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

rem --- 1re fois : on telecharge le depot a cote de ce fichier ---
if not exist "Outil-de-codage\.git" (
  echo  Premiere fois : telechargement du depot ShivaneUN/Outil-de-codage...
  echo  ^(une fenetre GitHub peut s'ouvrir pour te connecter : accepte^)
  git clone https://github.com/ShivaneUN/Outil-de-codage.git "Outil-de-codage"
  if errorlevel 1 (
    echo  [!] Telechargement rate : verifie ta connexion et ta connexion GitHub.
    pause
    exit /b 1
  )
)
if not exist "NOUVEAUX" mkdir "NOUVEAUX"

rem --- le zip complet dans NOUVEAUX : on prend son dossier A-publier ---
set "SRC=NOUVEAUX"
if exist "NOUVEAUX\outil-de-codage-tout.zip" (
  echo  Zip trouve : decompression...
  if exist "%TEMP%\odc-maj" rmdir /s /q "%TEMP%\odc-maj"
  powershell -NoProfile -Command "Expand-Archive -LiteralPath 'NOUVEAUX\outil-de-codage-tout.zip' -DestinationPath '%TEMP%\odc-maj' -Force"
  if exist "%TEMP%\odc-maj\outil-de-codage\A-publier" set "SRC=%TEMP%\odc-maj\outil-de-codage\A-publier"
)
set "OK="
if exist "%SRC%\outil-de-codage.html" set "OK=1"
if exist "%SRC%\atelier.html" set "OK=1"
if exist "%SRC%\codemirror.js" set "OK=1"
if not defined OK (
  echo  [!] Le dossier NOUVEAUX est vide : mets-y les fichiers recus ^(ou le zip outil-de-codage-tout.zip^), puis relance.
  pause
  exit /b 1
)

echo  Copie des nouveaux fichiers dans A-publier...
for %%F in (outil-de-codage.html atelier.html codemirror.js sw.js manifest.webmanifest _redirects icon-180.png icon-192.png icon-512.png icon-maskable-512.png) do (
  if exist "%SRC%\%%F" (
    copy /y "%SRC%\%%F" "Outil-de-codage\A-publier\%%F" >nul
    echo    + %%F
  )
)

cd /d "%~dp0Outil-de-codage"
git pull --rebase --autostash -q
git add -A A-publier
for /f "delims=" %%d in ('powershell -NoProfile -Command "Get-Date -Format \"yyyy-MM-dd HH:mm\""') do set "QUAND=%%d"
set "CHANGE="
git diff --cached --quiet
if errorlevel 1 set "CHANGE=1"
title Outil de codage - mise a jour (sans release)
if not defined CHANGE (
  echo.
  echo  Rien n'a change : ces fichiers sont deja en ligne.
  cd /d "%~dp0"
  pause
  exit /b 0
)
git commit -q -m "Mise a jour du site (%QUAND%)"
git push
if errorlevel 1 (
  echo  [!] Envoi rate ^(connexion ou connexion GitHub^). Rien n'est perdu : relance ce fichier.
  cd /d "%~dp0"
  pause
  exit /b 1
)
cd /d "%~dp0"
del /q "NOUVEAUX\*" >nul 2>nul
if exist "%TEMP%\odc-maj" rmdir /s /q "%TEMP%\odc-maj"
echo.
echo  ===== Envoye ! Cloudflare met le site a jour tout seul ^(1 a 2 minutes^). =====
echo.
pause