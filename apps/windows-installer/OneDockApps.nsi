Unicode True
Name "OneDock Apps"
OutFile "OneDock-Apps-x64-Setup.exe"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!define MUI_ICON "${__FILEDIR__}\onedock.ico"
!define MUI_ABORTWARNING
!define MUI_COMPONENTSPAGE_NODESC
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "OneDock Apps requires 64-bit Windows." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  InitPluginsDir
FunctionEnd

; Every product ships its own installer and retains its own uninstall entry.
!macro InstallApp Name Payload StagedName
  SetOutPath "$PLUGINSDIR"
  File /oname=${StagedName} "${Payload}"
  DetailPrint "Installing ${Name}..."
  ClearErrors
  ExecWait '"$PLUGINSDIR\${StagedName}" /S' $0
  ${If} ${Errors}
    StrCpy $0 1
  ${EndIf}
  ${If} $0 != 0
    DetailPrint "${Name} setup failed (exit code $0)."
    MessageBox MB_ICONSTOP "${Name} could not be installed (exit code $0)." /SD IDOK
    SetErrorLevel $0
    Quit
  ${EndIf}
!macroend

Section "OneDock Music" Music
  !insertmacro InstallApp "OneDock Music" "${MUSIC_SETUP}" "OneDock-Music-Setup.exe"
SectionEnd

Section "OneDock Drive" Sync
  !insertmacro InstallApp "OneDock Drive" "${SYNC_SETUP}" "OneDock-Sync-Setup.exe"
SectionEnd

Section "OneDock Office Suite" Office
  !insertmacro InstallApp "OneDock Office Suite" "${OFFICE_SETUP}" "OneDock-Office-Setup.exe"
SectionEnd
