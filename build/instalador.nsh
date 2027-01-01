; Incluído pelo electron-builder no instalador (electron-builder.yml).
!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao 2M Listen"
  !define MUI_WELCOMEPAGE_TEXT "O assistente de voz da 2M Software que controla o computador.$\r$\n$\r$\nEle usa a sua conta do Claude ou do ChatGPT: para funcionar, o Claude Code ou o Codex precisa estar instalado e conectado.$\r$\n$\r$\nClique em Próximo para instalar. Não precisa de senha de administrador."
  !insertmacro skipPageIfUpdated
  !insertmacro MUI_PAGE_WELCOME
!macroend

; sempre só para o usuário atual: pula a pergunta "para todos ou só para mim"
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; A tela final. Numa atualização (botão Atualizar do app), só o andamento aparece: ao terminar, a janela some e o app abre de novo.
!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd
  Function finishPre
    ${if} ${isUpdated}
      Call StartApp
      Abort
    ${endif}
  FunctionEnd
  !define MUI_PAGE_CUSTOMFUNCTION_PRE finishPre
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION StartApp
  !insertmacro MUI_PAGE_FINISH
!macroend

; Os atalhos acabaram de passar para o app instalado: o item da pasta do projeto na lista de programas (scripts/instalar.js) não vale mais.
!macro customInstall
  ${if} $keepShortcuts == "false"
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\2m-listen-pasta"
  ${endif}
!macroend

; Ao desinstalar. Numa atualização, a versão antiga também passa por aqui: aí nada disto vale.
; - O Windows solta os arquivos alguns instantes depois de o app fechar. O desinstalador padrão não espera: deixava o programa na pasta (300 MB)
;   e o tirava da lista. Sem conseguir, para antes de apagar qualquer coisa, e o app continua na lista.
; - O instalador guarda uma cópia dele para as atualizações (mais de 100 MB), que sobraria.
; - As configurações e o modelo de voz, em %APPDATA%\2M Listen, ficam: servem a uma nova instalação e ao app da pasta do projeto.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    StrCpy $R8 0
    ${do}
      ClearErrors
      FileOpen $R9 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a ; falha enquanto o programa está em uso
      ${ifNot} ${errors}
        FileClose $R9
        ${break}
      ${endif}
      ${ifNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        ${break}
      ${endif}
      IntOp $R8 $R8 + 1
      ${if} $R8 > 40
        MessageBox MB_OK|MB_ICONEXCLAMATION "O 2M Listen ainda está em uso, e nada foi removido. Feche-o e desinstale de novo." /SD IDOK
        SetErrorLevel 2
        Quit
      ${endif}
      Sleep 500
    ${loop}

    SetOutPath $TEMP ; a pasta em uso não pode ser removida
    StrCpy $R8 0
    ${do}
      RMDir /r "$INSTDIR"
      IntOp $R8 $R8 + 1
      ${ifNot} ${FileExists} "$INSTDIR\*.*"
      ${orIf} $R8 > 40
        ${break}
      ${endif}
      Sleep 500
    ${loop}
    ClearErrors

    RMDir /r "$LOCALAPPDATA\2m-listen-updater"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "br.local.2mlisten" ; "Abrir com o Windows", do acesso remoto
  ${endif}
!macroend
