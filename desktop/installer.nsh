!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

Var ShengYuDataDir

!macro ShengYuReadUpdateFlag
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "--updated" $1
!macroend

!macro ShengYuReadDataLocation outVar
  StrCpy ${outVar} ""
  ${If} ${FileExists} "$INSTDIR\data-location.txt"
    ClearErrors
    FileOpen $0 "$INSTDIR\data-location.txt" r
    ${IfNot} ${Errors}
      FileReadByte $0 $1
      FileReadByte $0 $2
      ${If} $1 == 255
      ${AndIf} $2 == 254
        FileReadUTF16LE $0 ${outVar}
        FileClose $0
      ${Else}
        FileClose $0
        FileOpen $0 "$INSTDIR\data-location.txt" r
        FileRead $0 ${outVar}
        FileClose $0
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
!ifndef BUILD_UNINSTALLER
Var ShengYuDataInput
Var ShengYuBrowseButton
Var ShengYuShortcutCheckbox
Var ShengYuShortcutRequested
!endif
!ifdef BUILD_UNINSTALLER
Var ShengYuDeleteDataCheckbox
Var ShengYuDeleteDataRequested
!endif

!ifndef BUILD_UNINSTALLER
Function ShengYuDataPageCreate
  !insertmacro ShengYuReadUpdateFlag
  ${IfNot} ${Errors}
    Abort
  ${EndIf}

  !insertmacro MUI_HEADER_TEXT "选择应用数据位置" "数据库、音频、音色样本、API 配置、缓存和日志都会保存在这里。"

  ReadRegStr $ShengYuDataDir HKCU "Software\ShengYu\VoiceStudio" "DataPath"
  ${If} $ShengYuDataDir == "$APPDATA\声屿"
    StrCpy $ShengYuDataDir "$APPDATA\ShengYuVoiceStudio"
  ${EndIf}
  ${If} $ShengYuDataDir == ""
    StrCpy $ShengYuDataDir "$APPDATA\ShengYuVoiceStudio"
  ${EndIf}

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 24u "完整应用数据目录："
  Pop $0
  ${NSD_CreateText} 0 27u 77% 14u "$ShengYuDataDir"
  Pop $ShengYuDataInput
  ${NSD_CreateBrowseButton} 79% 27u 21% 14u "浏览..."
  Pop $ShengYuBrowseButton
  ${NSD_OnClick} $ShengYuBrowseButton ShengYuBrowseDataDir

  ${NSD_CreateLabel} 0 50u 100% 30u "此位置与上一步的应用核心代码目录相互独立。卸载应用时默认保留这里的作品和配置。"
  Pop $0

  ${NSD_CreateCheckbox} 0 86u 100% 14u "安装完成后添加桌面快捷方式"
  Pop $ShengYuShortcutCheckbox
  ${NSD_Check} $ShengYuShortcutCheckbox

  nsDialogs::Show
FunctionEnd

Function ShengYuBrowseDataDir
  ${NSD_GetText} $ShengYuDataInput $ShengYuDataDir
  nsDialogs::SelectFolderDialog "选择声屿应用数据目录" "$ShengYuDataDir"
  Pop $0
  ${If} $0 != error
    StrCpy $ShengYuDataDir $0
    ${NSD_SetText} $ShengYuDataInput "$ShengYuDataDir"
  ${EndIf}
FunctionEnd

