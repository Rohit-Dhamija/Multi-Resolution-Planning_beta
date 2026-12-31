Unicode true
RequestExecutionLevel user
!include "LogicLib.nsh"
!include "x64.nsh"
!include "Win\COM.nsh"
!include "payload.nsh"
!define BASE "$LOCALAPPDATA\Programs"
!define APPDIR "${BASE}\MultiResolutionPlanning"
!define ALTDIR "${APPDIR}-Desktop"
!define MENU "$SMPROGRAMS"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"
!define RUNKEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define EXE "${NAME}.exe"

Name "${NAME}"
OutFile "${OUTPUT}"
Icon "icon.ico"
UninstallIcon "icon.ico"
AllowSkipFiles off
AutoCloseWindow true
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Var work
Var previousVersion
Var previousIndex
Var linkIndex
Var link
Var owned
Var newLink

; The registry stores a number, never an arbitrary shortcut path to remove.
!macro ShortcutHelpers prefix
Function ${prefix}InspectLink
  StrCpy $link "${MENU}\${NAME}.lnk"
  ${If} $linkIndex != 0
    StrCpy $link "${MENU}\${NAME} (Desktop $linkIndex).lnk"
  ${EndIf}
  StrCpy $owned 0
  IfFileExists "$link" 0 done
  ; Read the raw target and arguments without invoking or resolving the shortcut.
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
  ${If} $0 P<> 0
    ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
    ${If} $1 P<> 0
      ${IPersistFile::Load} $1 '("$link",${STGM_READ}).r2'
      ${If} $2 = 0
        ${IShellLink::GetPath} $0 '(.r3,${NSIS_MAX_STRLEN},p0,4).r2'
        ${If} $2 = 0
        ${AndIf} $3 == "$INSTDIR\${EXE}"
          ${IShellLink::GetArguments} $0 '(.r4,${NSIS_MAX_STRLEN}).r2'
          ${If} $2 = 0
          ${AndIf} $4 == ""
            StrCpy $owned 1
          ${EndIf}
        ${EndIf}
      ${EndIf}
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
done:
FunctionEnd
!macroend
!insertmacro ShortcutHelpers ""
!insertmacro ShortcutHelpers "un."

; Never follow directory junctions to a different installation or user files.
!macro CheckDirectory dir
  System::Call 'kernel32::GetFileAttributesW(w "${dir}") i.r0'
  ${If} $0 != -1
    IntOp $0 $0 & 0x410
    IntCmp $0 16 +1 unsafe unsafe
  ${EndIf}
!macroend
!macro CheckFolder folder
  !insertmacro CheckDirectory "$INSTDIR\${folder}"
!macroend
!macro MakeFolder folder
  CreateDirectory "$work\old\${folder}"
  CreateDirectory "$INSTDIR\${folder}"
!macroend
!macro RemoveFolder folder
  RMDir "$INSTDIR\${folder}"
!macroend
!macro RemoveFile file
  Delete "$INSTDIR\${file}"
!macroend

; Swap just the known payload. Unrelated files stay in place, including on V1 repairs.
!macro ReplaceFile file
  ${If} ${FileExists} "$INSTDIR\${file}"
    StrCmp $previousVersion "" rollback
    !insertmacro CheckFile "${file}"
    Rename "$INSTDIR\${file}" "$work\old\${file}"
    IfErrors rollback
  ${EndIf}
  Rename "$work\new\${file}" "$INSTDIR\${file}"
  IfErrors rollback
!macroend
!macro CheckFile file
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\${file}") i.r0'
  IntOp $0 $0 & 0x410
  IntCmp $0 0 +1 rollback rollback
!macroend
!macro RestoreFile file
  ${IfNot} ${FileExists} "$work\new\${file}"
    Rename "$INSTDIR\${file}" "$work\new\${file}"
  ${EndIf}
  ${If} ${FileExists} "$work\old\${file}"
    Rename "$work\old\${file}" "$INSTDIR\${file}"
  ${EndIf}
!macroend
!macro AllFiles action
  !insertmacro ${action} "${EXE}"
  !insertmacro PayloadFiles ${action}
  !insertmacro ${action} "Uninstall.exe"
!macroend

Section "Install"
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP|MB_OK "This installer requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
  ; Never trust /D or a registry-provided destination. Only service recognized installs.
  StrCpy $INSTDIR "${APPDIR}"
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  ${If} $0 != ""
    StrCmp $0 "${ALTDIR}" 0 +2
    StrCpy $INSTDIR "${ALTDIR}"
    StrCmp $0 $INSTDIR 0 unsafe
    ReadRegStr $0 HKCU "${KEY}" "UninstallString"
    StrCmp $0 '"$INSTDIR\Uninstall.exe"' 0 unsafe
    ReadRegStr $previousVersion HKCU "${KEY}" "DisplayVersion"
    StrCmp $previousVersion "" unsafe
    ReadRegDWORD $previousIndex HKCU "${KEY}" "ShortcutIndex"
    StrCpy $linkIndex $previousIndex
  ${Else}
    ReadRegStr $0 HKCU "${KEY}" "UninstallString"
    StrCmp $0 "" 0 unsafe
    IfFileExists "$INSTDIR" 0 selected
    IfFileExists "${ALTDIR}" unsafe
    MessageBox MB_YESNO|MB_ICONQUESTION "The usual app folder is already in use. Install in ${ALTDIR} instead? Existing files will stay where they are." /SD IDNO IDYES +2
    Abort
    StrCpy $INSTDIR "${ALTDIR}"
  ${EndIf}
