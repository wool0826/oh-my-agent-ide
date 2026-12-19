; electron-builder picks this file up as nsis.include (T-0491).
;
; The stock check kills a running app about a second after it asks, so its before-quit never ran (Workers and sessions
; not stopped, state not written). Here the running app is asked to quit as the user would: a second launch with
; --quit-for-update, which the running app gets as its second-instance event (main/index.ts). The installer waits up to
; a minute for it to be gone; only an app still there after that (an old version that does not know the flag) gets the
; stock check, which closes it by force.
; After an update from the app itself (--updated) the app is already quitting, so it is only waited for.

; A custom check makes electron-builder leave out what the stock one (used below as the fallback) needs.
!include "getProcessInfo.nsh"
Var pid

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
  ; Installed to another folder than the running app's: there is no exe here to ask with, so the stock check goes on.
  ${if} $R0 == 0
  ${andIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${ifNot} ${isUpdated}
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK omaAskQuit
      Quit
      omaAskQuit:
      DetailPrint "$(appClosing)"
      ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --quit-for-update'
    ${endIf}
    StrCpy $R1 0
    omaWaitQuit:
      Sleep 1000
      IntOp $R1 $R1 + 1
      !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
      ${if} $R0 == 0
      ${andIf} $R1 < 60
        Goto omaWaitQuit
      ${endIf}
  ${endIf}
  !insertmacro _CHECK_APP_RUNNING
!macroend
