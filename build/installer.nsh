!macro customInstall
  ; Start with a clean database on installation (no preconceived dev/test projects)
  Delete "$APPDATA\genomextract-desktop\genomextract.db"
  Delete "$APPDATA\genomextract-desktop\genomextract.db.tmp"
  ; Create an explicit Uninstall shortcut in the Start Menu alongside the app
  CreateDirectory "$SMPROGRAMS\GenomeXtract Desktop"
  CreateShortCut "$SMPROGRAMS\GenomeXtract Desktop\Uninstall GenomeXtract Desktop.lnk" "$INSTDIR\Uninstall GenomeXtract Desktop.exe" "" "$INSTDIR\Uninstall GenomeXtract Desktop.exe" 0
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\GenomeXtract Desktop\Uninstall GenomeXtract Desktop.lnk"
  RMDir "$SMPROGRAMS\GenomeXtract Desktop"
  RMDir /r "$APPDATA\genomextract-desktop"
!macroend
