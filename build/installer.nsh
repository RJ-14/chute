; Custom NSIS installer hook for Chute
; Writes an install-summary.json marker so Chute can display installation details
; and report an anonymous installer summary event to Matomo & GA4 on first launch
; (respecting the user's opt-out analytics setting).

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
