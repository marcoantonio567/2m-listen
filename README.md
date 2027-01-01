# 2M Listen

Assistente de voz que controla o computador. Nasceu dentro do 2M Prompt e hoje é um programa independente.

## Instalar
Baixe o [2M-Listen-Instalador.exe](https://github.com/marcoantonio567/2m-listen-downloads/releases/latest/download/2M-Listen-Instalador.exe) e abra. Não pede administrador, e as atualizações chegam sozinhas.
O instalador não tem assinatura digital, então o Windows pode avisar que não o reconhece: **Mais informações → Executar assim mesmo**.
Também é preciso ter uma das IAs, como descrito a seguir.

**Desinstalar**: Painel de Controle → Programas e Recursos (ou Configurações → Aplicativos) → **2M Listen** → Desinstalar. Se o app estiver aberto, o desinstalador o fecha.
As suas configurações e o modelo de voz ficam em `%APPDATA%\2M Listen`, para uma próxima instalação; para apagar tudo, exclua essa pasta depois.

## Abrir pela pasta do projeto
Precisa do Windows 10 ou 11, do Node.js e de pelo menos uma das IAs, instalada e conectada à sua conta: Claude Code (`claude` no PATH) ou Codex (`codex` no PATH, conectado com `codex login`).
Para os avisos de atualização, também do Git, com acesso ao repositório.

```
npm install
npm start
```

`npm run instalar` cria os atalhos na Área de Trabalho e no Menu Iniciar e põe **2M Listen (pasta do projeto)** na lista de programas do Windows. Para remover, use essa lista ou `npm run desinstalar`; a pasta do projeto e os dados nunca são apagados.
O app instalado usa os mesmos atalhos, dados e configurações da pasta do projeto, e só um dos dois fica aberto por vez.

## Como usar
Nada fica fixo na tela. O 2M Listen mora no **ícone perto do relógio** do Windows (se ele não aparecer, abra a setinha **^** e arraste-o para fora).
Aperte **Ctrl+Alt+L**, espere o “Pode falar” e diga o que quer fazer no computador.
- **Ctrl+Alt+L**: começa a ouvir; durante a sessão, desliga e liga o microfone.
- **Ctrl+Alt+O**: abre e fecha a **janela do 2M Listen** (conversa e configurações). Se houver uma pergunta na tela, leva o teclado até ela.
- **Ctrl+Alt+D**: liga e desliga a **caneta**, para desenhar à mão livre sobre a tela, com ou sem sessão.
- **Ctrl+Alt+P**: encerra a sessão.
- **Ícone**: um clique abre a janela; o botão direito abre o menu. O ponto colorido indica o estado: verde, ouvindo; amarelo, controlando; vermelho, esperando a sua resposta; cinza, sem microfone; sem ponto, parado. Pelo teclado: Win+B, setas e Enter.
- **Por voz**, durante a sessão: “abra as configurações do 2M Listen”, “feche as configurações”, “mostre a conversa do assistente”. Só “abra as configurações” pergunta se são as do app, do Windows ou do programa em uso.
- **A janela do 2M Listen** é ampla, retangular e redimensionável pelas bordas (arraste pela barra de cima; clique duplo nela maximiza). Lembra o tamanho e o lugar; se o monitor saiu, abre no meio do monitor em uso. Fica por cima dos outros programas só durante a sessão, para **Interromper** e **Encerrar** estarem sempre à mão; fora dela, é uma janela comum, na barra de tarefas e no Alt+Tab. Fecha no **✕**, com **Esc**, pelo atalho ou por voz (clicar fora não fecha mais); aberta por voz, não tira o foco do programa em uso.
  - **Módulos**, na lista à esquerda (numa janela estreita, numa faixa no alto): **Conversa**; **Inteligência Artificial** (qual IA, os programas `claude` e `codex` encontrados no computador, modelo do Claude, modelo, esforço e perfil do Codex, modo rápido, diagnóstico e registro de execuções); **Voz e escuta** (reconhecimento local, toques, atalhos do Windows para a privacidade do microfone e da fala, frases para o próprio app); **Ações e controle** (atalhos de teclado, atalhos de voz, caneta, comandos lembrados, receitas guardadas); **Acesso remoto** (conectar a outro computador, permitir o controle deste, senha, servidor e registro de conexões); **Aparência e acessibilidade** (tamanho do texto, legenda e perguntas na tela, teclado); **Privacidade** (o que é enviado, contexto do computador, onde ficam os dados); **Geral** (versão, atualização, fechar o programa).
  - **Salvar e Cancelar**: as preferências (IA, modelos e esforço, modo rápido, toques, contexto e abas, tamanho do texto, legenda) só valem depois de **Salvar** (ou **Ctrl+S**); **Cancelar alterações** volta ao que estava. Cada módulo com algo por salvar mostra quantas alterações tem. Fechar com alterações pendentes pergunta antes: salvar, descartar ou continuar editando. O que é ação (revogar, esquecer, apagar o registro, as receitas, os comandos ou os atalhos de voz) vale na hora; o que apaga tudo pede um segundo clique. O **🔔** do alto liga e desliga os toques na hora.
  - **Teclado**: Tab passa pelos controles; na lista de módulos, setas, Home e End trocam de módulo; as escolhas são rádios e caixas de seleção comuns. A janela segue o alto contraste e a opção de animações do Windows.
  - **Tamanho do texto**: de 90% a 150%, com prévia antes de salvar. Vale na janela; a legenda e as perguntas têm o tamanho delas (abaixo).
  - **Legenda e perguntas na tela**, em **Aparência e acessibilidade**, com Salvar e Cancelar:
    - **Tamanho**: de 100% a 200%, na legenda e na janelinha de dúvida. Maior, ela tapa mais da tela, e uma resposta comprida corta antes (aparece **Ler no Bloco de Notas**).
    - **Tempo na tela**: normal, 1,5, 2 ou 3 vezes mais, ou **até eu dispensar** (some só no **×** ou com um pedido novo). Vale para as mensagens que chegam depois de salvar. Perguntas e sugestões ficam sempre até a resposta.
    - **Posição**: automática (onde tapa menos, ao lado do elemento de que fala) ou **sempre embaixo** ou **sempre em cima**, no centro. Num lugar fixo a legenda não vai para o lado do elemento (os desenhos na tela continuam) e, se a faixa estiver tomada por outra janela do assistente, vai para onde couber.
    - **Alto contraste**: fundo preto opaco, texto branco, bordas grossas, avisos em amarelo e erros em vermelho. O alto contraste do Windows também é seguido, com ou sem esta opção.
    - **Prévia**: na própria janela, e **Mostrar um exemplo na tela** põe uma legenda de verdade com as escolhas ainda não salvas.
  - O app só mostra o que existe: o microfone é sempre o padrão do Windows, o idioma é fixo em português e não há tema claro nem opção de abrir com o Windows.

O assistente vê a tela, usa mouse e teclado e também os conectores da sua conta do Claude ou do ChatGPT (Gmail, Drive etc.).
- **Claude ou Codex**: escolha em **Inteligência Artificial → Agentes disponíveis** ou no botão direito do ícone. A escolha fica guardada e vale na próxima sessão; cada um tem o seu modelo. Receitas e comandos lembrados são os mesmos nos dois; os conectores são os de cada conta.
  Onde este texto diz “Claude”, vale para a IA escolhida.
- **Modelo e esforço do Codex**: nas configurações, no botão direito do ícone ou por voz. A lista de modelos e os esforços que cada um aceita vêm do próprio Codex, conforme a sua conta.
  - **Quando vale**: no próximo pedido, sem reiniciar a sessão. O que está em andamento termina como começou. (No Claude, o modelo vale na próxima sessão.)
  - **Perfis**: *rápido* (esforço baixo: responde antes e gasta menos tokens), *equilibrado* (médio) e *raciocínio aprofundado* (alto: pensa mais, demora mais e gasta mais tokens). Só mudam o esforço, não o modelo.
  - **Padrão**: o modelo que o Codex indicar (no modo rápido, o GPT-6.1 Terra) e esforço baixo. **Restaurar padrão** volta a ele. Se o modelo escolhido sair da sua conta, ou não aceitar o esforço, o app usa o padrão e avisa.
  - **Por voz**: “qual modelo e esforço estou usando?”, “quais modelos estão disponíveis?”, “quais esforços o GPT-6.2 Sol aceita?”, “explique os perfis de raciocínio”, “quando a troca de modelo entra em vigor?”, “use o modelo GPT-6.2 Sol com esforço alto”, “use o perfil equilibrado”, “restaure o modelo e o esforço padrão”. Quem responde é o app, sem consultar a IA e sem parar a tarefa.
  - **Solicitado não é confirmado**: o Codex só diz qual modelo respondeu quando troca o que foi pedido, e nunca informa o esforço efetivo. Sem esse aviso, o app mostra “não informado”. “Na sessão” é o que o Codex anotou do pedido, e não prova quem respondeu.
  - O esforço “ultra” fica de fora: ele delega a outros agentes, que agiriam por fora do 2M Listen, sem o **Interromper**.
- **Só funciona em sessão**: antes de iniciar, nada ouve nem captura. O ponto no ícone indica o estado.
  A sessão também acaba depois de 10 minutos sem uso.
- **Legenda**: o que o assistente tem a dizer, o que ele está ouvindo e o que está fazendo aparece por cima dos programas, sem tirar o foco deles e sempre inteiro dentro da tela.
  - **Sobre um elemento** (“onde fica o botão de exportar?”, um campo que falta preencher, um erro): aparece ao lado dele, sem cobri-lo. O app confere se ele ainda está na tela; se não achar, ou se houver dois iguais, a mensagem aparece como as outras.
  - **Desenhos na tela** (“circule o nome do cliente”, “grife o prazo”, “sublinhe o total”, “faça um retângulo em volta do CPF”, “aponte o botão com uma seta”): por cima dos programas, sem tirar o foco nem impedir os cliques, e fora das capturas que vão para a IA. O assistente também desenha quando ajuda a explicar, até 6 de uma vez, num controle, num trecho de texto ou numa área da tela.
    Somem com o tempo de leitura (de 8 a 30 segundos), no próximo pedido, quando o assistente age e quando o que eles mostram sai do lugar (você rolou a página ou trocou de janela). O que não for achado, ou aparecer duas vezes, não é desenhado. Num desenho feito por área da captura, rolar a página não é percebido: ele sai pelos outros motivos.
  - **Nas outras mensagens**: fica onde tapa menos conteúdo, no monitor em que está o mouse; com tudo livre, embaixo, no centro. Evita o mouse e o ponto em que o assistente acabou de agir, e sai da frente quando ele vai agir debaixo dela.
  - Fora da sessão o app não olha a tela: os avisos aparecem embaixo, no centro, ou em outro canto se o mouse estiver ali.

  A mensagem some sozinha depois do tempo de leitura (com o mouse em cima, espera) ou no **×**; o tempo, o tamanho, a posição e o contraste se ajustam em **Aparência e acessibilidade**. Perguntas ficam até você responder ou dispensar. A conversa completa fica no painel, em **Conversa**.
- **Contexto do computador**: ao iniciar a sessão, o app lê quais programas e janelas estão abertos, e a IA recebe essa lista no primeiro pedido; nos seguintes, só o que mudou. Com ela, “volte para a planilha” ou “aquela página do clima” vão direto ao que já está aberto.
  - **Janelas e programas**: vem ligado. Vai o nome do programa e o título da janela. Desligue em **Privacidade → Contexto do computador**.
  - **Abas dos navegadores** (Chrome, Edge, Firefox, Brave, Opera e Vivaldi): com a opção ligada em **Privacidade → Contexto do computador**, vão junto com cada pedido. Desligada, a lista diz só que o navegador está aberto, e a IA lê as abas, sem pedir permissão, só quando um pedido precisar delas. Quem tinha liberado as abas numa versão anterior continua com a opção ligada. Vão os títulos e o endereço da aba que está à frente em cada janela; o endereço das outras o navegador não informa. No Edge minimizado, num navegador ainda carregando e num site aberto como programa, as abas não aparecem, e a lista diz só que o navegador está aberto.
  - **O que fica de fora**: janelas anônimas, títulos e caminhos de páginas de banco, pagamento, login, senha e saúde (vai só o domínio), o conteúdo de cofres de senhas, e-mails e números compridos nos títulos, e, nos endereços, tudo o que vem depois de “?” ou “#”. O filtro reconhece palavras e formatos conhecidos, não tudo: um título com outro dado pessoal passa. Isso vale para a lista: a janela que está em uso continua sendo lida e capturada como sempre, mesmo que seja uma dessas.
  - **Conferir**: “O que foi enviado nesta sessão”, no mesmo lugar, mostra a última lista. Ela não é gravada em arquivo.
- **Desenhar na tela à mão livre**: **Ctrl+Alt+D**, “quero desenhar na tela” ou o botão direito no ícone. Desenhe com o mouse sobre qualquer programa; **Esc** ou **Concluir** devolve o mouse. Os traços ficam numa camada transparente: não tocam no programa nem em arquivos, não tomam o foco e não são gravados.
  - **Para mostrar do que você fala**: circule ou risque algo e pergunte “o que é isto?”. O pedido leva a captura daquele monitor e onde passam os traços.
  - **Somem** 30 segundos depois de concluir, quando o assistente age, no pedido seguinte ao que os usou ou com “apague o desenho”. Com a caneta parada por 1 minuto, ela se desliga. Enquanto o assistente trabalha, ela não liga.
  - **O assistente também desenha à mão livre**, quando um círculo ou uma seta não bastam: um caminho entre dois lugares, o contorno de algo irregular.
- **Acesso remoto**: ver e controlar outro computador com o 2M Listen, ou deixar que controlem este, pela internet. Vem desligado. Fica no menu do 2M Listen: botão direito no ícone → **Acesso remoto**, com **Conectar a outro computador**, o ID deste, ligar e permitir. A senha, o nome e o registro ficam no módulo **Acesso remoto** da janela.
  - **Ligar**: cole o código de ativação, que quem cuida do servidor passa, e marque **Ligar o acesso remoto**. Cada computador recebe um ID de 9 números. Para poder ser controlado, marque também **Permitir que controlem este computador**.
  - **Conectar**: digite o ID do outro. Sem senha, um cartão aparece lá e a pessoa tem 30 segundos para aceitar; com a senha de acesso não assistido que o dono configurou, entra direto. Cinco senhas erradas seguidas bloqueiam a entrada com senha por 1 minuto, e cada erro depois disso dobra o tempo, até 1 hora.
  - **Número de conferência**: os dois lados veem o mesmo número de 6 dígitos. Se forem diferentes, há alguém no meio: recuse.
  - **Aviso**: enquanto alguém controla, uma faixa vermelha diz quem é e há quanto tempo, com o botão **Encerrar**. **Ctrl+Alt+P** e o menu do ícone também encerram, na hora e mesmo sem internet. Se a faixa fechar, a conexão acaba.
  - **O que quem controla não alcança**: as janelas e os atalhos do próprio 2M Listen (aceitar pedidos, mudar estas configurações), programas abertos como administrador, avisos do UAC e a tela de bloqueio. No resto, tem o mesmo poder de quem está sentado ali, inclusive sobre os arquivos.
  - **Com a senha**, o computador precisa estar ligado, sem suspender e com o usuário conectado. **Abrir o 2M Listen com o Windows** ajuda depois de reiniciar.
  - **Teclado**: as teclas vão pela posição, então os dois teclados devem ser do mesmo tipo (ABNT2 com ABNT2). Tecla Windows, Alt+Tab e Ctrl+Shift+Esc têm botões na janela, porque o Windows daqui fica com eles.
  - **Não funciona junto com a sessão de voz**: a IA não pode aceitar um pedido nem agir no computador do outro. Um pedido feito durante a sessão recebe “ocupado”; quem entra com a senha encerra a sessão.
  - Não leva arquivos, som nem área de transferência.
- **Bloco de Notas, para textos compridos**: uma lista, um resumo ou um rascunho que você pediu abre lá, onde dá para rolar, copiar e usar o leitor de tela. Se uma resposta não couber na legenda, use **Ler no Bloco de Notas** ou diga “mostre a resposta no bloco de notas”.
  Ele não é usado para tudo porque toma o foco do programa em uso. Os 20 últimos textos ficam em `assistente-textos`; para guardar um, use **Salvar como**.
- **Atualização**: quando há uma versão mais nova que a que está em uso, um aviso com o botão **Atualizar** passa pela legenda e fica no painel e no menu do ícone. O app confere ao abrir e a cada 30 minutos.
  - **No app instalado**, o aviso aparece com a versão nova já baixada. **Atualizar** mostra o andamento e reabre o app; sem clicar, ela é instalada quando você fechar o app.
  - **Na pasta do projeto**, **Atualizar** baixa a versão nova e reabre o app. Se as dependências mudaram, uma janela de terminal mostra a instalação antes de reabrir.
  - O da legenda some em 30 segundos e volta em 4 horas ou quando o app for aberto de novo. Durante uma sessão, o da tela espera ela acabar.
  - Na pasta do projeto, mudanças feitas e ainda não enviadas ao GitHub nunca são descartadas: se atrapalharem, o app avisa e não atualiza.
- **Cursor do assistente**: uma seta preta e verde-limão, com três barras de voz na cauda, por cima dos programas, vai até cada ponto onde ele vai clicar, arrastar ou rolar e destaca o clique com uma mira (azul no botão direito). Tem o tamanho do mouse do Windows: acompanha o **Tamanho do ponteiro** das configurações (a mudança vale a partir da próxima tarefa) e a escala de cada monitor. É só um desenho: não recebe cliques e não aparece nas capturas.
- **Parar**: diga “para”, “pare” ou “cancela” (vale na hora, em cerca de meio segundo) ou clique em **■ Interromper**, que aparece na legenda (e no painel) enquanto ele trabalha; a sessão continua. **Ctrl+Alt+P** encerra tudo, em qualquer programa.
  Mexer no mouse não para a tarefa. Se você estiver usando o mouse, ele volta para onde estava depois de cada clique do assistente; se estiver indo até a legenda, o assistente espera você clicar.
  Se ele parar no meio de vários passos, a conversa diz em que passo parou, o que já foi feito e o que não foi; a IA recebe o mesmo no próximo pedido, para não refazer o que já aconteceu.
- **Sem confirmações do app**: o 2M Listen não interrompe a tarefa para pedir permissão. O que você pede é feito direto: clicar em qualquer botão (inclusive enviar, excluir, pagar), digitar e editar texto, quebras de linha, Enter e atalhos, comandos no PowerShell, criar e alterar arquivos e usar conectores. Para parar, diga “pare” ou use **Interromper**.
  - **Continua igual**: a IA não digita em campo de senha (pede que você digite), não usa os atalhos do próprio assistente e não consegue clicar nem digitar na janela do 2M Listen. Depois de um passo que envia, paga ou exclui, ela confere a tela antes de dizer que deu certo.
  - **Confirmações de fora continuam**: as do Windows (UAC, janelas de administrador, SmartScreen, privacidade do microfone), as dos sites e programas (caixas “tem certeza?”, códigos de verificação do banco), as das contas conectadas (login e autorização dos conectores no Claude ou no ChatGPT) e as recusas e proteções do próprio Claude Code e do Codex.
- **Rapidez**: o assistente lê os botões e campos da janela em uso pela acessibilidade do Windows, faz vários passos por resposta e só usa imagem quando o programa não descreve os próprios controles. Se o controle pedido ainda não apareceu e a janela continua mudando (página carregando), espera por ele até 6 segundos em vez de devolver erro à IA, o que custaria outra ida a ela.
  - **O que ele lê de cada controle**: o que um leitor de tela diria: nome, tipo, valor, marcado ou não, **expandido ou recolhido**, **obrigatório**, a **situação** de um item (“3 não lidas”) e a **dica** do programa.
  - **Controles sem nome** (um campo só com um texto ao lado, um botão só com ícone): o app deduz um rótulo provável, pelo texto à esquerda ou logo acima do campo (à direita numa caixa de seleção), pela dica ou pelo identificador interno, e avisa a IA que ele foi deduzido. Um botão sem nome cujo rótulo provável é de risco (“Enviar”, “Excluir”) também pede confirmação.
- **Modo rápido** (⚡): vem ligado. Liga e desliga nas configurações, no botão direito do ícone ou por voz: “desligue o modo rápido”.
  - **O simples ele faz sozinho**, sem consultar a IA: “abra a calculadora” (o nome tem de ser exatamente o do programa), “abra o Gmail”, “aumente o volume”, “próxima música”. Se não der certo, a IA assume.
  - **Termina antes**: quando os passos dão certo e não há o que conferir, a frase final aparece na hora. Depois de um passo que envia, paga ou exclui, a IA sempre olha a tela antes de dizer que deu certo.
  - **Começa a pensar antes**: a IA recebe o pedido assim que ele vira texto, mas nada é feito nem mostrado até o app ter certeza de que você terminou. Se você continuar falando, ela recebe a frase inteira; o que foi adiantado gasta um pouco do limite da conta.
  - **No Codex**, se você não escolheu um modelo, usa o GPT-6.1 Terra, que a OpenAI descreve como próprio para usar o computador, na faixa rápida dele. Em modelos cuja faixa rápida gasta mais do limite, ela não é usada.
  - **No Claude**, usa esforço baixo (vale na próxima sessão).
- **Receitas**: uma tarefa que deu certo é repetida sem consultar o Claude quando você faz o mesmo pedido. Se algo na tela estiver diferente, o Claude assume e a receita antiga é descartada.
  Só vira receita o que você disse por inteiro: pedidos que falam de senha ou código, ou que dependem do dia, da conversa ou de conectores, continuam indo para o Claude. Para apagar todas: botão direito no ícone.
- **Lembre deste comando**: diga isso depois de uma tarefa que deu certo (ou “…e lembre deste comando” no próprio pedido) e o app guarda a frase, o que foi feito, os parâmetros e as respostas que você deu. Na próxima vez, mesmo em outra sessão, ele não repete as perguntas.
  - **Atalho**: “lembre deste comando: quando eu disser relatório, abra a planilha de vendas”.
  - **Pergunta só o que mudou**: se a tarefa foi feita na janela em uso e agora você está em outro programa, pergunta onde fazer. Uma frase parecida (“…para o Pedro”) serve só de referência.
  - **É memória, não ordem**: o que foi lembrado vai para a IA como referência; o pedido de agora é o que vale.
  - **O que não é guardado**: senhas, códigos, chaves, números de cartão e CPF; pedidos que falam disso; textos que você não ditou, como os que vieram da tela ou da IA; tarefas interrompidas ou com erro. O app diz o que ficou de fora. O filtro de segredos reconhece formatos e palavras conhecidos: não dite segredos num comando que vai guardar.
  - **Listar, editar e esquecer**: nas configurações, em **Comandos lembrados**, ou por voz: “quais comandos você lembra?”, “edite o comando relatório”, “mude a frase do comando relatório para vendas”, “no comando relatório, troque o destinatário por ana@exemplo.com”, “esqueça o comando relatório”, “esqueça todos os comandos”. Esquecer ou mudar um comando também descarta a receita dele.
- **Atalhos de voz**: uma frase sua para o que o próprio app faz, sem consultar a IA. Crie em **Ações e controle → Atalhos de voz** (ou botão direito no ícone → **Atalhos de voz…**): “Quando eu disser *chega disso*, o 2M Listen faz *Interromper a tarefa*”.
  - **O que dá para escolher**: interromper a tarefa, encerrar a sessão, mostrar de novo a última resposta, abri-la no Bloco de Notas, tirar as mensagens da legenda, aumentar ou diminuir a legenda (fica salvo), abrir as configurações, fechar a janela, mostrar a conversa, ligar a caneta e apagar o desenho. Só ações da interface do app: um atalho nunca clica, digita, envia nem autoriza nada. Para uma tarefa nos programas, use **Lembre deste comando**.
  - **Como vale**: a frase inteira, dita sozinha durante a sessão ou escrita no campo do pedido; “por favor”, acentos e pontuação não contam. Interromper e encerrar valem assim que a frase é reconhecida; os outros, depois da pausa de fim de frase, como as outras frases do app. A tarefa em andamento continua (menos com interromper e encerrar).
  - **O que não pode ser atalho**: “pare”, “cancela” e “encerrar a sessão”, que valem sempre; respostas (“sim”, “não”, “ok”, “a primeira”, “nenhuma”); as frases que o app já entende; as dos comandos lembrados e as sobre o modelo; frases com senha ou código; mais de 8 palavras. São até 30 atalhos. Se depois você lembrar um comando com a mesma frase de um atalho, vale o comando.
  - **Por voz**: “quais são os meus atalhos de voz?”. Criar, editar e apagar é só nas configurações.
- **Só português**: o reconhecimento de voz é fixo em português, sem detectar o idioma e sem traduzir. As respostas e os avisos também saem em português do Brasil. Nomes de programas e termos em inglês (Edge, Discord, Claude) ficam como você disse.
- **Voz**: a fala vira texto no próprio computador, sem internet e sem depender do ditado do Windows. No primeiro uso o app baixa o modelo (cerca de 955 MB) e apaga o antigo, se houver.
  Com o microfone ligado, ele usa por volta de 1,3 GB de memória.
  Se o reconhecimento local não abrir, o app avisa e usa o do Windows (*Privacidade → Fala → Reconhecimento de fala online*), que envia o áudio à Microsoft.
- **Espera você terminar**: uma pausa no meio não corta o pedido. O assistente age cerca de 1,5 segundo depois de uma frase completa e espera uns 3 segundos se ela parou em “abra o…”. O que vem depois da pausa é reconhecido junto com o começo.
  Muletas soltas (“tipo”, “então”, “hum”) são ignoradas e nunca interrompem a tarefa em andamento. “…e escreva para o Arthur”, dito logo depois, é emendado no pedido anterior. Os tempos ficam em `WAITS`, em `assistant/phrase.js`.
- **Janelinha de dúvida**: pedido claro é executado direto. Se ele ficou incompleto ou tem mais de um sentido, uma janelinha faz uma pergunta curta, com duas ou três opções numeradas. Responda por voz (“a segunda”, “pode ser a última”, o nome da opção ou outra coisa), clique, escreva ou cancele (“cancela”, “nenhuma”). Pelo teclado: **Ctrl+Alt+O** e o número da opção.
  É uma pergunta só por pedido: depois da resposta, a IA executa ou diz o que falta. Só há outra se você completar a frase e o pedido inteiro ainda tiver mais de um sentido.
  Ela não tira o foco do programa em uso nem para a tarefa em andamento, e a de pedido incompleto some sozinha depois de 45 segundos.
- **Resultado e próximo passo**: ao terminar, o assistente diz em uma frase o que ficou feito e, quando faz sentido, sugere um próximo passo: “Abri a planilha de vendas. Posso ordenar por data?”.
  - **Aceitar**: clique em **Sim**, diga ou escreva “sim” (ou “pode fazer”, “quero”). “Ok” e “obrigado” não aceitam. Para mudar algo, diga “sim, mas por nome”; para outra coisa, faça o pedido normalmente.
  - **Nada anda sem a sua resposta**: a sugestão é da IA, não um pedido seu; até você aceitar, o app barra qualquer ação dela. “Não”, o **×** da mensagem ou 1 minuto sem resposta dispensam a sugestão, e um “sim” dito depois não vale.
  - Uma receita repetida diz o que foi feito, mas não traz sugestão, porque a IA não participa.
- **Toques**: as respostas aparecem escritas na tela, e sons curtos dizem o que está acontecendo sem você precisar olhar. Subindo, é a sua vez; descendo, parou.
  - **Pode falar**: duas notas subindo, quando o microfone começa a ouvir.
  - **Recebi**: um toque curto, quando o pedido foi entendido.
  - **Terminei**: três notas subindo; já pode pedir outra coisa ou aceitar a sugestão, se houver.
  - **Tenho uma pergunta** ou uma dúvida: desce e sobe; a pergunta está na tela.
  - **Não entendi**: duas notas iguais; repita. **Interrompido**: duas notas descendo. **Erro**: duas notas quase iguais, descendo. **Sessão encerrada**: três notas descendo.
  O botão **🔔** da janela liga e desliga na hora; em **Voz e escuta**, com Salvar. Para mudar os sons, edite `SOUNDS` em `assistant/cues.js`.
- **Limites**: janelas abertas como administrador e a tela do UAC não podem ser controladas. O app não confirma nada antes de agir: em tarefas delicadas, acompanhe e use **Interromper** se preciso.
- Botão direito no ícone: começar a ouvir, interromper, ligar e desligar o microfone, escolher a IA, o modelo e o esforço, ver os comandos lembrados, os atalhos de voz, apagar as receitas ou fechar o 2M Listen.

## Dados e privacidade
Durante a sessão, vão para a IA escolhida (Claude, da Anthropic, ou Codex, da OpenAI) os seus pedidos, cada um com os nomes, valores, dicas, estados e textos visíveis da janela em uso (menos os campos de senha), a lista das janelas abertas e, com a opção ligada ou quando um pedido precisar, das abas dos navegadores (veja **Contexto do computador**, acima), e as capturas da tela; o áudio do microfone fica no computador (salvo na reserva do Windows, acima). O painel e as mensagens não aparecem nas capturas. Para escolher onde a legenda aparece, o app também mede quanto conteúdo há em cada parte da tela; isso não é guardado nem enviado.

No acesso remoto, a tela, o mouse e o teclado vão cifrados de um computador ao outro (WebRTC). O servidor de encontro guarda só o ID e a chave pública de cada computador; quando a rede não permite a ligação direta, ele repassa os dados sem conseguir abri-los. Ao tocar, antes do aceite, os dois computadores já trocam os endereços de rede um do outro. Nada disso vai para a IA.

Tudo fica em `%APPDATA%\2M Listen`:
- `assistente-remoto.json`: as escolhas do acesso remoto. A chave deste computador, o código de ativação e a senha (só o resultado de uma conta, não ela) ficam cifrados pelo Windows, para o seu usuário.
- `assistente-acessos.jsonl`: as conexões, feitas e recebidas, inclusive as recusadas: data, ID, nome, forma de entrada, duração e por que acabou. Ao passar de 1 MB, a metade mais antiga sai.
- `assistente.json`: IA, modelo de cada uma, esforço e última lista de modelos do Codex, toques e contexto do computador ligados ou não, tamanho do texto, como a legenda aparece, os atalhos de voz (frase e ação) e o lugar da janela.
- `assistente-receitas.json`: tarefas aprendidas, incluindo os textos que você ditou nelas.
- `assistente-comandos.json`: os comandos que você pediu para lembrar. Quando você usa um deles, ou diz uma frase parecida, o que foi guardado vai junto com o pedido para a IA.
- `assistente-permissoes.json`: de versões anteriores (o que foi liberado com “Permitir sempre”). Não é mais gravado; dele só se lê se as abas estavam liberadas, até a preferência das abas ser salva. Pode ser apagado.
- `assistente-tempos.jsonl`: duração de cada etapa dos pedidos, sem o conteúdo deles: também o tempo até a primeira ação, o intervalo entre uma ação e a seguinte, os erros devolvidos à IA e, à parte, as esperas pedidas pela IA e as de abrir um programa. `npm run tempos` mostra o resumo por dia, com a proporção de pedidos que deram certo.
- `assistente-execucoes.jsonl`: por pedido a uma IA, o horário, um ID aleatório, o provedor, o modelo e o esforço solicitados, anotados na sessão e confirmados, a fonte da confirmação, a duração e o resultado. Sem áudio, pedidos, respostas ou mensagens de erro. Ao passar de 256 KB, a metade mais antiga sai; para apagar tudo, **⚙ → Registro de execuções → Limpar registro**.
- `assistente-voz`: modelo do reconhecimento de fala.
- `assistente-bin`: auxiliar do Windows, compilado de `assistant/helper.cs` na primeira sessão.
- `assistente`: pasta de trabalho da IA, vazia de propósito.
- `assistente-textos`: os últimos textos abertos no Bloco de Notas.

## Código
- `main.js`: abre o app. `assistant/index.js`: janelas, menu e preferências. `assistant/session.js`: a conversa com a IA e as ações.
- `assistant/codex.js`: traduz o protocolo do Claude Code para o do Codex (`codex app-server`). `assistant/files.js`: arquivos e PowerShell no Codex, no lugar do terminal dele, que fica desligado para que tudo passe pelo `session.js` (registro do que foi feito e **Interromper**).
- `assistant/models.js`: escolha de modelo e esforço, comandos de voz sobre isso e diagnóstico. `assistant/runs.js`: registro das execuções.
- `assistant/quick.js`: o que o modo rápido faz sem a IA. `scripts/medir.js`: `npm run medir` cronometra um roteiro fixo com a IA de verdade e uma área de trabalho simulada (nada é clicado; gasta um pouco do limite da conta). `-- --normal` mede sem o modo rápido e `-- --ia claude`, com o Claude. O roteiro também confere se a IA pergunta só quando o pedido tem mais de um sentido (`-- --so ijk`).
- `scripts/cenarios/`: `npm run cenarios` mede velocidade (tempo total, até a primeira ação e entre uma ação e a seguinte), acerto e ações indevidas em 19 cenários anônimos (referência, conversas de fundo, sites lentos, janelas inesperadas e “pare”). Usa a sessão de verdade com uma IA roteirizada e uma área de trabalho de mentira (`mundo.js`): não gasta a conta, não mexe no mouse nem no teclado e o resultado só tem números e rótulos fictícios. `-- --vezes 5` repete, `-- --so fundo,janela` escolhe, `-- --normal` desliga o modo rápido e `-- --json arquivo` grava. Os mesmos cenários rodam no `npm test` (`test/cenarios.test.js`), com demoras encurtadas; cada cenário diz o que o app ainda não faz como deveria (`lacuna`).
- Digitação (`type()` em `assistant/session.js` e `Type()` em `assistant/helper.cs`): blocos de 300 caracteres, cada um num lote de `SendInput`, sem pausa por letra. Entre blocos, o app espera o campo mostrar o que já chegou, porque um programa lento perde letras se receber tudo de uma vez. Se o foco muda no meio, para e diz quanto já foi digitado. No fim, confere o campo: se o texto não estiver inteiro, não encerra sozinho com a frase final.
- Recuperação (`steps()` em `assistant/session.js`): quando um passo falha, a IA recebe o motivo, a tela atual e até onde o passo chegou: nada chegou ao programa (dá para tentar de novo), não dá para saber (o auxiliar falhou no meio) ou chegou (conferir antes de repetir). Os passos feitos vêm com o nome do controle, e os de risco, marcados para não serem repetidos. O app não repete nenhuma ação sozinho: só procura de novo, uma vez, um controle que mudou de lugar antes do clique.
- `assistant/recipes.js`: o que pode virar receita. `assistant/timings.js` e `scripts/tempos.js`: registro de tempos.
- `assistant/commands.js`: os comandos lembrados: o que pode ser gravado, quando vale de novo e as frases que os controlam.
- `assistant/shortcuts.js`: os atalhos de voz: as ações possíveis, que frase pode ser atalho e qual ação uma frase dita aciona. Quem ouve é o `session.js` (`shortcut()` e `runShortcut()`); quem guarda é o `index.js`, em `assistente.json`.
- `assistant/helper.cs` e `helper.js`: mouse, teclado, leitura dos controles, capturas e microfone. `assistant/speech-local.js`: fala para texto, com [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) e o modelo [Cohere Transcribe 2 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) (Apache 2.0), com o idioma fixo em `LANGUAGE`.
- `vendor/` e `scripts/voz.js`: uma DLL oficial da sherpa-onnx mais nova que a do npm, necessária para esse modelo e posta no lugar pelo `npm install`. Saem quando houver uma versão nova no npm. `assistant/pt.js`: erros em inglês viram avisos em português.
- `assistant/phrase.js`: quando a frase terminou, se está completa e as opções da janelinha. `assistant/ask.html`, `ask-ui.js` e `ask.css`: a janelinha.
- `assistant/a11y.js`: os controles da janela em uso em texto para a IA, com o rótulo provável dos que não têm nome. Quem lê a tela é o `helper.cs` (`list`).
- `assistant/heard.js`: corrigir o pedido no cartão de uma ação de risco: a frase “eu disse…” e o que mudou. Quem recomeça o pedido é o `correct()` do `session.js`.
- `assistant/offer.js`: separa o resultado da sugestão de próximo passo e do que é apontado ou desenhado (`[apontar]`, `[apontar círculo]`) e reconhece o “sim” e o “não”. O tempo para responder é `OFFER_MS`, em `assistant/session.js`.
- `assistant/cues.js`: os toques, gerados pelo próprio app, e quando cada um soa.
- `assistant/gate.js`: o “pare” dito por voz, as teclas escritas de um jeito só e as palavras de ação de risco (só para não confundir “abra enviar” com um programa e uma resposta de consentimento com preferência). `assistant/cursor.js`: a seta na tela.
- `assistant/marks.js`: as formas desenhadas na tela, só as contas. `assistant/draw.js`: as janelas em que elas aparecem, uma por monitor. `assistant/draw.html`, `draw-ui.js` e `draw.css`: a página.
- `assistant/context.js`: o que a IA fica sabendo das janelas e abas abertas, e o que é escondido. Quem lê é o `helper.cs` (`windows` e `tabs`).
- `assistant/sketch.js`: a caneta do usuário. `assistant/sketch.html`, `sketch-ui.js` e `sketch.css`: a página dela. `assistant/stroke.js`: as contas do traço à mão livre, também usadas pelos desenhos da IA.
- `assistant/update.js`: a atualização. No app instalado, pelo repositório de downloads (`electron-updater`); na pasta, pelo Git (`git merge --ff-only`). `scripts/atualizar.js`: o `npm install` com o app fechado.
- `assistant/remote.js`: as regras do acesso remoto: quem entra, quando a tela começa a sair e o que encerra. `remote-auth.js`: chaves, senha e número de conferência. `remote-link.js`: a ligação com o servidor. `remote-input.js`: mouse e teclado recebidos. `remote-store.js`: escolhas e registro.
  `remote-windows.js`: as janelas. As páginas: `remote-host` (captura e envia), `remote-view` (a tela do outro), `remote-bar` (pedido e aviso), `remote-peer.js` (o WebRTC, igual nos dois lados) e `remote-ui.js` (configurações).
- `server/`: o servidor do acesso remoto, que roda numa máquina sua; não vai no instalador. Como instalar: [server/LEIAME.md](server/LEIAME.md).
- `electron-builder.yml` e `build/`: o instalador e as imagens dele. `npm run empacotar` gera `dist/2M-Listen-Instalador.exe`.
- **Publicar uma versão**: faça o push na `main`. O GitHub (`.github/workflows/publicar.yml`) roda os testes, monta o instalador e publica em [2m-listen-downloads](https://github.com/marcoantonio567/2m-listen-downloads), que é público; o código continua privado. Mudanças só no README, em `test/` ou em `server/` não publicam.
  - **Número**: aumente com `npm version minor --no-git-tag-version` (ou `patch`). Sem isso, o robô soma 1 ao último número publicado, mas quem usa a pasta do projeto não é avisado.
  - **Segredo `DOWNLOADS_TOKEN`** (Settings → Secrets and variables → Actions): um token *fine-grained* só do `2m-listen-downloads`, com *Contents: Read and write*. Quando ele vencer, a publicação falha até ser trocado.
- `assistant/messages.js`: o que aparece na legenda e por quanto tempo (o tempo escolhido entra em `timed()`). `assistant/place.js`: onde ela e a pergunta aparecem (a posição fixa é o `row` de `choose()`). Tamanho e contraste ficam em `messages.css` e `ask.css`, com `--cap` e `.contrast`; as opções, em `assistant/settings.js` (`CAPTION_*`). `assistant/tray.js`: o ícone. `assistant/app-commands.js`: as frases sobre as configurações.
- A janela em módulos: `assistant/index.html`, `ui.js` e `ui.css`. `assistant/settings.js`: os módulos, o que cada preferência aceita e o rascunho de Salvar e Cancelar (usado pela página e pelo app). `assistant/panel.js`: onde a janela abre e como as preferências salvas chegam às funções de sempre. É a única janela em que o `helper.cs` recusa cliques e teclas da IA: por isso as configurações não ficam numa janela à parte. `assistant/notes.js`: o Bloco de Notas.
- `npm test` roda os testes. `npm run telas` abre as janelas de verdade, com a IA e o microfone simulados, e confere cada uma; `-- --so="iniciar|caneta"` roda só as etapas com uma dessas palavras (as que usam a sessão precisam de `iniciar`), e `--escala=1.5` imita um monitor em 150%.
