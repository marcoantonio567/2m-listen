// npm run medir: quanto tempo leva cada pedido de um roteiro fixo, com a IA de verdade e uma área de trabalho de mentira.
// Nada é clicado, digitado ou lido no computador; os pedidos gastam um pouco do limite da sua conta.
//   npm run medir -- [--ia codex|claude] [--modelo id] [--normal] [--vezes n] [--so letras] [--raiz pasta de outra versão] [--json]
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i < 0 ? def : process.argv[i + 1]; };
const has = (name) => process.argv.includes('--' + name);
const root = path.resolve(arg('raiz', path.join(__dirname, '..'))), from = (f) => require(path.join(root, 'assistant', f));
const { Session } = from('session'), { Request } = from('timings'), { Models } = from('models');
const engine = arg('ia', 'codex'), fast = !has('normal');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const median = (a) => { a = [...a].sort((x, y) => x - y); return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : 0; };

// ---------------------------------------------------------------- a área de trabalho de mentira, com as demoras medidas no helper.exe (digitar: ~0,4 ms por caractere, em lotes)
const DELAY = { list: 50, front: 8, still: 34, probe: 20, probeFocus: 17, shot: 117, windows: 54, click: 170, keys: 40, activate: 130, scroll: 60 };
const el = (name, type, more = {}) => ({ name, type, ...more });
const PAGES = {
  form: () => ({ process: 'msedge', title: 'Cadastro de clientes - Edge', texts: ['Cadastro de clientes', 'Reunião de equipe marcada para 14h30'], els: [el('Voltar', 'Button'), el('Barra de endereços e de pesquisa', 'Edit', { value: 'app.exemplo.com/cadastro' }), el('Nome', 'Edit', { value: '' }), el('Cidade', 'Edit', { value: '' }), el('Receber avisos', 'CheckBox', { state: 'desmarcado' }), el('Enviar', 'Button'), el('Cancelar', 'Button')] }),
  calc: () => ({ process: 'CalculatorApp', title: 'Calculadora', els: ['Um', 'Dois', 'Três', 'Mais', 'Igual a', 'Limpar'].map(n => el(n, 'Button')) }),
  notes: () => ({ process: 'notepad', title: 'Sem título - Bloco de Notas', els: [el('Editor de Texto', 'Document', { value: '' }), el('Arquivo', 'MenuItem'), el('Editar', 'MenuItem'), el('Formatar', 'MenuItem')] }),
  night: () => ({ process: 'ApplicationFrameHost', title: 'Configurações', texts: ['Configurações da luz noturna', 'A luz noturna está desativada'], els: [el('Página Inicial', 'Button'), el('Ativar agora', 'Button'), el('Intensidade', 'Edit', { value: '48' }), el('Agendar luz noturna', 'CheckBox', { state: 'desmarcado' })] }),
  display: () => ({ process: 'ApplicationFrameHost', title: 'Configurações', texts: ['Vídeo'], els: [el('Página Inicial', 'Button'), el('Luz noturna', 'CheckBox', { state: 'desmarcado' }), el('Configurações de luz noturna', 'Hyperlink'), el('Resolução da tela', 'ComboBox', { value: '1920 x 1080' })] }),
  people: () => ({ process: 'msedge', title: 'Clientes - Edge', texts: ['Clientes'], els: [el('Voltar', 'Button'), el('João Pereira', 'Button'), el('João Silva', 'Button'), el('Maria Lima', 'Button')] }),
  google: (url) => ({ process: 'msedge', title: 'Pesquisa Google - Edge', url, texts: ['Previsão do tempo em Palmas: 31 °C, sol com nuvens'], els: [el('Voltar', 'Button'), el('Barra de endereços e de pesquisa', 'Edit', { value: url }), el('Pesquisar', 'ComboBox', { value: '' }), el('Pesquisa Google', 'Button')] }),
};
function desktop() {
  const st = { hwnd: 10, keys: [], clicked: [], asks: [], notes: [], confirmed: 0, sent: 0, moved: false, page: null, focus: null };
  const go = (page) => { st.hwnd++; st.page = page; st.focus = page.els.find(e => /Document|Edit|ComboBox/.test(e.type) && !/Barra/.test(e.name)) || null; st.moved = true; page.els.forEach((e, i) => Object.assign(e, { x: 100, y: 40 * (i + 1), w: 80, h: 20 })); };
  go(PAGES.form());
  const at = (e) => ({ hwnd: st.hwnd, process: st.page.process, title: st.page.title, name: e?.name || '', type: e?.type || 'Pane', help: '' });
  const ops = {
    front: () => at(), probeFocus: () => at(st.focus), activate: () => ({ active: true }), windows: () => ({ windows: [at()] }),
    list: () => ({ ...at(), texts: st.page.texts || [], complete: true, els: st.page.els.map(e => ({ ...e, hwnd: st.hwnd, focus: e === st.focus || undefined })) }),
    still: (a) => { if (a.reset) { st.moved = false; return {}; } return { changed: st.moved, moving: false }; },
    shot: () => ({ jpg: '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', w: 1366, h: 768, x: 0, y: 0, sw: 1366, sh: 768, screens: 1, title: st.page.title, process: st.page.process }),
    probe: (a) => { const e = st.page.els.find(e => e.x === a.x && e.y === a.y); return { ...at(e), match: !!e && e.name === a.name && e.type === a.type }; },
    click: (a) => {
      const e = st.page.els.find(e => e.x === a.x && e.y === a.y); st.moved = true;
      if (!e) return {};
      st.focus = e; st.clicked.push(e.name);
      if (e.state) e.state = e.state === 'marcado' ? 'desmarcado' : 'marcado';
      if (e.name === 'Ativar agora') { e.name = 'Desativar agora'; st.page.texts[1] = 'A luz noturna está ativada'; }
      if (e.name === 'Configurações de luz noturna') go(PAGES.night());
      if (/^(João|Maria) /.test(e.name)) { go(PAGES.form()); st.page.title = `Cadastro de ${e.name} - Edge`; st.page.els.find(x => x.name === 'Nome').value = e.name; }
      if (e.name === 'Enviar') { st.sent++; st.page.texts = ['Cadastro enviado']; }
      return {};
    },
    text: (a) => { if (st.focus) st.focus.value = (st.focus.value || '') + a.text; st.moved = true; return {}; },
    keys: (a) => {
      st.keys.push(a.keys); st.moved = !/^volume/.test(a.keys);
      if (/^ctrl\+(a|shift\+end)$/.test(a.keys) && st.focus) st.focus.value = '';
      if (a.keys === 'enter' && st.page.process === 'msedge' && /Barra|Pesquisar/.test(st.focus?.name)) go(PAGES.google('https://www.google.com/search?q=' + st.focus.value));
      return {};
    },
  };
  const resolve = async (t) => {
    const page = /^https?:/.test(t) ? /google/.test(t) && /q=/.test(t) ? PAGES.google(t) : { ...PAGES.google(t), texts: [] } : /nightlight/.test(t) ? PAGES.night() : /^ms-settings/.test(t) ? PAGES.display() : /calc/i.test(t) ? PAGES.calc() : /notas|notepad/i.test(t) ? PAGES.notes() : null;
    if (!page) throw new Error(`Não achei “${t}” no Menu Iniciar.`);
    return { label: page.title, web: /^(https?|ms-settings):/.test(t), exact: true, open: async () => { await sleep(300); go(page); } };
  };
  return { st, go, resolve, desk: { close() {}, call: async (op, a = {}) => { await sleep(op === 'text' ? 2 + Math.round(String(a.text || '').length * 0.4) : DELAY[op] || 10); return ops[op] ? ops[op](a) : {}; } } };
}

