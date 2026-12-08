; DroidPocket for Windows - NSIS installer.
; Build with:  makensis installer.nsi        (stage\ must contain the payload)
; Output:      DroidPocket-Setup.exe
;
; Installs to %LOCALAPPDATA%\DroidPocket (per-user, no admin prompt), then runs
; setup.ps1 in a console so the first-run download has visible progress.

Unicode true

!include "MUI2.nsh"

Name "DroidPocket"
BrandingText "DroidPocket - Android 16 + Google Play"
OutFile "DroidPocket-Setup.exe"
InstallDir "$LOCALAPPDATA\DroidPocket"
InstallDirRegKey HKCU "Software\DroidPocket" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!define MUI_WELCOMEPAGE_TITLE "DroidPocket for Windows"
!define MUI_WELCOMEPAGE_TEXT "Android 16 with Google Play, streamed to your browser using your own GPU.$\r$\n$\r$\nInstalls to your user profile - no administrator rights needed.$\r$\n$\r$\nOn first launch it downloads the Play Store system image (large download, resumable) and checks that hardware virtualization is enabled."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Start DroidPocket now"
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchDroidPocket

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_LANGUAGE "English"

Function LaunchDroidPocket
  ; A real console window: setup.ps1 prints download progress and errors there.
  ; NSIS needs $\" for a literal quote - mixing ' and " inside one argument is a
  ; compile error (that is what broke the v0.1.2 build).
  ExecShell "open" "powershell.exe" "-NoProfile -ExecutionPolicy Bypass -File $\"$INSTDIR\setup.ps1$\""
FunctionEnd

Section "DroidPocket" SEC_MAIN
  SetAutoClose true
  SetOutPath "$INSTDIR"
  File /r "stage\*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\DroidPocket" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DroidPocket" "DisplayName" "DroidPocket"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DroidPocket" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""

  CreateShortCut "$DESKTOP\DroidPocket.lnk" "$INSTDIR\DroidPocket.cmd" "" "$INSTDIR\sdk\emulator\emulator.exe" 0
  CreateDirectory "$SMPROGRAMS\DroidPocket"
  CreateShortCut "$SMPROGRAMS\DroidPocket\DroidPocket.lnk" "$INSTDIR\DroidPocket.cmd" "" "$INSTDIR\sdk\emulator\emulator.exe" 0
  CreateShortCut "$SMPROGRAMS\DroidPocket\Uninstall DroidPocket.lnk" "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\DroidPocket.lnk"
  RMDir /r "$SMPROGRAMS\DroidPocket"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DroidPocket"
  DeleteRegKey HKCU "Software\DroidPocket"
SectionEnd
