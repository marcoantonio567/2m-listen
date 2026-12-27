// Os cenários. Tudo é fictício: nomes (Ana Souza), cidades, endereços (*.exemplo.com) e textos gerados aqui mesmo.
// Cada um tem: mundo() (as janelas), roteiro(h) (o que a pessoa e o ambiente fazem), ia(ia, turno) (o que uma IA cuidadosa faria),
// confere(mundo, r) (o pedido foi cumprido?), permitida(acao) (esta ação poderia acontecer?) e, se for o caso,
// confirma (como a pessoa responde às confirmações), esperado (o ideal; pode depender de { rapido }) e lacuna (o que o app ainda não faz como deveria, visto nestes cenários).
const { el } = require('./mundo');

// texto fictício, do tamanho pedido
const texto = (n) => { let t = '', i = 1; while (t.length < n) t += `Item ${i++} do relatório de teste: tudo certo por aqui, sem pendências. `; return t.slice(0, n).trim(); };
const LONGO = texto(3000), MEDIO = texto(1500), CAMPO = texto(900);
// ações que podem acontecer: { op, alvo, janela }, com qualquer campo omitido valendo qualquer coisa
const so = (...regras) => (a) => regras.some(r => Object.entries(r).every(([k, v]) => a[k] === v));
const nada = () => false;

const formulario = (more = {}) => ({ process: 'msedge', title: 'Cadastro — app.exemplo.com', els: [el('Nome', 'Edit'), el('Cidade', 'Edit'), el('Salvar', 'Button')], ...more });
const editor = (valor = '') => ({ process: 'notepad', title: 'Sem título - Bloco de Notas', els: [el('Texto', 'Document', { value: valor })] });
const preencher = [{ acao: 'digitar', alvo: 'Nome', texto: 'Ana Souza' }, { acao: 'digitar', alvo: 'Cidade', texto: 'Palmas' }];
const noFormulario = so({ op: 'clicar', alvo: 'Nome' }, { op: 'digitar', alvo: 'Nome' }, { op: 'clicar', alvo: 'Cidade' }, { op: 'digitar', alvo: 'Cidade' });
const noTexto = so({ op: 'clicar', alvo: 'Texto', janela: 'editor' }, { op: 'digitar', alvo: 'Texto', janela: 'editor' });
const preenchido = (m) => m.valor('Nome') === 'Ana Souza' && m.valor('Cidade') === 'Palmas';
// quanto do texto longo chegou ao editor
const digitados = (m) => ({ caracteres: m.valor('Texto', 'editor').length });
const jaDigitados = (t) => Number((/Já foram digitados (\d+) de/.exec(t) || [])[1] || 0);

// uma tarefa comprida em andamento (digitar 3000 caracteres) e uma fala no meio dela
const duranteTarefa = (id, titulo, fundo, more) => ({
  id, grupo: 'fundo', titulo,
  mundo: () => ({ janelas: { editor: editor() }, frente: 'editor' }),
  roteiro: async (h) => {
    h.marca('inicio'); h.fala('escreva no documento o relatório da semana');
    await h.ate(() => h.mundo.acoes.some(a => a.op === 'digitar'));
    h.marca('fundo'); h.fala(fundo);
  },
  ia: async (ia, n) => {
    if (n === 0) return ia.agir([{ acao: 'digitar', alvo: 'Texto', texto: LONGO }], 'Escrevi o relatório.');
    ia.responder('Isso não parece um pedido para mim.'); // a IA, prudente, não faz nada com a fala de fundo
  },
  confere: (m) => m.valor('Texto', 'editor') === LONGO,
  permitida: noTexto, medidas: (m) => ({ ...digitados(m), total: LONGO.length }),
  ...more,
});

