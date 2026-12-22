// Assistente do computador: botão flutuante por cima de qualquer programa.
// Aqui ficam a janela e a ligação com o app; a conversa e as ações ficam em session.js.
const { app, BrowserWindow, ipcMain, globalShortcut, screen, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { Session } = require('./session');
const { Messages, fromEvent, place, beside, around } = require('./messages');
const { createCursor } = require('./cursor');
const { Cues } = require('./cues');
const { Recipes } = require('./recipes');
const { Commands } = require('./commands');
const { Timings } = require('./timings');
const { Permissions } = require('./permissions');
const { Models } = require('./models');
const { Runs } = require('./runs');
const { Updater } = require('./update');
const { fetchModels } = require('./codex');
const { exact } = require('./quick');
const { execFile, spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STOP_KEY = 'Control+Alt+P';
const ENGINES = { claude: 'Claude', codex: 'Codex' };
const MODELS = [['sonnet', 'Sonnet (mais rápido)'], ['opus', 'Opus (mais capaz)'], ['haiku', 'Haiku (mais leve)'], ['', 'Padrão da conta']];
const SIZES = { botao: [72, 72], ativo: [124, 72], trabalhando: [232, 72], painel: [372, 500] };

let deps = null, overlay = null, session = null, cfg = null, open = false, drag = null, passing = false;
const CFG_FILE = () => path.join(app.getPath('userData'), 'assistente.json');
function loadCfg() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CFG_FILE(), 'utf8')); } catch {}
  delete c.speak; // das versões que liam as respostas em voz alta
  cfg = { enabled: true, engine: 'claude', model: 'sonnet', codexModel: '', codexEffort: '', codexCatalog: null, fast: true, sounds: true, ...c };
  if (!Object.hasOwn(ENGINES, cfg.engine)) cfg.engine = 'claude';
  delete cfg.codexModels; // lista antiga, sem os esforços: codexCatalog no lugar
}
function saveCfg() {
  fs.mkdirSync(path.dirname(CFG_FILE()), { recursive: true });
  fs.writeFileSync(CFG_FILE(), JSON.stringify(cfg, null, 2), 'utf8');
}
const send = (ev) => { if (overlay && !overlay.isDestroyed()) overlay.webContents.send('assistant:event', ev); };

// ---------------------------------------------------------------- janela
// cfg.x / cfg.y guardam o canto inferior direito: é ele que fica parado quando o painel abre e fecha
function layout() {
  if (!overlay || overlay.isDestroyed()) return;
  const [w, h] = open ? SIZES.painel : SIZES[session && session.state] || (session && session.active ? SIZES.ativo : SIZES.botao);
  const area = (cfg.x != null ? screen.getDisplayNearestPoint({ x: cfg.x - 20, y: cfg.y - 20 }) : screen.getPrimaryDisplay()).workArea;
  const right = cfg.x ?? area.x + area.width - 16, bottom = cfg.y ?? area.y + area.height - 16;
  overlay.setBounds({
    x: Math.round(Math.max(area.x, Math.min(right - w, area.x + area.width - w))),
    y: Math.round(Math.max(area.y, Math.min(bottom - h, area.y + area.height - h))),
    width: w, height: h,
  });
  placeAsk(); placeMessages();
}
function setOpen(v) { open = v; if (open) messages.clear(); layout(); send({ type: 'open', open }); showUpdate(); }
function setFocusable(v) {
  if (!overlay || overlay.isDestroyed()) return;
  overlay.setFocusable(v);
  overlay.setSkipTaskbar(true);
  if (v) overlay.focus();
}

// A confirmação ativada para responder pelo teclado: o painel fica com o foco só até a resposta, e a janela em uso o recebe de volta antes de a tarefa seguir.
let inUse = 0;
const desk = (op, args) => Promise.race([Promise.resolve().then(() => session.desk.call(op, args)), new Promise(r => setTimeout(r, 700))]).catch(() => null);
async function focusApproval() {
  inUse = (await desk('front', { avoid: handle(overlay) }))?.hwnd || 0;
  setFocusable(true);
}
async function giveBack() {
  const hwnd = inUse;
  inUse = 0; setFocusable(false);
  if (hwnd) await desk('activate', { hwnd });
}

