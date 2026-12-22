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
