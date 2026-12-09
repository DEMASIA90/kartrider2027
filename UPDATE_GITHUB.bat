@echo off
setlocal
cd /d "%~dp0"
title TURBO KART - GitHub 원클릭 업데이트
echo.
echo  ============================================
echo   TURBO KART  -  GitHub 원클릭 업데이트
echo  ============================================
echo.

where git >nul 2>nul
if errorlevel 1 goto NOGIT

rem 예전 버전의 수동 배포 파일 정리 (main.yml 하나로 자동 배포)
if exist ".github\workflows\github-pages.yml" del /q ".github\workflows\github-pages.yml"

if exist ".git" goto READY

echo  [처음 한 번만] 이 폴더를 GitHub 저장소와 연결합니다.
set "REPO=https://github.com/DEMASIA90/kartrider2027.git"
echo  기본 저장소: %REPO%
set /p "INPUT=다른 저장소면 주소를 붙여넣고, 맞으면 그냥 Enter: "
if not "%INPUT%"=="" set "REPO=%INPUT%"
git init -q
git symbolic-ref HEAD refs/heads/main
git remote add origin "%REPO%"
echo  GitHub 의 현재 파일 목록을 가져오는 중...
git fetch -q origin main
if errorlevel 1 (
  echo  [!] 저장소를 가져오지 못했습니다. 주소를 확인하세요: %REPO%
  rmdir /s /q .git
  pause
  exit /b 1
)
git reset -q origin/main

:READY
git config user.name >nul 2>nul || git config user.name "kartrider-updater"
git config user.email >nul 2>nul || git config user.email "updater@users.noreply.github.com"

echo  바뀐 파일:
git add -A
git status --short
git diff --cached --quiet
if not errorlevel 1 (
  echo   ^(없음^)
  goto SYNC
)
git commit -q -m "update %date% %time%"

:SYNC
echo.
echo  GitHub 와 맞추는 중...
git pull -q --rebase origin main
if errorlevel 1 (
  git rebase --abort >nul 2>nul
  echo  [!] GitHub 웹에서 같은 파일을 직접 고친 내용과 겹칩니다.
  echo      웹에서 고친 파일을 이 폴더에도 똑같이 반영한 뒤 다시 실행하세요.
  pause
  exit /b 1
)
echo  업로드 중... ^(처음이면 GitHub 로그인 창이 뜹니다^)
git push -u origin main
if errorlevel 1 (
  echo  [!] 업로드 실패. 로그인 창에서 로그인했는지, 인터넷이 되는지 확인하세요.
  pause
  exit /b 1
)

for /f "delims=" %%u in ('git remote get-url origin') do set "URL=%%u"
set "URL=%URL:.git=%"
echo.
echo  ============================================
echo   완료! 1~2분 뒤 사이트에 자동 반영됩니다.
echo   진행 상황: %URL%/actions
echo  ============================================
start "" "%URL%/actions"
pause
exit /b 0

:NOGIT
echo  [!] Git 이 설치되어 있지 않습니다.
echo      열리는 페이지에서 "Click here to download" 로 설치하세요.
echo      설치 옵션은 전부 기본값^(Next^)으로 두면 됩니다. 설치 후 이 파일을 다시 실행하세요.
start "" "https://git-scm.com/download/win"
pause
exit /b 1