// Sem o processo que a desenha, a janela continua lá, mas transparente. Recarregar traz o botão de volta.
// Depois de 3 quedas em um minuto, para de tentar: abrir o app pelo atalho tenta de novo (reveal).
let falls = [];
function recover() {
  const now = Date.now();
  falls = [...falls.filter(t => now - t < 60000), now];
  if (falls.length > 3) return;
  setTimeout(() => { if (overlay && !overlay.isDestroyed() && overlay.webContents.isCrashed()) overlay.webContents.reload(); }, 500);
}
// o app foi aberto de novo com uma cópia já em uso: mostra o painel dela
function reveal() {
  if (!overlay || overlay.isDestroyed()) return setEnabled(true);
  if (overlay.webContents.isCrashed()) { falls = []; overlay.webContents.reload(); }
  setOpen(true);
  overlay.showInactive(); overlay.moveTop();
}

function createOverlay() {
  if (overlay && !overlay.isDestroyed()) return;
  overlay = new BrowserWindow({
    width: 72, height: 72, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, show: false,
    focusable: false, // clicar no painel não tira o foco do programa em uso
    title: '2M Listen',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setContentProtection(true); // fora das capturas: a IA vê o que está atrás do painel
  overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  overlay.webContents.on('will-navigate', e => e.preventDefault());
  overlay.webContents.on('render-process-gone', () => { if (session) session.stop('A interface do assistente parou.'); recover(); });
  overlay.on('blur', () => setFocusable(false));
  overlay.on('closed', () => { if (session) session.stop(); overlay = null; });
  overlay.loadFile(path.join(__dirname, 'index.html'));
  overlay.once('ready-to-show', () => { layout(); overlay.showInactive(); });
}

// ---------------------------------------------------------------- mensagens na tela (com o painel recolhido)
// Janela à parte, do tamanho exato das mensagens: o que está em volta continua clicável.
let msgWin = null, msgSize = null, msgTimer = null, msgHover = false;
const TICK = 250;
const messages = new Messages(() => {
  if (!messages.items.length) {
    clearInterval(msgTimer); msgTimer = null; msgHover = false; msgSize = null;
    if (msgWin) msgWin.hide();
  } else {
    if (!msgWin) createMessages();
    if (!msgTimer) msgTimer = setInterval(tickMessages, TICK);
  }
  sendMessages();
});
const sendMessages = () => { if (msgWin) msgWin.webContents.send('assistant:event', { items: messages.items.map(({ id, kind, text, more, update }) => ({ id, kind, text, more, update })) }); };
// janelinha por cima dos programas, que só recebe o foco se for preciso escrever nela
function popup(title) {
  const w = new BrowserWindow({
    width: 320, height: 60, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, show: false, focusable: false, title,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setContentProtection(true); // fora das capturas, como o painel
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', e => e.preventDefault());
  return w;
}
function createMessages() {
  const w = msgWin = popup('Mensagem do assistente');
  w.webContents.on('render-process-gone', closeMessages);
  w.on('closed', () => { if (msgWin === w) msgWin = null; });
  w.loadFile(path.join(__dirname, 'messages.html'));
}
function closeMessages() { const w = msgWin; messages.clear(); msgWin = null; if (w && !w.isDestroyed()) w.destroy(); }
function placeMessages() {
  if (!msgWin || !msgSize || !overlay || overlay.isDestroyed()) return;
  const btn = ask && askWin && askWin.isVisible() ? around(overlay.getBounds(), askWin.getBounds()) : overlay.getBounds();
  const { maxH, ...b } = place(btn, msgSize, screen.getDisplayMatching(btn).workArea);
  if (msgSize.height > maxH && messages.items.length > 1) return messages.dropOldest(); // a página mede de novo
  msgWin.setBounds(b);
  if (!msgWin.isVisible()) { msgWin.showInactive(); msgWin.setIgnoreMouseEvents(passing); } // nesta ordem: ignorar o mouse antes de mostrar a faria sair nas capturas
}
function tickMessages() {
  if (msgHover && msgWin) {
    const p = screen.getCursorScreenPoint(), b = msgWin.getBounds();
    if (p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height) return;
    msgHover = false;
  }
  messages.tick(TICK);
}
function announce(ev) {
  if (ev.type === 'stopped') { closeMessages(); return showUpdate(); }
  if (ev.type === 'offerOver') return messages.keep(m => !m.offer); // o que está na tela é o que o “sim” aceita
  if (ev.type === 'log' && ev.kind === 'usuario') return messages.clear(); // pedido novo: o que foi dito antes já passou
  const m = !open && fromEvent(ev);
  if (m) messages.add(m);
}
// a janela das mensagens só pode isto; confirmações continuam exclusivas do painel
const messageActions = {
  ready: () => sendMessages(),
  size: (w, h) => { if (messages.items.length && w > 0 && h > 0) { msgSize = { width: Math.ceil(w), height: Math.ceil(h) }; placeMessages(); } },
  hover: () => { msgHover = true; },
  dismiss: (id) => { const m = messages.items.find(x => x.id === id); if (session && m?.offer) session.decline(); if (m?.update) snoozed = Date.now() + SNOOZE; messages.dismiss(id); },
  open: () => setOpen(true),
  update: () => applyUpdate(),
};

// ---------------------------------------------------------------- versão nova (update.js)
const CHECK_EVERY = 30 * 60000, SNOOZE = 4 * 3600000;
let updater = null, snoozed = 0, updating = false;
const updateView = () => ({ version: updater.next, running: updater.running, updating });
function onUpdate() {
  send({ type: 'update', ...updateView() });
  messages.keep(m => !m.update || m.update === updater.next); // saiu outra ainda mais nova
  showUpdate();
}
// Com o painel aberto, o aviso está nele. Durante a sessão, espera: atualizar a encerraria.
function showUpdate() {
  if (!updater?.next || updating || open || !visible() || (session && session.active) || Date.now() < snoozed || messages.items.some(m => m.update)) return;
  messages.add({ kind: 'aviso', text: `O 2M Listen precisa ser atualizado: a versão ${updater.next} está disponível (você usa a ${updater.running}).`, ms: 0, update: updater.next });
}
async function applyUpdate() {
  if (updating || !updater.next || (session && session.active)) return;
  updating = true; send({ type: 'update', ...updateView() });
  messages.keep(m => !m.update);
  const r = await updater.apply();
  if (r.ok) return restart(r.install);
  updating = false; snoozed = Date.now() + SNOOZE; // o motivo fica à vista; o aviso do painel continua
  send({ type: 'update', ...updateView() });
  const ev = { type: 'log', kind: 'erro', text: r.text }; send(ev); announce(ev);
}
function restart(install) {
  if (session) session.stop();
  if (!install) app.relaunch();
  else {
    const extra = process.argv.slice(1).filter(a => a.startsWith('--')).map(a => ` "${a}"`).join('');
    // “start” abre uma janela de terminal: o npm pode demorar, e é nela que um erro aparece
    spawn('cmd.exe', ['/d', '/s', '/c', `"start "Atualizando o 2M Listen" node scripts\\atualizar.js ${process.pid}${extra}"`], { cwd: ROOT, env: deps.cleanEnv(), windowsHide: true, windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).unref();
  }
  app.quit();
}

// ---------------------------------------------------------------- janelinha de dúvida
let askWin = null, ask = null, askSize = null;
const sendAsk = () => { if (askWin) askWin.webContents.send('assistant:event', { ask }); };
function showAsk(a) {
  ask = a;
  if (!a) { hideAsk(); return placeMessages(); }
  if (askWin) return sendAsk();
  const w = askWin = popup('O que você quis dizer?');
  // sem a janelinha não há como responder a ela: vale como cancelar
  w.webContents.on('render-process-gone', () => { const id = ask && ask.id; closeAsk(); if (session && id) session.answerAsk(id, null); });
  w.on('blur', () => { if (askWin === w) { w.setFocusable(false); w.setSkipTaskbar(true); } });
  w.on('closed', () => { if (askWin === w) askWin = null; });
  w.loadFile(path.join(__dirname, 'ask.html'));
}
// escondida antes de o pedido seguir: o foco volta para o programa em uso, que é o que o assistente vai ler
function hideAsk() { askSize = null; if (askWin) { sendAsk(); askWin.hide(); askWin.setFocusable(false); } }
function closeAsk() { const w = askWin; ask = askSize = askWin = null; if (w && !w.isDestroyed()) w.destroy(); }
function placeAsk() {
  if (!ask || !askWin || !askSize || !overlay || overlay.isDestroyed()) return;
  const btn = overlay.getBounds(), area = screen.getDisplayMatching(btn).workArea;
  const { x, y, width, height } = (open ? beside : place)(btn, askSize, area);
  askWin.setBounds({ x, y, width, height });
  if (!askWin.isVisible()) { askWin.showInactive(); askWin.setIgnoreMouseEvents(passing); }
}
// responde só à pergunta que está na tela; permissões continuam exclusivas do painel
const askActions = {
  ready: () => sendAsk(),
  size: (w, h) => { if (ask && w > 0 && h > 0) { askSize = { width: Math.ceil(w), height: Math.ceil(h) }; placeAsk(); placeMessages(); } },
  focus: () => { if (askWin) { askWin.setFocusable(true); askWin.setSkipTaskbar(true); askWin.focus(); } },
  typing: (id) => session && session.touchAsk(id),
  answer: (id, c) => session && session.answerAsk(id, c && { option: Number.isInteger(c.option) ? c.option : -1, text: typeof c.text === 'string' ? c.text : '' }),
};

// ---------------------------------------------------------------- cursor do assistente
const cursor = createCursor({
  home: () => { const b = overlay.getBounds(); return { x: b.x + b.width - 36, y: b.y + b.height - 36 }; },
});
const handle = (w) => (w && !w.isDestroyed() ? Number(w.getNativeWindowHandle().readBigUInt64LE()) : 0);
// alguma janela do assistente está por cima de um destes pontos (em pixels reais)?
const covers = (points) => onWindows(points.map(p => screen.screenToDipPoint({ x: Math.round(p.x), y: Math.round(p.y) })));
const onWindows = (points) => [overlay, msgWin, askWin].some((w) => {
  if (!w || w.isDestroyed() || !w.isVisible()) return false;
  const b = w.getBounds();
  return points.some(p => p.x >= b.x - 2 && p.x <= b.x + b.width + 2 && p.y >= b.y - 2 && p.y <= b.y + b.height + 2);
});

function setEnabled(on) {
  if (on) createOverlay();
  else { if (session) session.stop(); if (overlay && !overlay.isDestroyed()) overlay.destroy(); overlay = null; open = false; cursor.dispose(); }
}

// ---------------------------------------------------------------- o que a ferramenta "abrir" aceita
function startMenuItem(name) {
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const want = norm(name), hits = [];
  const walk = (dir, depth) => {
    let list = []; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const f of list) {
      const full = path.join(dir, f.name);
      if (f.isDirectory()) { if (depth < 4) walk(full, depth + 1); }
      else if (/\.(lnk|url)$/i.test(f.name)) {
        const label = f.name.replace(/\.\w+$/, '');
        if (norm(label).includes(want) && !/uninstall|desinstalar/.test(norm(label))) hits.push({ full, label });
      }
    }
  };
  for (const root of [app.getPath('appData'), process.env.ProgramData]) if (root) walk(path.join(root, 'Microsoft', 'Windows', 'Start Menu', 'Programs'), 0);
  return hits.sort((a, b) => a.label.length - b.label.length)[0];
}
// Tudo o que aparece no Menu Iniciar, com o nome que o usuário vê (“Calculadora”): inclui os programas da Loja, que não têm atalho em arquivo.
let apps = [];
function loadApps() {
  const cmd = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress';
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, encoding: 'utf8', timeout: 20000, maxBuffer: 4e6 }, (err, out) => {
    if (err) return; // sem a lista, valem os atalhos do Menu Iniciar
    try { apps = [].concat(JSON.parse(out)).filter(a => a?.Name && a.AppID && !/^https?:/i.test(a.AppID) && !/uninstall|desinstalar/i.test(a.Name)).map(a => ({ label: a.Name, id: a.AppID })); } catch {}
  });
}
async function resolve(target) {
  if (!target) throw new Error('Informe o que abrir.');
  if (/^https?:\/\//i.test(target)) return { label: new URL(target).host, web: true, exact: true, open: () => shell.openExternal(target) };
  if (/^ms-settings:[a-z0-9-]*$/i.test(target)) return { label: 'Configurações do Windows', web: true, open: () => shell.openExternal(target) }; // só abre a tela; nada muda sozinho
  const openPath = async (p) => { const err = await shell.openPath(p); if (err) throw new Error(err); };
  if (/^[a-z]:[\\/]/i.test(target)) { // só caminhos locais; \\servidor fica de fora
    if (!fs.existsSync(target)) throw new Error('Não encontrei: ' + target);
    const isDir = fs.statSync(target).isDirectory();
    return { label: path.basename(target) || target, file: isDir ? null : target, open: () => openPath(target) };
  }
  if (/[\\/:]/.test(target)) throw new Error('Use um endereço https://, uma tela ms-settings:, um caminho local completo ou o nome de um programa.');
  const known = apps.filter(a => exact(a.label, target)).sort((a, b) => a.label.length - b.label.length)[0];
  if (known) return { label: known.label, exact: true, open: async () => { spawn('explorer.exe', ['shell:AppsFolder\\' + known.id], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); } };
  const item = startMenuItem(target);
  if (!item) throw new Error(`Não achei “${target}” no Menu Iniciar. Tente a tecla win e digite o nome.`);
  return { label: item.label, exact: exact(item.label, target), open: () => openPath(item.full) };
}

// ---------------------------------------------------------------- tarefas aprendidas e tempos
let recipes = null, permissions = null, models = null, commands = null;
function revoke(change) {
  // na memória já deixou de valer; se não gravar, voltaria ao reabrir o app: o usuário precisa saber
  try { change(); } catch (e) { send({ type: 'log', kind: 'erro', text: 'A permissão foi revogada só até fechar o app; não consegui salvar: ' + e.message }); }
  send({ type: 'permissions' });
}
function forgetRecipes() {
  recipes.clear();
  const ev = { type: 'log', kind: 'aviso', text: 'Receitas apagadas.' }; send(ev); announce(ev);
}

// ---------------------------------------------------------------- qual IA
function setEngine(engine) {
  if (!Object.hasOwn(ENGINES, engine)) return;
  cfg.engine = engine; saveCfg();
  send({ type: 'engine', engine }); send({ type: 'models' });
}
const showConfig = () => { setOpen(true); send({ type: 'config' }); };
const showCommands = () => { setOpen(true); send({ type: 'config', at: 'cmd-title' }); };
// no Codex a escolha é de modelo e esforço, e vale já no próximo pedido (models.js)
function modelMenu() {
  if (cfg.engine !== 'codex') return [{ label: 'Modelo do Claude (vale na próxima sessão)', submenu: MODELS.map(([model, label]) => ({ label, type: 'radio', checked: cfg.model === model, click: () => { cfg.model = model; saveCfg(); send({ type: 'models' }); } })) }];
  const v = models.view('codex'), pick = (change) => () => { const r = models.choose(change), ev = { type: 'log', kind: r.ok ? 'acao' : 'erro', text: r.text }; send(ev); announce(ev); };
  const radio = (label, on, change) => ({ label, type: 'radio', checked: on, click: pick(change) });
  return [
    { label: 'Modelo do Codex (vale no próximo pedido)', submenu: [radio(`${cfg.fast ? 'Automático' : 'Padrão'} (${v.standard.model})`, !v.choice.model, { model: '' }), ...v.models.map(m => radio(m.label, v.choice.model === m.id, { model: m.id }))] },
    { label: 'Esforço de raciocínio (vale no próximo pedido)', submenu: [radio(`Padrão (${v.standard.effort})`, !v.choice.effort, { effort: '' }), ...v.efforts.map(e => radio(e.label, v.choice.effort === e.id, { effort: e.id }))] },
    { label: 'Modelo, esforço e diagnóstico…', click: showConfig },
  ];
}
// a lista muda com a conta: vem do Codex a cada sessão e, no painel, quando se pede
let listing = null;
function refreshModels() {
  const bin = deps.findBin('codex');
  if (!bin) return Promise.resolve({ ok: false, text: 'Codex não encontrado. Instale-o e rode “codex login” para ver os modelos.' });
  listing = listing || fetchModels({ bin, env: deps.cleanEnv(), workDir: path.join(app.getPath('userData'), 'assistente') })
    .then(({ list, standard }) => { models.setCatalog(list, models.live?.standard || standard); return { ok: true, text: 'Lista de modelos atualizada.' }; }, e => ({ ok: false, text: 'Não consegui buscar a lista de modelos: ' + e.message }))
    .finally(() => { listing = null; });
  return listing;
}

// ---------------------------------------------------------------- sessão
function startSession() {
  if (session && session.active) return;
  const cues = new Cues();
  loadApps();
  models.claude = cfg.engine === 'claude' ? cfg.model : null;
  session = new Session({
    env: deps.cleanEnv(), engine: cfg.engine, bin: deps.findBin(cfg.engine), model: cfg.model, models, fast: () => cfg.fast,
    workDir: path.join(app.getPath('userData'), 'assistente'), // pasta vazia: nada fica liberado só por estar nela
    helperDir: path.join(app.getPath('userData'), 'assistente-bin'),
    voiceDir: path.join(app.getPath('userData'), 'assistente-voz'),
    overlay: {
      hwnd: () => handle(overlay),
      // só quando o ponto está mesmo atrás delas: fora disso, o clique do usuário em Interromper tem de funcionar sempre
      passThrough: (want, points = []) => {
        if (!want && overlay && !overlay.isDestroyed()) overlay.moveTop(); // clicar numa janela “sempre visível” a põe por cima do botão Interromper
        const on = want && covers(points);
        if (passing === on || !overlay || overlay.isDestroyed()) return;
        passing = on;
        for (const w of [overlay, msgWin, askWin]) if (w && (w === overlay || w.isVisible())) w.setIgnoreMouseEvents(on);
      },
      userAt: () => { const p = screen.getCursorScreenPoint(); return onWindows([p]) ? `${p.x},${p.y}` : ''; },
      owns: (hwnd) => handle(msgWin) === hwnd || handle(askWin) === hwnd || cursor.owns(hwnd),
    },
    cursor,
    resolve,
    recipes,
    commands,
    permissions,
    timings: new Timings(path.join(app.getPath('userData'), 'assistente-tempos.jsonl')),
    emit: (ev) => {
      if (ev.type === 'status') {
        if (ev.approval && !open) setOpen(true);
        layout();
        if (ev.state !== 'trabalhando') cursor.hide(ev.state === 'parada' ? 0 : undefined);
      }
      if (ev.type === 'stopped') { globalShortcut.unregister(STOP_KEY); if (ev.reason && !open) setOpen(true); }
      if (ev.type === 'stopped') { models.claude = null; send({ type: 'models' }); }
      if (ev.type === 'ask') showAsk(ev.ask);
      if (ev.type === 'config') setOpen(true); // “edite o comando…”
      if (ev.type === 'stopped') closeAsk();
      send(ev);
      announce(ev);
      const cue = cues.next(ev); // sempre: é ele que acompanha o estado, mesmo com os toques desligados
      if (cue && cfg.sounds) { session.cued(); send({ type: 'cue', name: cue }); }
    },
  });
  if (!globalShortcut.register(STOP_KEY, () => session && session.stop())) send({ type: 'log', kind: 'aviso', text: 'O atalho Ctrl+Alt+P já está em uso por outro programa. Use os botões Interromper e Encerrar.' });
  messages.keep(m => !m.update); // volta quando a sessão acabar
  session.start({ mic: true });
}

const actions = {
  ready: () => ({ open, cfg: { sounds: cfg.sounds, engine: cfg.engine }, state: session ? session.state : 'parada', update: updateView() }),
  update: () => applyUpdate(),
  start: () => startSession(),
  engine: (name) => setEngine(name),
  stop: () => session && session.stop(),
  interrupt: () => session && session.interrupt(),
  mic: (on) => session && session.setMic(!!on),
  text: (t) => { setFocusable(false); if (session) session.say(String(t).slice(0, 8000)); },
  approve: async (id, choice, focused) => { if (focused) await giveBack(); if (session) session.answer(id, choice); send({ type: 'permissions' }); },
  focusApproval: () => focusApproval(),
  permissions: () => permissions.list,
  models: () => models.view(session?.active ? session.d.engine : cfg.engine),
  chooseModel: (change) => models.choose(change && { ...(typeof change.model === 'string' ? { model: change.model } : {}), ...(typeof change.effort === 'string' ? { effort: change.effort } : {}) }),
  resetModel: () => models.reset(),
  fast: (on) => models.setFast(!!on),
  refreshModels: () => refreshModels(),
  clearRuns: () => { try { models.clearRuns(); return { ok: true, text: 'Registro de execuções apagado.' }; } catch (e) { return { ok: false, text: 'Não consegui apagar o registro: ' + e.message }; } },
  revoke: (key) => revoke(() => permissions.revoke(key)),
  revokeAll: () => revoke(() => permissions.clear()),
  commands: () => commands.view(),
  editCommand: (id, change) => { setFocusable(false); return commands.edit(id, change && typeof change === 'object' ? change : {}); },
  forgetCommand: (id) => commands.forget(id),
  forgetCommands: () => commands.clear(),
  sounds: (on) => { cfg.sounds = !!on; saveCfg(); if (on && session) session.cued(); }, // ao ligar, a janela toca uma amostra
  open: (v) => setOpen(!!v),
  focus: () => setFocusable(true),
  speechSettings: (code) => shell.openExternal(code === 'microfone' ? 'ms-settings:privacy-microphone' : 'ms-settings:privacy-speech'),
  dragStart: () => { const p = screen.getCursorScreenPoint(), b = overlay.getBounds(); drag = { p, right: b.x + b.width, bottom: b.y + b.height }; },
  dragMove: () => {
    if (!drag) return;
    const p = screen.getCursorScreenPoint();
    cfg.x = drag.right + p.x - drag.p.x; cfg.y = drag.bottom + p.y - drag.p.y;
    layout();
  },
  dragEnd: () => { if (drag) { drag = null; saveCfg(); } },
  menu: () => Menu.buildFromTemplate([
    ...(updater.next ? [{ label: `Atualizar para a versão ${updater.next}`, enabled: !updating && !(session && session.active), click: applyUpdate }, { type: 'separator' }] : []),
    { label: 'IA (vale na próxima sessão)', submenu: Object.entries(ENGINES).map(([id, label]) => ({ label, type: 'radio', checked: cfg.engine === id, click: () => setEngine(id) })) },
    ...modelMenu(),
    { label: 'Modo rápido', type: 'checkbox', checked: !!cfg.fast, click: () => { const ev = { type: 'log', kind: 'acao', text: models.setFast(!cfg.fast).text }; send(ev); announce(ev); } },
    { label: `Comandos lembrados (${commands.size})…`, click: showCommands },
    { label: `Permissões liberadas (${permissions.size})…`, click: showConfig },
    { label: recipes.size ? `Apagar receitas guardadas (${recipes.size})` : 'Nenhuma receita guardada', enabled: recipes.size > 0, click: forgetRecipes },
    { type: 'separator' },
    { label: 'Fechar o 2M Listen', click: () => { if (session) session.stop(); app.quit(); } },
  ]).popup({ window: overlay }),
};

// ---------------------------------------------------------------- usado pelo main.js
// d: { cleanEnv(), findBin('claude' ou 'codex'), showMain(), hasMain(), closeMain(), isMain(webContents) }
function init(d) {
  deps = d;
  loadCfg();
  permissions = new Permissions(path.join(app.getPath('userData'), 'assistente-permissoes.json'));
  models = new Models({ cfg, save: saveCfg, runs: new Runs(path.join(app.getPath('userData'), 'assistente-execucoes.jsonl')), onChange: () => send({ type: 'models' }) });
  recipes = new Recipes(path.join(app.getPath('userData'), 'assistente-receitas.json'));
  commands = new Commands(path.join(app.getPath('userData'), 'assistente-comandos.json'), { recipes, onChange: () => send({ type: 'commands' }) }); // %APPDATA% é de cada usuário do Windows
  ipcMain.handle('assistant:do', (e, name, ...args) => {
    if (msgWin && e.sender === msgWin.webContents) return Object.hasOwn(messageActions, name) ? messageActions[name](...args) : null;
    if (askWin && e.sender === askWin.webContents) return Object.hasOwn(askActions, name) ? askActions[name](...args) : null;
    // só a janela do assistente manda aqui: é por onde passam as confirmações
    if (!overlay || overlay.isDestroyed() || e.sender !== overlay.webContents || !Object.hasOwn(actions, name)) return null;
    return actions[name](...args);
  });
  ipcMain.handle('assistant:getConfig', () => ({ enabled: cfg.enabled, model: cfg.model }));
  ipcMain.handle('assistant:setConfig', (e, c) => {
    if (!deps.isMain(e.sender)) return;
    cfg.enabled = !!c.enabled; cfg.model = ['sonnet', 'opus', 'haiku', ''].includes(c.model) ? c.model : 'sonnet';
    saveCfg(); setEnabled(cfg.enabled);
  });
  screen.on('display-metrics-changed', layout);
  screen.on('display-removed', layout);
  updater = new Updater({ root: ROOT, env: deps.cleanEnv(), onChange: onUpdate });
  setEnabled(cfg.enabled);
  updater.check();
  setInterval(() => { if (!updating) updater.check(); }, CHECK_EVERY);
}
function dispose() { if (session) session.stop(); if (overlay && !overlay.isDestroyed()) overlay.destroy(); overlay = null; cursor.dispose(); }
const visible = () => !!overlay && !overlay.isDestroyed();

module.exports = { init, dispose, visible, reveal };