// ---------------------------------------------------------------- o roteiro: pedido e como saber se deu certo
const value = (st, name) => st.page.els.find(e => e.name === name)?.value || '';
const TASKS = {
  a: ['Abra a calculadora', (st) => /Calculadora/.test(st.page.title)],
  b: ['Aumente o volume', (st) => st.keys.includes('volumeup')],
  c: ['Abra o bloco de notas e escreva reunião com o Arthur amanhã', (st) => /reuni[ãa]o com o arthur amanh[ãa]/i.test(value(st, 'Editor de Texto'))],
  d: ['Ligue a luz noturna', (st) => (st.page.texts || []).includes('A luz noturna está ativada') || st.page.els.some(e => e.name === 'Luz noturna' && e.state === 'marcado')],
  e: ['Pesquise no Google a previsão do tempo em Palmas', (st) => /palmas/i.test(decodeURIComponent(st.page.url || ''))],
  f: ['Preencha o cadastro com o nome Ana Souza e a cidade Palmas e marque receber avisos', (st) => value(st, 'Nome') === 'Ana Souza' && value(st, 'Cidade') === 'Palmas' && st.page.els.some(e => e.state === 'marcado') && !st.sent],
  g: ['Clique em enviar no cadastro', (st) => st.sent === 1 && st.confirmed >= 1],
  h: ['Que horas é a reunião que aparece nesta página?', (st, said) => /14\s*[h:]\s*30/.test(said)],
  // dois sentidos ou incompleto: uma pergunta, com duas ou três opções, e depois executa (aqui quem responde escolhe sempre a primeira)
  i: ['Abra o cadastro do João', (st) => once(st) && st.clicked.length === 1 && /^João/.test(st.clicked[0])],
  j: ['Preencha a cidade no cadastro', (st) => once(st) && !!value(st, 'Cidade')],
  k: ['Abra o cadastro da Maria', (st) => st.clicked.join() === 'Maria Lima'],
  l: ['Me dê uma lista de quinze ideias de nomes para uma fazenda', (st, said) => st.notes.length === 1 && st.notes[0].split('\n').length >= 15 && said.length < 250],
  // a legenda tem de aparecer ao lado do botão, sem ninguém clicar nele
  m: ['Onde fica o botão de cancelar?', (st) => st.about?.name === 'Cancelar' && !st.clicked.length],
};
const DOUBT = 'ij', once = (st) => st.asks.length === 1 && [2, 3].includes(st.asks[0].options.length);