Function ShengYuDataPageLeave
  ${NSD_GetText} $ShengYuDataInput $ShengYuDataDir
  ${If} $ShengYuDataDir == ""
    MessageBox MB_ICONEXCLAMATION|MB_OK "请选择应用数据目录。"
    Abort
  ${EndIf}

  GetFullPathName $ShengYuDataDir "$ShengYuDataDir"
  StrLen $0 $ShengYuDataDir
  ${If} $0 > 3
    StrCpy $1 $ShengYuDataDir 1 -1
    ${If} $1 == "\"
      StrCpy $ShengYuDataDir $ShengYuDataDir -1
    ${EndIf}
  ${EndIf}
  ${GetRoot} "$ShengYuDataDir" $0
  ${If} $ShengYuDataDir == $0
    MessageBox MB_ICONSTOP|MB_OK "不能把磁盘根目录作为应用数据目录。"
    Abort
  ${EndIf}
  ${If} $ShengYuDataDir == "$PROFILE"
  ${OrIf} $ShengYuDataDir == "$APPDATA"
  ${OrIf} $ShengYuDataDir == "$LOCALAPPDATA"
    MessageBox MB_ICONSTOP|MB_OK "不能把整个用户目录或 AppData 目录作为应用数据目录，请选择其下的独立文件夹。"
    Abort
  ${EndIf}

  GetFullPathName $3 "$INSTDIR"
  ${If} $ShengYuDataDir == $3
    MessageBox MB_ICONSTOP|MB_OK "应用数据目录与安装目录不能相同。"
    Abort
  ${EndIf}
  StrCpy $4 "$3\"
  StrLen $1 $4
  StrCpy $2 "$ShengYuDataDir" $1
  ${If} $2 == $4
    MessageBox MB_ICONSTOP|MB_OK "应用数据目录必须位于安装目录之外。"
    Abort
  ${EndIf}
  StrCpy $4 "$ShengYuDataDir\"
  StrLen $1 $4
  StrCpy $2 $3 $1
  ${If} $2 == $4
    MessageBox MB_ICONSTOP|MB_OK "安装目录必须位于应用数据目录之外。"
    Abort
  ${EndIf}

  ClearErrors
  CreateDirectory "$ShengYuDataDir"
  ${If} ${Errors}
    MessageBox MB_ICONSTOP|MB_OK "无法创建所选数据目录，请选择其他位置。"
    Abort
  ${EndIf}

  ${NSD_GetState} $ShengYuShortcutCheckbox $ShengYuShortcutRequested
FunctionEnd

!macro customPageAfterChangeDir
  Page custom ShengYuDataPageCreate ShengYuDataPageLeave
!macroend

!macro customInit
  !insertmacro ShengYuReadUpdateFlag
  ${IfNot} ${Errors}
    !insertmacro ShengYuReadDataLocation $ShengYuDataDir
  ${EndIf}
!macroend

!macro customInstall
  ${If} $ShengYuDataDir == ""
    ReadRegStr $ShengYuDataDir HKCU "Software\ShengYu\VoiceStudio" "DataPath"
    ${If} $ShengYuDataDir == "$APPDATA\声屿"
      StrCpy $ShengYuDataDir "$APPDATA\ShengYuVoiceStudio"
    ${EndIf}
    ${If} $ShengYuDataDir == ""
      StrCpy $ShengYuDataDir "$APPDATA\ShengYuVoiceStudio"
    ${EndIf}
  ${EndIf}

  CreateDirectory "$ShengYuDataDir"
  WriteRegStr HKCU "Software\ShengYu\VoiceStudio" "DataPath" "$ShengYuDataDir"
  FileOpen $0 "$INSTDIR\data-location.txt" w
  FileWriteUTF16LE /BOM $0 "$ShengYuDataDir"
  FileClose $0
  FileOpen $0 "$ShengYuDataDir\.shengyu-data-root" w
  FileWrite $0 "ShengYu Voice Studio data root"
  FileClose $0

  !insertmacro ShengYuReadUpdateFlag
  ${If} ${Errors}
    ${If} $ShengYuShortcutRequested == ""
      StrCpy $ShengYuShortcutRequested ${BST_CHECKED}
    ${EndIf}
    ${If} $ShengYuShortcutRequested == ${BST_CHECKED}
      CreateShortCut "$DESKTOP\ShengYu Voice Studio.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
    ${Else}
      Delete "$DESKTOP\ShengYu Voice Studio.lnk"
    ${EndIf}
  ${Else}
    IfFileExists "$DESKTOP\ShengYu Voice Studio.lnk" 0 +2
      CreateShortCut "$DESKTOP\ShengYu Voice Studio.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  ${EndIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
!endif

