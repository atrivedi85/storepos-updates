; Firewall rules for tablets on the restaurant's own Wi-Fi. The installer runs elevated (perMachine),
; so netsh can add them. They apply only on networks Windows calls "Private" and only to devices on
; the same local network. Rules are removed by name only.

!macro customInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Restaurant Desk Secure Network"'
  Pop $0
  nsExec::Exec 'netsh advfirewall firewall add rule name="Restaurant Desk Secure Network" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=TCP localport=443,3441-3470 profile=private remoteip=localsubnet enable=yes'
  Pop $0
  ; Server tablets, kitchen screens and a second register (plain HTTP on the local network)
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Restaurant Desk Tablets"'
  Pop $0
  nsExec::Exec 'netsh advfirewall firewall add rule name="Restaurant Desk Tablets" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=TCP localport=3001-3030 profile=private remoteip=localsubnet enable=yes'
  Pop $0
  ; Lets tablets find this PC by name (mDNS)
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Restaurant Desk Discovery"'
  Pop $0
  nsExec::Exec 'netsh advfirewall firewall add rule name="Restaurant Desk Discovery" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=UDP localport=5353 profile=private remoteip=localsubnet enable=yes'
  Pop $0
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Restaurant Desk Secure Network"'
  Pop $0
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Restaurant Desk Tablets"'
  Pop $0
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Restaurant Desk Discovery"'
  Pop $0
!macroend
