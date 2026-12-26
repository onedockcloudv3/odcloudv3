!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!ifndef BUILD_UNINSTALLER
Var OneDockSync
Var OneDockBackup
Var OneDockDrive
Var OneDockDialog
Var OneDockSyncCheck
Var OneDockBackupCheck
Var OneDockDriveCheck
!endif

!macro customInit
  StrCpy $OneDockSync "1"
  StrCpy $OneDockBackup "1"
  StrCpy $OneDockDrive "1"
  IfFileExists "$APPDATA\OneDock\components.ini" 0 onedock_components_legacy
  ReadINIStr $OneDockSync "$APPDATA\OneDock\components.ini" "Components" "Sync"
  ReadINIStr $OneDockBackup "$APPDATA\OneDock\components.ini" "Components" "Backup"
  ReadINIStr $OneDockDrive "$APPDATA\OneDock\components.ini" "Components" "Drive"
  Goto onedock_components_loaded
onedock_components_legacy:
  IfFileExists "$APPDATA\OneDock Sync\components.ini" 0 onedock_components_loaded
  ReadINIStr $OneDockSync "$APPDATA\OneDock Sync\components.ini" "Components" "Sync"
  ReadINIStr $OneDockBackup "$APPDATA\OneDock Sync\components.ini" "Components" "Backup"
  ReadINIStr $OneDockDrive "$APPDATA\OneDock Sync\components.ini" "Components" "Drive"
onedock_components_loaded:
!macroend

!macro customPageAfterChangeDir
  Page custom OneDockComponentsPage OneDockComponentsLeave
!macroend

!ifndef BUILD_UNINSTALLER
Function OneDockComponentsPage
  !insertmacro MUI_HEADER_TEXT "Choose OneDock components" "Install the tools you want on this PC."
  nsDialogs::Create 1018
  Pop $OneDockDialog
  ${NSD_CreateLabel} 0 0 100% 30u "OneDock Core is always installed. Select the optional components you want to use:"
  Pop $0
  ${NSD_CreateCheckbox} 0 42u 100% 18u "OneDock File Sync - keep selected PC folders in sync with OneDock Drive"
  Pop $OneDockSyncCheck
  ${NSD_CreateCheckbox} 0 72u 100% 18u "OneDock Backup - schedule independent backups of important folders"
  Pop $OneDockBackupCheck
  ${NSD_CreateCheckbox} 0 102u 100% 18u "OneDock Drive - browse, upload and download cloud files"
  Pop $OneDockDriveCheck
  ${If} $OneDockSync == "1"
    ${NSD_Check} $OneDockSyncCheck
  ${Else}
    ${NSD_Uncheck} $OneDockSyncCheck
  ${EndIf}
  ${If} $OneDockBackup == "1"
    ${NSD_Check} $OneDockBackupCheck
  ${Else}
    ${NSD_Uncheck} $OneDockBackupCheck
  ${EndIf}
  ${If} $OneDockDrive == "1"
    ${NSD_Check} $OneDockDriveCheck
  ${Else}
    ${NSD_Uncheck} $OneDockDriveCheck
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function OneDockComponentsLeave
  ${NSD_GetState} $OneDockSyncCheck $OneDockSync
  ${NSD_GetState} $OneDockBackupCheck $OneDockBackup
  ${NSD_GetState} $OneDockDriveCheck $OneDockDrive
  ${If} $OneDockSync == 0
  ${AndIf} $OneDockBackup == 0
  ${AndIf} $OneDockDrive == 0
    MessageBox MB_ICONEXCLAMATION|MB_OK "Select at least one OneDock component."
    Abort
  ${EndIf}
FunctionEnd
!endif

!macro customInstall
  CreateDirectory "$APPDATA\OneDock"
  WriteINIStr "$APPDATA\OneDock\components.ini" "Components" "Sync" "$OneDockSync"
  WriteINIStr "$APPDATA\OneDock\components.ini" "Components" "Backup" "$OneDockBackup"
  WriteINIStr "$APPDATA\OneDock\components.ini" "Components" "Drive" "$OneDockDrive"
!macroend
