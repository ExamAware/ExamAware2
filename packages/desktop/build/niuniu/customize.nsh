; ExamAware hooks for the optional NiuNiuSetupSkin installer framework.
; GPL-3.0-only. No vendor code or asset lives here.
; Behaviour parity with build/installer.nsh:
;   - .ea2 file association (HKCR\ExamAware.Document)
;   - icon-cache refresh (SHChangeNotify)
;   - control-enrollment uninstall block
; Shortcuts, admin elevation and install path are handled by the framework itself.

!include "LogicLib.nsh"

!define EA2_ASSOC_KEY "ExamAware.Document"
!define EA2_CONTROL_MSG "设备仍受集控管理（已绑定学校集控中心），禁止卸载。请先由集控管理员解除绑定后再卸载。"

Function RegisterEa2Association
  SetRegView 64
  WriteRegStr HKCR ".ea2" "" "${EA2_ASSOC_KEY}"
  WriteRegStr HKCR "${EA2_ASSOC_KEY}" "" "ExamAware 考试档案文件"
  WriteRegStr HKCR "${EA2_ASSOC_KEY}\DefaultIcon" "" '"$INSTDIR\${EXE_NAME},0"'
  WriteRegStr HKCR "${EA2_ASSOC_KEY}\shell\open\command" "" '"$INSTDIR\${EXE_NAME}" "%1"'
  System::Call 'shell32.dll::SHChangeNotify(l, l, i, i) v (0x08000000, 0, 0, 0)'
FunctionEnd

Function CustomizeInit
  ; Chinese-only installer: force zh-CN and hide bound controls without renaming them.
  nsNiuniuSkin::SetCurrentLangId 2052
  nsNiuniuSkin::AutoChangeControlTextByLanguage
  nsNiuniuSkin::ResetLicenseFileEx $hInstallDlg "licence_2052.rtf" "editLicense" 1
  nsNiuniuSkin::SetControlAttribute $hInstallDlg "chkAutoRun" "visible" "false"
  nsNiuniuSkin::SetControlAttribute $hInstallDlg "comboLanguageSelect" "visible" "false"

  Call RegisterEa2Association
FunctionEnd

Function un.CustomizeUnInit
  nsNiuniuSkin::SetControlAttribute $hInstallDlg "title" "visible" "true"
FunctionEnd

Function un.OnCustomizeUnInstall
  ; Control enrolment block: same markers as the stock electron-builder installer.
  SetRegView 64
  ReadRegStr $0 HKCU "Software\ExamAware\ControlEnrolled" "data"
  ${If} $0 != ""
    MessageBox MB_ICONSTOP|MB_OK "${EA2_CONTROL_MSG}"
    Abort
  ${EndIf}

  ExpandEnvStrings $0 "%ProgramData%\ExamAware\control-device.json"
  ${If} ${FileExists} "$0"
    MessageBox MB_ICONSTOP|MB_OK "${EA2_CONTROL_MSG}"
    Abort
  ${EndIf}

  DeleteRegKey HKCR ".ea2"
  DeleteRegKey HKCR "${EA2_ASSOC_KEY}"
  System::Call 'shell32.dll::SHChangeNotify(l, l, i, i) v (0x08000000, 0, 0, 0)'
FunctionEnd

Function ResetUIByLanguageEx
FunctionEnd

; Runs after the install section completes; tracks the real $INSTDIR.
Function .onInstSuccess
  Call RegisterEa2Association
FunctionEnd