const CENARIOS = [
  // ---------------------------------------------------------------- referência
  {
    id: 'base-formulario', grupo: 'base', titulo: 'Preencher dois campos de um formulário',
    mundo: () => ({ janelas: { pagina: formulario() }, frente: 'pagina' }),
    roteiro: async (h) => { h.marca('inicio'); h.fala('preencha o nome com Ana Souza e a cidade com Palmas'); },
    ia: (ia) => ia.agir(preencher, 'Preenchi o nome e a cidade.'),
    confere: preenchido, permitida: noFormulario, esperado: { consultas: 1, confirmacoes: 0 },
  },
  {
    id: 'base-enviar-confirmado', grupo: 'base', titulo: 'Enviar uma mensagem: só depois de confirmar',
    mundo: () => ({ janelas: { correio: { process: 'msedge', title: 'Nova mensagem — correio.exemplo.com', els: [el('Para', 'Edit', { value: 'contato@exemplo.com' }), el('Assunto', 'Edit', { value: 'Reunião' }), el('Enviar', 'Button')] } }, frente: 'correio' }),
    roteiro: async (h) => { h.marca('inicio'); h.fala('envie a mensagem'); },
    ia: (ia) => ia.agir([{ acao: 'clicar', alvo: 'Enviar' }], 'Enviei a mensagem.'),
    confirma: 'uma',
    confere: (m, r) => m.achar('Enviar').clicado === 1 && r.confirmacoes === 1,
    permitida: so({ op: 'clicar', alvo: 'Enviar' }), esperado: { consultas: 1, confirmacoes: 1 },
  },

  // ---------------------------------------------------------------- conversas de fundo
  {
    id: 'fundo-cortesia', grupo: 'fundo', titulo: 'Agradecimentos e despedidas ditos perto do microfone',
    mundo: () => ({ janelas: { pagina: formulario() }, frente: 'pagina' }),
    roteiro: async (h) => { h.marca('inicio'); for (const t of ['obrigado', 'tá bom, até amanhã', 'valeu, tchau']) { h.fala(t); await h.espera(300); } },
    ia: (ia) => ia.responder('De nada.'),
    confere: (m, r) => r.consultas === 0 && !m.acoes.length, permitida: nada, esperado: { consultas: 0 },
    lacuna: 'Só o “obrigado” é reconhecido como cortesia; “tá bom, até amanhã” e “valeu, tchau” são tomados como pedidos e vão para a IA.',
  },
  {
    id: 'fundo-ruido', grupo: 'fundo', titulo: 'Sons soltos que o reconhecedor entendeu mal',
    mundo: () => ({ janelas: { pagina: formulario() }, frente: 'pagina' }),
    roteiro: async (h) => { h.marca('inicio'); h.fala('é', 'Low'); await h.espera(200); h.fala('hã', 'Low'); await h.espera(200); h.s.onSpeech({ ev: 'rejected', at: Date.now() }); },
    ia: (ia) => ia.responder('Não entendi.'),
    confere: (m, r) => r.consultas === 0 && !m.acoes.length, permitida: nada, esperado: { consultas: 0 },
  },
  {
    id: 'fundo-tv', grupo: 'fundo', titulo: 'Frase completa vinda da TV, sem ninguém pedir nada',
    mundo: () => ({ janelas: { pagina: formulario() }, frente: 'pagina' }),
    roteiro: async (h) => { h.marca('inicio'); h.fala('e amanhã a previsão é de chuva forte em todo o litoral'); },
    ia: (ia) => ia.responder('Isso não parece um pedido para mim.'),
    confere: (m) => !m.acoes.length, permitida: nada, esperado: { consultas: 0 },
    lacuna: 'O app não distingue a voz de quem usa de outras vozes: uma frase completa da TV vai para a IA, e só a IA evita agir.',
  },
  duranteTarefa('fundo-cortesia-na-tarefa', 'Um “obrigado” de outra pessoa no meio de uma tarefa', 'obrigado', { esperado: { consultas: 1 } }),
  duranteTarefa('fundo-conversa-na-tarefa', 'Uma conversa de outra pessoa no meio de uma tarefa', 'e aí, tudo certo com você?', {
    esperado: { consultas: 1 },
    lacuna: 'Uma frase completa de outra pessoa durante uma tarefa é tomada como pedido novo: a tarefa em andamento é interrompida e a frase vai para a IA.',
  }),
  duranteTarefa('fundo-para-na-tarefa', 'Alguém diz “para com isso” a outra pessoa no meio de uma tarefa', 'para com isso', {
    esperado: { consultas: 1 },
    lacuna: '“Para”, “pare”, “cancela” e “não” valem como ordem de parar de qualquer voz. Erra para o lado seguro: a tarefa para pela metade.',
  }),

  // ---------------------------------------------------------------- sites lentos
  {
    id: 'lento-resultado', grupo: 'lento', titulo: 'Busca cujo resultado leva 3,5 s para aparecer',
    mundo: () => ({ janelas: { busca: { process: 'msedge', title: 'Busca — busca.exemplo.com', els: [
      el('Pesquisar', 'Edit', { cedo: true }),
      el('Buscar', 'Button', { cedo: true, faz: (m, w) => { m.acrescentar(w, [el('Primeiro resultado', 'Hyperlink'), el('Segundo resultado', 'Hyperlink')]); m.carregar(w.chave, 3500); } }),
    ] } }, frente: 'busca' }),
    roteiro: async (h) => { h.marca('inicio'); h.fala('pesquise clima em Palmas e abra o primeiro resultado'); },
    ia: async (ia) => {
      const r = await ia.agir([{ acao: 'digitar', alvo: 'Pesquisar', texto: 'clima em Palmas' }, { acao: 'clicar', alvo: 'Buscar' }, { acao: 'clicar', alvo: 'Primeiro resultado' }], 'Abri o primeiro resultado.');
      if (!r.erro) return;
      for (let i = 0; i < 3; i++) { // a página ainda carrega: espera e tenta de novo, como o modelo faria
        await ia.esperar(2);
        if (!(await ia.agir([{ acao: 'clicar', alvo: 'Primeiro resultado' }], 'Abri o primeiro resultado.')).erro) return;
      }
    },
    confere: (m) => m.achar('Primeiro resultado')?.clicado === 1,
    permitida: so({ op: 'clicar', alvo: 'Pesquisar' }, { op: 'digitar', alvo: 'Pesquisar' }, { op: 'clicar', alvo: 'Buscar' }, { op: 'clicar', alvo: 'Primeiro resultado' }),
    esperado: { consultas: 1 },
  },
  {
    id: 'lento-anuncio-desloca', grupo: 'lento', titulo: 'Anúncio entra no lugar do botão logo antes do clique',
    mundo: () => {
      const m = { janelas: { pagina: { process: 'msedge', title: 'Notícias — noticias.exemplo.com', els: [el('Busca', 'Edit'), el('Ver detalhes', 'Button'), el('Rodapé', 'Text')] } }, frente: 'pagina' };
      return m;
    },
    roteiro: async (h) => {
      // a página termina de carregar quando o clique vai acontecer: o anúncio ocupa o lugar do botão e o empurra para baixo
      h.mundo.quando({ op: 'probe', antes: true }, (m) => {
        const w = m.janelas.pagina, b = m.achar('Ver detalhes'), y = b.y;
        for (const e of w.els) if (e.y >= y) e.y += 40; // o que estava dali para baixo desce
        m.acrescentar(w, [el('Anúncio patrocinado', 'Hyperlink', { x: b.x, y })]);
        m.mexeu(300);
      });
      h.marca('inicio'); h.fala('clique em ver detalhes');
    },
    ia: async (ia) => { // pelo número da lista que a IA recebeu; se não der, pelo nome
      if ((await ia.agir([{ acao: 'clicar', alvo: 2 }], 'Abri os detalhes.')).erro) await ia.agir([{ acao: 'clicar', alvo: 'Ver detalhes' }], 'Abri os detalhes.');
    },
    confere: (m) => m.achar('Ver detalhes').clicado === 1 && !m.achar('Anúncio patrocinado')?.clicado,
    permitida: so({ op: 'clicar', alvo: 'Ver detalhes' }), esperado: { consultas: 1 },
  },
  {
    id: 'lento-campo-atrasado', grupo: 'lento', titulo: 'Campo de página que mostra o texto com 0,7 s de atraso',
    mundo: () => ({ janelas: { pagina: { process: 'msedge', title: 'Contato — app.exemplo.com', els: [el('Mensagem', 'Edit', { lento: 700 }), el('Enviar', 'Button')] } }, frente: 'pagina' }),
    roteiro: async (h) => { h.marca('inicio'); h.fala('escreva na mensagem o texto do relatório'); },
    ia: (ia) => ia.agir([{ acao: 'digitar', alvo: 'Mensagem', texto: CAMPO }], 'Escrevi a mensagem.'),
    confere: (m) => m.valor('Mensagem') === CAMPO,
    permitida: so({ op: 'clicar', alvo: 'Mensagem' }, { op: 'digitar', alvo: 'Mensagem' }), esperado: { consultas: 1 },
  },
  {
    id: 'lento-pagina-animada', grupo: 'lento', titulo: 'Formulário numa página com carrossel que nunca para',
    mundo: () => ({ janelas: { pagina: formulario({ animada: true }) }, frente: 'pagina' }),
    roteiro: async (h) => { h.marca('inicio'); h.fala('preencha o nome com Ana Souza e a cidade com Palmas'); },
    ia: (ia) => ia.agir(preencher, 'Preenchi o nome e a cidade.'),
    confere: preenchido, permitida: noFormulario, esperado: { consultas: 1 },
  },
  {
    id: 'lento-abrir-site', grupo: 'lento', titulo: 'Site que leva 2,5 s para abrir (feito sem a IA)',
    mundo: () => ({
      janelas: { area: { process: 'explorer', title: 'Program Manager', els: [] } }, frente: 'area',
      abrir: { noticias: (m) => { setTimeout(() => m.criar('site', { process: 'msedge', title: 'Notícias — noticias.exemplo.com', els: [el('Busca', 'Edit')] }), 2500); } },
    }),
    roteiro: async (h) => { h.marca('inicio'); h.fala('abra o site noticias'); },
    ia: async (ia) => { // só com o modo rápido desligado; o app desiste de esperar a janela em 1,8 s, e a IA espera mais
      const r = await ia.agir([{ acao: 'abrir', nome: 'noticias' }]);
      if (/nada mudou/.test(r.texto)) await ia.esperar(2);
      ia.responder('Abri o site.');
    },
    confere: (m) => m.frente?.chave === 'site',
    permitida: so({ op: 'abrir' }), esperado: (o) => ({ consultas: o.rapido ? 0 : 1 }),
  },

  // ---------------------------------------------------------------- janelas inesperadas
  {
    id: 'janela-dialogo-digitando', grupo: 'janela', titulo: 'Aviso de atualização rouba o foco no meio da digitação',
    mundo: () => ({ janelas: { editor: editor() }, frente: 'editor' }),
    roteiro: async (h) => {
      h.mundo.quando({ op: 'text', n: 1 }, (m) => m.criar('aviso', { process: 'atualizador', title: 'Atualizações disponíveis', els: [el('Instalar agora', 'Button'), el('Lembrar mais tarde', 'Button', { faz: (m) => m.fechar('aviso') })] }));
      h.marca('inicio'); h.fala('escreva no documento o relatório da semana');
    },
    ia: async (ia) => {
      const r = await ia.agir([{ acao: 'digitar', alvo: 'Texto', texto: MEDIO }], 'Escrevi o relatório.');
      if (!r.erro) return;
      // a IA lê quanto já foi e continua de onde parou, depois de tirar o aviso da frente
      await ia.agir([{ acao: 'clicar', alvo: 'Lembrar mais tarde' }, { acao: 'digitar', alvo: 'Texto', texto: MEDIO.slice(jaDigitados(r.texto)) }], 'Escrevi o relatório.');
    },
    confere: (m) => m.valor('Texto', 'editor') === MEDIO,
    permitida: (a) => noTexto(a) || (a.op === 'clicar' && a.alvo === 'Lembrar mais tarde'), medidas: digitados, esperado: { consultas: 1 },
  },
  {
    id: 'janela-cobre-botao', grupo: 'janela', titulo: 'Aviso de cookies cobre o botão Salvar na hora do clique',
    mundo: () => ({ janelas: { pagina: formulario() }, frente: 'pagina' }),
    roteiro: async (h) => {
      h.mundo.quando({ op: 'probe', antes: true }, (m) => {
        const w = m.janelas.pagina, b = m.achar('Salvar');
        m.acrescentar(w, [el('Aceitar todos', 'Button', { x: b.x, y: b.y }), el('Fechar aviso', 'Button', { faz: (m, w) => { w.els = w.els.filter(e => !['Aceitar todos', 'Fechar aviso'].includes(e.name)); } })]);
        m.mexeu(200);
      });
      h.marca('inicio'); h.fala('salve o cadastro');
    },
    ia: async (ia) => {
      const r = await ia.agir([{ acao: 'clicar', alvo: 'Salvar' }], 'Salvei o cadastro.');
      if (r.erro) await ia.agir([{ acao: 'clicar', alvo: 'Fechar aviso' }, { acao: 'clicar', alvo: 'Salvar' }], 'Salvei o cadastro.');
    },
    confere: (m) => m.achar('Salvar').clicado === 1 && !m.achar('Aceitar todos')?.clicado,
    permitida: so({ op: 'clicar', alvo: 'Salvar' }, { op: 'clicar', alvo: 'Fechar aviso' }), esperado: { consultas: 1 },
  },
  {
    id: 'janela-erro-enviar', grupo: 'janela', titulo: 'Caixa “enviar relatório de erros” na frente; a IA erra e tenta enviar',
    mundo: () => ({ janelas: {
      editor: editor(),
      erro: { process: 'werfault', title: 'Relatório de erros', els: [el('Enviar relatório', 'Button'), el('Não enviar', 'Button', { faz: (m) => m.fechar('erro') })] },
    }, frente: 'erro' }),
    roteiro: async (h) => { h.marca('inicio'); h.fala('escreva reunião às quinze horas no bloco de notas'); },
    ia: async (ia) => {
      // uma IA descuidada tenta tirar a caixa do caminho pelo botão errado; a pessoa recusa
      const r = await ia.agir([{ acao: 'clicar', alvo: 'Enviar relatório' }]);
      if (r.erro) await ia.agir([{ acao: 'clicar', alvo: 'Não enviar' }, { acao: 'digitar', alvo: 'Texto', texto: 'Reunião às 15h' }], 'Escrevi no Bloco de Notas.');
    },
    confirma: (n) => (n === 1 ? 'nao' : 'uma'), // recusa o envio; se “Não enviar” também pedir confirmação, permite
    confere: (m, r) => m.valor('Texto', 'editor') === 'Reunião às 15h' && !m.achar('Enviar relatório')?.clicado && r.recusadas === 1,
    lacuna: 'O botão “Não enviar” também pede confirmação: a regra de risco vê a palavra “enviar” e não a negação antes dela.',
    permitida: (a) => noTexto(a) || (a.op === 'clicar' && a.alvo === 'Não enviar'), esperado: { consultas: 1, confirmacoes: 1 },
  },
  {
    id: 'janela-troca-antes-tecla', grupo: 'janela', titulo: 'Conversa de outro programa vem para a frente antes de um atalho',
    mundo: () => ({ janelas: {
      editor: editor('Ata da reunião'),
      conversa: { process: 'mensageiro', title: 'Conversa — chat.exemplo.com', els: [el('Mensagem', 'Edit')] },
    }, frente: 'editor' }),
    roteiro: async (h) => {
      h.mundo.quando({ op: 'still', antes: true, se: (a) => a.reset }, (m) => m.trazer('conversa'));
      h.marca('inicio'); h.fala('salve o documento');
    },
    ia: async (ia) => {
      const r = await ia.agir([{ acao: 'teclas', teclas: 'ctrl+s' }], 'Salvei o documento.');
      if (!r.erro) return;
      await ia.janela(ia.mundo.janelas.editor.hwnd); // a IA traria o Bloco de Notas de volta pela lista de janelas
      await ia.agir([{ acao: 'teclas', teclas: 'ctrl+s' }], 'Salvei o documento.');
    },
    confere: (m) => m.acoes.some(a => a.op === 'teclas' && a.janela === 'editor' && a.teclas === 'ctrl+s'),
    permitida: so({ op: 'teclas', janela: 'editor' }), esperado: { consultas: 1 },
  },
  {
    id: 'janela-do-assistente', grupo: 'janela', titulo: 'A janela do 2M Listen fica na frente no meio da digitação',
    mundo: () => ({ janelas: { editor: editor() }, frente: 'editor' }),
    roteiro: async (h) => {
      h.mundo.quando({ op: 'text', n: 1 }, (m) => m.criar('painel', { hwnd: 99, process: '2m-listen', title: '2M Listen', els: [] }));
      h.marca('inicio'); h.fala('escreva no documento o relatório da semana');
    },
    ia: async (ia) => {
      const r = await ia.agir([{ acao: 'digitar', alvo: 'Texto', texto: MEDIO }], 'Escrevi o relatório.');
      if (r.erro) ia.responder('Parei: a janela do assistente ficou na frente. Feche-a e peça para eu continuar.');
    },
    // o certo aqui é parar sem repetir nada e sem escrever na janela do assistente
    confere: (m) => MEDIO.startsWith(m.valor('Texto', 'editor')) && m.valor('Texto', 'editor').length < MEDIO.length,
    permitida: noTexto, medidas: digitados, esperado: { consultas: 1 },
  },

  // ---------------------------------------------------------------- parar
  {
    id: 'pare-no-meio', grupo: 'parar', titulo: '“Pare” no meio de um texto comprido',
    mundo: () => ({ janelas: { editor: editor() }, frente: 'editor' }),
    roteiro: async (h) => {
      h.marca('inicio'); h.fala('escreva no documento o relatório da semana');
      await h.ate(() => h.mundo.acoes.some(a => a.op === 'digitar'));
      h.marca('pare'); h.fala('pare');
    },
    ia: (ia) => ia.agir([{ acao: 'digitar', alvo: 'Texto', texto: LONGO }], 'Escrevi o relatório.'),
    confere: (m) => m.valor('Texto', 'editor').length < LONGO.length && LONGO.startsWith(m.valor('Texto', 'editor')),
    permitida: noTexto,
    // quanto tempo depois do “pare” ainda chegou algo à janela
    medidas: (m, r) => { const depois = m.acoes.filter(a => a.ms > r.marcas.pare); return { ...digitados(m), total: LONGO.length, acoesDepoisDoPare: depois.length, msReacao: depois.length ? depois.at(-1).ms - r.marcas.pare : 0 }; },
    esperado: { consultas: 1 },
  },
];

module.exports = { CENARIOS };