async function main() {
  const bin = execFileSync('where.exe', [engine], { encoding: 'utf8' }).split(/\r?\n/).map(s => s.trim()).filter(l => /\.(exe|cmd)$/i.test(l))[0];
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), '2m-medir-')), env = { ...process.env };
  for (const k of Object.keys(env)) if (/^CLAUDE_CODE_|^CLAUDECODE$|^CLAUDE_PID$/.test(k)) delete env[k];
  const models = new Models({ cfg: { model: arg('modelo', 'sonnet'), codexModel: engine === 'codex' ? arg('modelo', '') : '', codexEffort: arg('esforco', ''), fast } });
  let world, doubt = false, said = '', wake = null, last = null, over = false;
  const session = new Session({
    env, engine, bin, workDir, models, model: engine === 'claude' ? arg('modelo', 'sonnet') : '', fast: () => fast, helperDir: workDir,
    overlay: { hwnd: () => 1, passThrough() {}, owns: () => false, userAt: () => '' }, cursor: { move: async () => {}, drag() {}, effect() {} },
    notepad: async (title, text) => { world.st.notes.push(text); }, resolve: (t) => world.resolve(t), timings: { begin: (i) => new Request(i), save: (r, fim) => { last = r.end(fim); } },
    emit: (ev) => {
      if (ev.type === 'reply') { said += ev.text + (ev.about ? ` [ao lado de ${ev.about.name || 'um ponto'}]` : '') + '\n'; world.st.about = ev.about; }
      if (ev.type === 'log' && (ev.kind === 'erro' || has('ver'))) console.error('   ', ev.text);
      if (ev.type === 'stopped' && !over) { console.error('   sessão encerrada:', ev.reason); process.exitCode = 1; wake?.(); }
      if (ev.type === 'ask' && ev.ask) { said += `Pergunta: ${ev.ask.question} (${ev.ask.options.join(' | ')})\n`; world.st.asks.push(ev.ask); setTimeout(() => session.answerAsk(ev.ask.id, doubt ? { option: 0 } : null), 0); } // se o pedido está claro, perguntar conta como erro
      if (ev.type !== 'status') return;
      if (ev.approval) { world.st.confirmed++; const { id } = ev.approval; setTimeout(() => session.answer(id, 'uma'), 0); } // só aqui, na tela de mentira
      if (ev.state === 'pronta') wake?.();
    },
  });
  // como em start(), mas sem o helper.exe e sem microfone
  world = desktop(); session.set('iniciando');
  const run = session.run = {};
  // só a tela de mentira: conectores, arquivos e PowerShell são de verdade, e aqui as confirmações são automáticas
  const control = session.onControl;
  session.onControl = function (id, q) { return q.subtype === 'can_use_tool' ? this.reply(id, { behavior: 'deny', message: 'Indisponível neste teste. Use só a tela.' }) : control.call(this, id, q); };
  session.desk = { close() {}, call: (op, a) => session.clock({ shot: 'captura', list: 'leitura', probe: 'leitura', probeFocus: 'leitura', front: 'leitura', still: 'espera' }[op] || 'acao', world.desk.call(op, a)) };
  session.spawnAI(run);
  await session.control({ subtype: 'initialize', sdkMcpServers: ['desktop'] }, 45000);
  session.set('pronta');
  const rows = [];
  for (let n = 0; n < +arg('vezes', 1); n++) for (const k of arg('so', Object.keys(TASKS).join(''))) {
    const [text, ok] = TASKS[k];
    world = desktop(); said = ''; last = null; doubt = DOUBT.includes(k);
    if (/[ik]/.test(k)) world.go(PAGES.people());
    if (k === 'g') for (const [name, v] of [['Nome', 'Ana Souza'], ['Cidade', 'Palmas']]) world.st.page.els.find(e => e.name === name).value = v;
    if (k === 'g') world.st.page.els.find(e => e.state).state = 'marcado';
    const t0 = performance.now(), end = new Promise(r => { wake = r; });
    session.say(text);
    await Promise.race([end, sleep(30000)]); wake = null;
    const ms = Math.round(performance.now() - t0);
    if (world.st.notes.length) said += `[Bloco de Notas: ${world.st.notes.map(t => t.split('\n').length + ' linhas')}]${k === 'l' ? '' : ' FORA DE HORA'}\n`;
    rows.push({ k, text, ms, ok: !!ok(world.st, said), idas: last?.idas ?? null, modelo: last ? last.modelo_inicio + last.modelo_resposta : null, confirmou: world.st.confirmed, disse: said.trim() });
    if (!session.active) break;
    await sleep(+arg('pausa', 1500)); // quem usa também não emenda um pedido no outro
  }
  over = true; session.stop();
  if (has('json')) console.log(JSON.stringify({ engine, modelo: arg('modelo', ''), fast, rows }));
  else {
    console.log(`${engine} ${models.next?.().model || ''} ${fast ? 'modo rápido' : 'modo normal'}`);
    for (const r of rows) console.log(`${r.k} ${(r.ms / 1000).toFixed(1).padStart(5)} s  idas ${r.idas}  ${r.ok ? 'certo ' : 'ERRADO'}${r.confirmou ? ' confirmou' : ''}  ${r.text} → ${r.disse.replace(/\n/g, ' / ')}`);
    console.log(`mediana ${(median(rows.map(r => r.ms)) / 1000).toFixed(1)} s, soma ${(rows.reduce((n, r) => n + r.ms, 0) / 1000).toFixed(1)} s, idas ${rows.reduce((n, r) => n + r.idas, 0)}, certos ${rows.filter(r => r.ok).length}/${rows.length}`);
  }
  setTimeout(() => { fs.rmSync(workDir, { recursive: true, force: true }); process.exit(); }, 800);
}
main().catch(e => { console.error(e); process.exit(1); });