selected:
  !insertmacro CheckDirectory "$INSTDIR"
  !insertmacro PayloadFolders CheckFolder
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    ClearErrors
    FileOpen $0 "$INSTDIR\${EXE}" a
    IfErrors locked
    FileClose $0
  ${EndIf}
  ${If} $linkIndex == ""
    StrCpy $linkIndex 0
  ${EndIf}
chooseLink:
  Call InspectLink
  StrCmp $owned 1 stage
  IfFileExists "$link" 0 stage
  IntOp $linkIndex $linkIndex + 1
  Goto chooseLink
stage:
  ; A unique staging directory on the same volume permits rollback by rename.
  ClearErrors
  CreateDirectory "${BASE}"
  GetTempFileName $work "${BASE}"
  IfErrors failed
  Delete "$work"
  SetOutPath "$work\new"
  IfErrors failed
  File /r "${PAYLOAD}\*"
  WriteUninstaller "$work\new\Uninstall.exe"
  IfErrors failed
  SetOutPath "$INSTDIR"
  CreateDirectory "$work\old"
  !insertmacro PayloadFolders MakeFolder
  IfErrors failed
  !insertmacro AllFiles ReplaceFile

  Call InspectLink
  ${If} $owned != 1
    IfFileExists "$link" rollback
    ClearErrors
    CreateShortcut "$link" "$INSTDIR\${EXE}"
    IfErrors rollback
    StrCpy $newLink 1
  ${EndIf}
  ClearErrors
  ${If} $previousVersion == ""
    WriteRegStr HKCU "${KEY}" "DisplayName" "${NAME}"
    WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\${EXE}"
    WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegDWORD HKCU "${KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  ${EndIf}
  WriteRegDWORD HKCU "${KEY}" "ShortcutIndex" $linkIndex
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  IfErrors registrationFailed
  RMDir /r "$work"
  IfSilent done
  StrCmp $previousVersion "" 0 done
  ClearErrors
  Exec '"$INSTDIR\${EXE}"'
  IfErrors 0 done
  MessageBox MB_OK|MB_ICONINFORMATION "Installed. Open ${NAME} from the Start menu."
  Goto done

registrationFailed:
  ${If} $previousVersion == ""
    DeleteRegKey HKCU "${KEY}"
  ${Else}
    WriteRegStr HKCU "${KEY}" "DisplayVersion" "$previousVersion"
    ${If} $previousIndex == ""
      DeleteRegValue HKCU "${KEY}" "ShortcutIndex"
    ${Else}
      WriteRegDWORD HKCU "${KEY}" "ShortcutIndex" $previousIndex
    ${EndIf}
  ${EndIf}
  ${If} $newLink == 1
    Delete "$link"
  ${EndIf}
rollback:
  ClearErrors
  !insertmacro AllFiles RestoreFile
  IfErrors incomplete
  SetOutPath "${BASE}"
  ${If} $previousVersion == ""
    !insertmacro PayloadFolders RemoveFolder
    RMDir "$INSTDIR"
  ${EndIf}
  RMDir /r "$work"
failed:
  MessageBox MB_ICONSTOP|MB_OK "Could not complete installation. Check disk space and permissions, close ${NAME} and try again. Your plans were not changed." /SD IDOK
  Abort
incomplete:
  MessageBox MB_ICONSTOP|MB_OK "Could not finish restoring the previous app. Backup files remain at $work. Your plans were not changed." /SD IDOK
  Abort
unsafe:
  MessageBox MB_ICONSTOP|MB_OK "Setup could not verify the app folder or registration. Existing files have not been replaced." /SD IDOK
  Abort
locked:
  MessageBox MB_ICONSTOP|MB_OK "Close ${NAME} before updating, then run setup again." /SD IDOK
  Abort
done:
SectionEnd

Section "Uninstall"
  SetRegView 64
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  StrCmp $0 "$INSTDIR" 0 unsafe
  StrCmp $INSTDIR "${APPDIR}" +2
  StrCmp $INSTDIR "${ALTDIR}" 0 unsafe
  !insertmacro CheckDirectory "$INSTDIR"
  !insertmacro PayloadFolders CheckFolder
  ReadRegDWORD $linkIndex HKCU "${KEY}" "ShortcutIndex"
  Call un.InspectLink
  ClearErrors
  Delete "$INSTDIR\${EXE}"
  IfErrors unsafe
  !insertmacro PayloadFiles RemoveFile
  !insertmacro PayloadFolders RemoveFolder
  ${If} $owned == 1
    Delete "$link"
  ${EndIf}
  ReadRegStr $0 HKCU "${RUNKEY}" "${APP_ID}"
  ${If} $0 == '"$INSTDIR\${EXE}"'
    DeleteRegValue HKCU "${RUNKEY}" "${APP_ID}"
  ${EndIf}
  DeleteRegKey HKCU "${KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Goto done
unsafe:
  MessageBox MB_ICONSTOP|MB_OK "Close ${NAME} and uninstall from the original installation folder." /SD IDOK
  SetErrorLevel 1
  Abort
done:
SectionEnd
