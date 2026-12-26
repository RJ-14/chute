; Custom NSIS installer hook for Chute
; Writes an install-summary.json marker so Chute can display installation details
; and report an anonymous installer summary event to Matomo & GA4 on first launch
; (respecting the user's opt-out analytics setting).

; "Restart" in Chute starts this installer with --updated. The user has already chosen, so it asks nothing again:
; "for all users?" would even make a second installation. With --force-run Chute comes back by itself.
; An installation for all users still needs the administrator, so that one keeps its window.
!macro customInit
  ${if} ${isUpdated}
  ${andIf} $hasPerMachineInstallation == "0"
    SetSilent silent
  ${endIf}
!macroend

!macro customInstall
  CreateDirectory "$APPDATA\chute"
  FileOpen $0 "$APPDATA\chute\install-summary.json" w
  FileWrite $0 '{$\r$\n'
  FileWrite $0 '  "installedAt": "${__DATE__} ${__TIME__}",$\r$\n'
  FileWrite $0 '  "version": "${VERSION}",$\r$\n'
  FileWrite $0 '  "installerType": "nsis",$\r$\n'
  FileWrite $0 '  "startMenuShortcut": true,$\r$\n'
  FileWrite $0 '  "desktopShortcut": true,$\r$\n'
  FileWrite $0 '  "arch": "x64",$\r$\n'
  FileWrite $0 '  "platform": "windows"$\r$\n'
  FileWrite $0 '}$\r$\n'
  FileClose $0
!macroend