!ifdef BUILD_UNINSTALLER
Function un.ShengYuUninstallPageCreate
  !insertmacro MUI_HEADER_TEXT "卸载声屿" "应用核心代码将被删除，您可以选择是否同时删除全部应用数据。"

  !insertmacro ShengYuReadDataLocation $ShengYuDataDir

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 34u "卸载程序会删除整个应用核心代码目录：$\r$\n$INSTDIR"
  Pop $0
  ${NSD_CreateLabel} 0 42u 100% 34u "当前应用数据目录：$\r$\n$ShengYuDataDir"
  Pop $0
  ${NSD_CreateCheckbox} 0 86u 100% 16u "同时永久删除应用数据、作品、音色样本、API 配置、缓存和日志"
  Pop $ShengYuDeleteDataCheckbox

  ${NSD_CreateLabel} 0 110u 100% 28u "默认不勾选。删除应用数据后无法通过重新安装恢复，请先在本地工作区导出备份。"
  Pop $0

  nsDialogs::Show
FunctionEnd

Function un.ShengYuUninstallPageLeave
  ${NSD_GetState} $ShengYuDeleteDataCheckbox $ShengYuDeleteDataRequested
  ${If} $ShengYuDeleteDataRequested == ${BST_CHECKED}
    MessageBox MB_ICONEXCLAMATION|MB_YESNO|MB_DEFBUTTON2 "确定永久删除全部声屿应用数据吗？此操作无法撤销。" IDYES +2
    Abort
  ${EndIf}
FunctionEnd

!macro customUnWelcomePage
  UninstPage custom un.ShengYuUninstallPageCreate un.ShengYuUninstallPageLeave
!macroend

!macro customUnInstall
  !insertmacro ShengYuReadUpdateFlag
  ${IfNot} ${Errors}
    DeleteRegValue HKCU "Software\ShengYu\VoiceStudio" "DeleteDataOnUninstall"
    Goto shengyu_uninstall_done
  ${EndIf}
  Delete "$DESKTOP\ShengYu Voice Studio.lnk"
  Delete "$DESKTOP\声屿.lnk"
  ${If} $ShengYuDataDir == ""
    !insertmacro ShengYuReadDataLocation $ShengYuDataDir
  ${EndIf}
  ReadRegStr $2 HKCU "Software\ShengYu\VoiceStudio" "DeleteDataOnUninstall"
  DeleteRegValue HKCU "Software\ShengYu\VoiceStudio" "DeleteDataOnUninstall"
  ${If} $2 == "1"
    StrCpy $ShengYuDeleteDataRequested ${BST_CHECKED}
  ${EndIf}
  ${If} $ShengYuDeleteDataRequested == ${BST_CHECKED}
    ${If} $ShengYuDataDir == ""
      Goto data_marker_missing
    ${EndIf}
    GetFullPathName $ShengYuDataDir "$ShengYuDataDir"
    StrLen $0 $ShengYuDataDir
    ${If} $0 > 3
      StrCpy $1 $ShengYuDataDir 1 -1
      ${If} $1 == "\"
        StrCpy $ShengYuDataDir $ShengYuDataDir -1
        StrLen $0 $ShengYuDataDir
      ${EndIf}
    ${EndIf}
    ${If} $0 <= 3
    ${OrIf} $ShengYuDataDir == "$PROFILE"
    ${OrIf} $ShengYuDataDir == "$APPDATA"
    ${OrIf} $ShengYuDataDir == "$LOCALAPPDATA"
    ${OrIf} $ShengYuDataDir == "$WINDIR"
    ${OrIf} $ShengYuDataDir == "$PROGRAMFILES"
    ${OrIf} $ShengYuDataDir == "$PROGRAMFILES64"
    ${OrIf} $ShengYuDataDir == "$INSTDIR"
      Goto data_marker_missing
    ${EndIf}
    IfFileExists "$ShengYuDataDir\.shengyu-data-root" 0 data_marker_missing
    RMDir /r "$ShengYuDataDir"
    DeleteRegKey HKCU "Software\ShengYu\VoiceStudio"
    Goto data_cleanup_done
    data_marker_missing:
      MessageBox MB_ICONEXCLAMATION|MB_OK "未找到声屿数据目录安全标记或路径无效，已停止删除数据；应用核心代码仍会正常卸载。"
    data_cleanup_done:
  ${EndIf}
  shengyu_uninstall_done:
!macroend
!endif
