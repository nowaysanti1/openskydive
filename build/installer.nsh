; Remove o arranque com o Windows ao desinstalar, mas nao ao atualizar.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OpenSkydive"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "OpenSkydive"
  ${endIf}
!macroend
