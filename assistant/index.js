// Assistente do computador: nada fica fixo na tela. O que ele diz aparece numa legenda temporária por cima dos programas; perguntas,
// só enquanto esperam resposta; a conversa e as configurações, pelo ícone perto do relógio, por atalho ou por voz. O app não pede confirmações.
// Aqui ficam as janelas e a ligação com o app; a conversa e as ações ficam em session.js.
const { app, BrowserWindow, ipcMain, globalShortcut, screen, shell, clipboard, Menu, powerMonitor, powerSaveBlocker, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Session } = require('./session');
const { Messages, fromEvent, live } = require('./messages');
const { choose, stay, over, has, grow, big } = require('./place');
const { createCursor, protect } = require('./cursor');
const { createDrawings } = require('./draw');
const { createSketch } = require('./sketch');
const { lifetime } = require('./marks');
const { createTray } = require('./tray');
const { Cues } = require('./cues');
const { Recipes } = require('./recipes');
const { Commands } = require('./commands');
const { Timings } = require('./timings');
const { Models } = require('./models');
const { Notes } = require('./notes');
const { Runs } = require('./runs');
const { Updater, Installed } = require('./update');
const { fetchModels } = require('./codex');
const { exact } = require('./quick');
const helper = require('./helper');
const { Remote } = require('./remote');
const { Settings, Log } = require('./remote-store');
const { Link } = require('./remote-link');
const { newPassword, showId, cleanName } = require('./remote-auth');
const { createWindows, area, screens } = require('./remote-windows');
const { PANEL, MIN, panelBounds, withDraft, applySettings, valid } = require('./panel');
const { TEXT_SIZES, captionCfg, stepSize, clean } = require('./settings');
const { Shortcuts } = require('./shortcuts');
const { execFile, spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
// L de Listen, O de opções, P de parar, D de desenhar. No teclado brasileiro, Ctrl+Alt é o AltGr: estas letras não escrevem nada com ele
const LISTEN_KEY = 'Control+Alt+L', PANEL_KEY = 'Control+Alt+O', STOP_KEY = 'Control+Alt+P', PEN_KEY = 'Control+Alt+D';
const ENGINES = { claude: 'Claude', codex: 'Codex' };
const MODELS = [['sonnet', 'Sonnet (mais rápido)'], ['opus', 'Opus (mais capaz)'], ['haiku', 'Haiku (mais leve)'], ['', 'Padrão da conta']];
const BACKGROUND = '#181b20'; // o fundo da janela principal, o mesmo de ui.css

let deps = null, overlay = null, session = null, cfg = null, open = false, passing = false, tray = null, notes = null;
let status = { state: 'parada' }; // o último estado que a sessão informou
const CFG_FILE = () => path.join(app.getPath('userData'), 'assistente.json');
function loadCfg() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CFG_FILE(), 'utf8')); } catch {}
  delete c.speak; // das versões que liam as respostas em voz alta
  delete c.x; delete c.y; // do botão flutuante, que não existe mais
  cfg = { enabled: true, engine: 'claude', model: 'sonnet', codexModel: '', codexEffort: '', codexCatalog: null, fast: true, sounds: true, context: true, textSize: 100, ...c };
  if (!Object.hasOwn(ENGINES, cfg.engine)) cfg.engine = 'claude';
  if (!TEXT_SIZES.includes(cfg.textSize)) cfg.textSize = 100;
  Object.assign(cfg, captionCfg(cfg)); // a legenda: o que faltar (versões anteriores) ou não valer volta ao padrão
  if (!Array.isArray(cfg.shortcuts)) cfg.shortcuts = []; // atalhos de voz; shortcuts.js confere cada um
  if (!valid(cfg.panel)) delete cfg.panel; // onde o painel estava da última vez
  delete cfg.codexModels; // lista antiga, sem os esforços: codexCatalog no lugar
  if (typeof cfg.tabs !== 'boolean') cfg.tabs = oldTabs();
}
// As abas dos navegadores ficavam ligadas como uma “permissão liberada”, em assistente-permissoes.json, que o app não usa mais.
// Quem as tinha ligado continua com elas ligadas; o arquivo antigo não é apagado nem gravado.
function oldTabs() {
  try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'assistente-permissoes.json'), 'utf8')).some(p => p?.key === 'contexto:abas'); } catch { return false; }
}
function saveCfg() {
  fs.mkdirSync(path.dirname(CFG_FILE()), { recursive: true });
  fs.writeFileSync(CFG_FILE(), JSON.stringify(cfg, null, 2), 'utf8');
}
const send = (ev) => { if (overlay && !overlay.isDestroyed()) overlay.webContents.send('assistant:event', ev); };
const active = () => !!(session && session.active);
const shown = (w) => !!w && !w.isDestroyed() && w.isVisible();

// ---------------------------------------------------------------- janelas
// Todas ficam por cima dos programas, sem tirar o foco deles, e fora das capturas: a IA vê o que está atrás.
function popup(title, size = { width: 320, height: 60 }, extra = {}) {
  const w = new BrowserWindow({
    ...size, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, show: false, focusable: false, title, ...extra,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setContentProtection(true);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', e => e.preventDefault());
  return w;
}
function put(w, bounds) {
  // com backgroundThrottling desligado, a janela que volta do mesmo tamanho com que sumiu engole os cliques; mudar o tamanho antes resolve (npm run telas confere)
  if (!w.isVisible()) w.setBounds({ ...bounds, height: bounds.height + 1 });
  w.setBounds(bounds);
  if (w.isVisible()) return;
  w.showInactive();
  w.moveTop(); // acima também dos programas que ficam sempre visíveis, e dos desenhos
  protect(w);
  w.setIgnoreMouseEvents(passing); // nesta ordem: ignorar o mouse antes de mostrar a faria sair nas capturas
}
function hide(w) { if (shown(w)) w.hide(); }
// focus: já trazer o teclado para ela (aberta por voz, não tira o foco do programa em uso)
function setFocusable(v, w = overlay, focus = v) {
  if (!w || w.isDestroyed()) return;
  w.setFocusable(v);
  w.setSkipTaskbar(!(w === overlay && mode === 'painel')); // só o painel aparece na barra de tarefas e no Alt+Tab
  if (focus) w.focus();
}

// A janela principal é o painel: ampla, retangular e redimensionável, com a conversa e as configurações; fica por cima de
// tudo só durante a sessão, quando é nela que estão Interromper e Encerrar.
let mode = '';
function shape(next) {
  if (!overlay || overlay.isDestroyed()) return;
  if (mode !== next) {
    mode = next;
    overlay.setResizable(true); overlay.setMaximizable(true);
    overlay.setMinimumSize(MIN.width, MIN.height);
    overlay.setSkipTaskbar(false);
  }
  overlay.setAlwaysOnTop(active(), 'screen-saver');
}
// o lugar do painel: o da última vez, se ainda couber num monitor; senão, no meio do monitor em uso
const panelPlace = (from = cfg.panel) => panelBounds(displayOf(here()).workArea, from, valid(from) ? screen.getDisplayMatching(from).workArea : null);
let rememberTimer = null;
function rememberPanel() {
  if (mode !== 'painel' || !open || !overlay || overlay.isMaximized()) return;
  clearTimeout(rememberTimer);
  rememberTimer = setTimeout(() => {
    if (mode !== 'painel' || !open || !overlay || overlay.isDestroyed() || overlay.isMaximized()) return;
    cfg.panel = overlay.getBounds();
    try { saveCfg(); } catch {} // é só o lugar da janela
  }, 500);
}

// A janela principal (overlay) só aparece com o painel aberto. O helper.cs recusa os cliques e as teclas da própria IA nela: as configurações são do usuário.

// Onde cada uma aparece (place.js): a legenda, ao lado do elemento de que fala; sem um, e as outras, onde tapam menos coisa, no monitor em que o
// mouse está quando a primeira surge. O lugar é escolhido quando a janela surge e fica: a pergunta não sai debaixo do mouse porque a legenda mudou.
// A legenda escolhe de novo a cada pedido, a cada mensagem e quando o assistente vai agir debaixo dela.
let spot = null;                       // o monitor delas
const places = {};                     // { ask, msg }: { id do monitor, place }
let view = null, looking = null;       // o que há na tela, visto agora há pouco: { id, at, map }; e o monitor que está sendo olhado
let attention = null, moveMsg = false; // onde o assistente agiu por último neste pedido; a legenda tem de escolher outro lugar
const LOOK_MS = 250, FRESH_MS = 500;
const displayOf = (id) => screen.getAllDisplays().find(d => d.id === id) || screen.getPrimaryDisplay();
function here() {
  if (!spot || ![overlay, msgWin, askWin].some(shown)) spot = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id;
  return displayOf(spot).id;
}
// Quanto conteúdo há em cada parte do monitor. Só durante a sessão (fora dela o app não olha a tela) e sem sair do computador; se demorar, vai sem.
function look(id) {
  if (looking === id) return;
  looking = id;
  const b = displayOf(id).bounds;
  desk('detail', screen.dipToScreenPoint({ x: b.x + Math.round(b.width / 2), y: b.y + Math.round(b.height / 2) }), LOOK_MS).then((r) => {
    if (looking !== id) return;
    looking = null;
    view = { id, at: Date.now(), map: r?.cells ? { cols: r.cols, rows: r.rows, cells: r.cells, bounds: b } : null };
    arrange();
  });
}
// { x, y (centro), w, h } em pixels reais → retângulo na tela, como o Electron conta
const toRect = (e) => screen.screenToDipRect(null, { x: Math.round(e.x - e.w / 2), y: Math.round(e.y - e.h / 2), width: Math.max(1, Math.round(e.w)), height: Math.max(1, Math.round(e.h)) });
const tooBig = (r) => big(r, screen.getDisplayMatching(r).workArea);
// o assistente vai agir aqui: a legenda sai de cima, a não ser que o usuário esteja com o mouse nela
function attend(e) {
  attention = toRect(e);
  if (tooBig(attention)) attention = toRect({ ...e, w: 120, h: 60 }); // um documento inteiro: vale o ponto do clique
  if (shown(msgWin) && over(msgWin.getBounds(), grow(attention, 4))) { moveMsg = true; arrange(); }
}
function arrange() {
  if (!overlay || overlay.isDestroyed()) return;
  const others = [], mouse = screen.getCursorScreenPoint(), target = messages.items.findLast(m => m.target)?.target;
  if (open) {
    // ao abrir, no lugar da última vez; depois, onde e do tamanho que o usuário deixar
    if (!shown(overlay) || mode !== 'painel') { shape('painel'); put(overlay, panelPlace()); }
    others.push(overlay.getBounds());
  } else hide(overlay);
  // nesta ordem: a pergunta não se mexe por causa da legenda
  for (const [name, w, size] of [['ask', askWin, ask && askSize], ['msg', msgWin, (messages.items.length || line) && msgSize]]) {
    if (!size || !w) { delete places[name]; hide(w); continue; }
    const msg = name === 'msg', now = places[name];
    if (msg && moveMsg && now && !target && shown(w) && has(w.getBounds(), mouse)) moveMsg = false; // o usuário está nela
    const again = msg && moveMsg, id = msg && target ? screen.getDisplayMatching(target).id : now && !again ? now.id : here();
    const area = displayOf(id).workArea, s = size;
    const drawn = msg ? drawings.at(id).filter(b => !big(b, area)) : []; // a legenda não tapa o que ela mesma está mostrando
    let r = now && now.id === id ? stay(now.place, s, area, [...others, ...drawn]) : null;
    if (!r || again) {
      if (active() && !(view?.id === id && Date.now() - view.at < FRESH_MS)) { // olha a tela e volta aqui; até lá, fica onde está
        look(id);
        if (r) put(w, r);
        if (shown(w)) others.push(w.getBounds());
        continue;
      }
      const row = msg && caption().captionPlace !== 'auto' ? caption().captionPlace : ''; // a pessoa escolheu a legenda sempre embaixo ou em cima
      const o = { target: msg && target, attention, mouse, map: view?.id === id ? view.map : null, row }, free = drawn.length ? choose(s, area, { ...o, others: [...others, ...drawn] }) : null;
      const best = free && free.rect.height >= s.height ? free : choose(s, area, { ...o, others });
      if (msg) moveMsg = false;
      if (msg && messages.items.length > 1 && (!best || best.rect.height < s.height)) return messages.dropOldest(); // a página mede de novo
      if (!best) { delete places[name]; hide(w); continue; }
      places[name] = { id, place: best.place }; r = best.rect;
    }
    put(w, r); others.push(r);
  }
}

// ---------------------------------------------------------------- painel: conversa e configurações
let closedAt = 0;
// focus: o usuário foi até ele (ícone ou atalho). Aberto por voz, não tira o foco do programa em uso.
// Fecha pelo ✕, por Esc, pelo atalho ou por voz; clicar fora não fecha mais (a página cuida das alterações não salvas).
function setOpen(v, { focus = false, talk = false, at = '', command = '' } = {}) {
  if (!v && !open) return;
  const was = open;
  open = v;
  if (!v) { closedAt = Date.now(); setFocusable(false); }
  send({ type: 'open', open });
  if (v) send({ type: 'config', on: !talk, at, command, focus, again: was && !talk && !at && !command }); // again: já aberta, só vem para a frente
  arrange();
  if (v) { overlay.moveTop(); setFocusable(true, overlay, focus); } // focável mesmo sem o foco: dá para clicar e usar o teclado nele
}
// Ctrl+Alt+O: o mesmo que o ícone. Segurado, o Windows repete o atalho: só o primeiro toque vale, para a janela não abrir e fechar sem parar.
const PANEL_VK = 0x4F; // a tecla O
let held = false;
function panelKey() {
  if (held) return;
  held = true; released();
  goTo();
}
async function released() {
  while (active()) { // fora da sessão não há como saber se a tecla foi solta: o próximo toque já vale
    await new Promise(r => setTimeout(r, 60));
    const r = await desk('held', { vk: PANEL_VK });
    if (r && !r.down) break;
  }
  held = false;
}
// o ícone: leva à pergunta que espera resposta; sem ela, abre e fecha as configurações
async function goTo() {
  if (!overlay || overlay.isDestroyed()) return setEnabled(true);
  if (ask && askWin) { setFocusable(true, askWin); return askWin.webContents.send('assistant:event', { focus: true }); }
  if (open && overlay.isFocused()) return setOpen(false);
  setOpen(true, { focus: true });
}
// Ctrl+Alt+L: começa a ouvir; com a sessão ativa, liga e desliga o microfone
function listen() {
  if (!active()) return startSession();
  const on = !session.mic;
  session.setMic(on);
  if (!on) messages.add({ kind: 'aviso', text: 'Microfone desligado. Ctrl+Alt+L liga de novo.', ms: 5000 });
}

// o auxiliar da sessão, para o que a janela precisa saber da tela; sem resposta em ms, segue sem ela
const desk = (op, args, ms = 700) => Promise.race([Promise.resolve().then(() => session.desk.call(op, args)), new Promise(r => setTimeout(r, ms))]).catch(() => null);

// Sem o processo que a desenha, a janela fica transparente e os toques param. Recarregar resolve.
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
  if (!overlay || overlay.isDestroyed()) setEnabled(true);
  if (overlay.webContents.isCrashed()) { falls = []; overlay.webContents.reload(); }
  setOpen(true, { focus: true });
}

function createOverlay() {
  if (overlay && !overlay.isDestroyed()) return;
  // opaca: o Windows não deixa redimensionar uma janela transparente, e o painel é redimensionável
  overlay = popup('2M Listen', PANEL, { transparent: false, backgroundColor: BACKGROUND });
  mode = '';
  overlay.webContents.on('render-process-gone', () => { if (session) session.stop('A interface do assistente parou.'); setOpen(false); recover(); });
  // fechado, não fica com o foco; aberto, continua focável até ser fechado
  overlay.on('blur', () => { if (!open) setFocusable(false); });
  overlay.on('resized', rememberPanel);
  overlay.on('moved', rememberPanel);
  overlay.on('closed', () => { if (session) session.stop(); overlay = null; });
  overlay.loadFile(path.join(__dirname, 'index.html'));
  // da primeira vez, a apresentação; depois, só um lembrete que some
  overlay.once('ready-to-show', () => {
    if (!cfg.seen) { cfg.seen = true; saveCfg(); return setOpen(true, { focus: true, talk: true }); }
    messages.add({ kind: 'aviso', text: 'O 2M Listen está perto do relógio. Ctrl+Alt+L começa a ouvir; Ctrl+Alt+O abre as configurações.', ms: 9000 });
  });
}

// ---------------------------------------------------------------- legenda
// Janela à parte, do tamanho exato do texto: o que está em volta continua clicável.
let msgWin = null, msgSize = null, msgTimer = null, msgHover = false;
let line = null, lineTimer = null, partial = '', request = ''; // a linha do que está sendo ouvido ou feito agora
const TICK = 250;
const messages = new Messages(syncMessages, { pace: () => (cfg ? cfg.captionTime : 1) });
// Como a legenda aparece (settings.js: tamanho, tempo, lugar e contraste). Enquanto o exemplo pedido nas configurações está na tela, vale o
// rascunho dele, sem gravar nada; quando ele sai, volta o que está salvo.
let sample = null; // { id da mensagem de exemplo, style }
const caption = () => (sample && messages.items.some(m => m.id === sample.id) ? sample.style : captionCfg(cfg));
const captionLook = () => { const c = caption(); return { size: c.captionSize, contrast: c.captionContrast }; };
function syncMessages() {
  if (sample && !messages.items.some(m => m.id === sample.id)) { sample = null; restyle(); }
  if (!messages.items.length) { clearInterval(msgTimer); msgTimer = null; msgHover = false; }
  else if (!msgTimer) msgTimer = setInterval(tickMessages, TICK);
  if (messages.items.length || line) { if (!msgWin) createMessages(); } else { msgSize = null; arrange(); }
  sendMessages();
}
const sendMessages = () => { if (msgWin) msgWin.webContents.send('assistant:event', { items: messages.items.map(({ id, kind, text, update, speech, offer }) => ({ id, kind, text, update, speech, offer })), line, style: captionLook() }); };
// o tamanho ou o lugar da legenda mudou: ela e a janelinha medem de novo e a legenda escolhe outro lugar
function restyle() { delete places.msg; moveMsg = true; sendMessages(); sendAsk(); arrange(); }
function saveCaptions(c) {
  Object.assign(cfg, captionCfg({ ...captionCfg(cfg), ...c }));
  saveCfg(); restyle(); send({ type: 'settings' });
}
// “aumente a legenda”, “tire as mensagens da legenda” (atalhos de voz, shortcuts.js)
function captionCommand(ev) {
  if (ev.clear) return messages.clear();
  const next = stepSize(cfg.captionSize, ev.step), same = next === cfg.captionSize;
  if (!same) try { saveCaptions({ captionSize: next }); } catch (e) { return say({ kind: 'erro', text: 'Não consegui salvar o tamanho da legenda: ' + e.message, ms: 8000 }); }
  say({ kind: 'aviso', text: same ? `A legenda já está no ${ev.step > 0 ? 'maior' : 'menor'} tamanho (${next}%).` : `Legenda em ${next}%.`, ms: 4000 });
}
function setLine() {
  const next = live({ ...status, partial, request });
  clearTimeout(lineTimer);
  if (JSON.stringify(next) === JSON.stringify(line)) return;
  const show = () => { line = next; syncMessages(); };
  if (next?.stop && !line) lineTimer = setTimeout(show, 350); else show(); // o que termina num instante (o volume) não pisca na tela
}
function createMessages() {
  const w = msgWin = popup('Mensagem do assistente');
  w.webContents.on('render-process-gone', () => { if (msgWin === w) msgWin = msgSize = null; w.destroy(); });
  w.on('closed', () => { if (msgWin === w) msgWin = msgSize = null; });
  w.loadFile(path.join(__dirname, 'messages.html'));
}
function tickMessages() {
  if (msgHover && msgWin) {
    const p = screen.getCursorScreenPoint(), b = msgWin.getBounds();
    if (p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height) return;
    msgHover = false;
  }
  messages.tick(TICK);
}
let round = 0; // muda quando o que foi dito antes deixa de valer
const LOCATE_MS = 1000;
function announce(ev) {
  if (ev.type === 'offerOver') { round++; erase(); return messages.keep(m => !m.offer); } // o que está na tela é o que o “sim” aceita
  if (ev.type === 'log' && ev.kind === 'usuario') { sketch.asked(); round++; erase(); attention = null; moveMsg = true; return messages.clear(); } // pedido novo: o que foi dito antes já passou
  if (ev.type === 'stopped') { sketch.finish(); round++; erase(); attention = null; messages.clear(); }
  const m = fromEvent(ev);
  if (m && (ev.about || ev.marks)) pointAt(m, ev.about, ev.marks); else if (m) say(m);
  if (ev.type === 'stopped') showUpdate();
}
function say(m) { moveMsg = true; view = null; messages.add(m); }
// A mensagem fala de um elemento: confere onde ele está antes de mostrá-la, para ela já surgir ao lado dele. Se não achar, aparece como as outras.
// marks: o que desenhar na tela (marks.js), [{ shape, about }]. O que não for achado não é desenhado; a legenda fica ao lado do primeiro.
async function pointAt(m, about, marks = []) {
  let clean = wipes;
  const mine = round, late = new Promise(r => setTimeout(r, Math.min(3000, LOCATE_MS + 500 * marks.length)));
  let list = null;
  const read = () => list = list || session.list(600), spots = new Map(); // uma leitura da tela serve para todos
  for (const a of [about, ...marks.map(x => x.about)]) if (a && !spots.has(a)) spots.set(a, Promise.race([session.locate(a, read), late]).catch(() => null));
  for (const [a, p] of spots) spots.set(a, await p);
  if (mine !== round) return;
  if (clean === wipes) { erase(); clean = wipes; } // o desenho da mensagem anterior dá lugar ao desta
  const found = marks.filter(x => spots.get(x.about)), first = about || found[0]?.about;
  let target = spots.get(first) && toRect(spots.get(first)), drawn = false;
  if (found.length && clean === wipes) { // se ele já agiu enquanto isso, a tela é outra
    const areas = await drawings.show(found.map(({ shape, about: a }) => ({ shape, parts: (spots.get(a).parts || [spots.get(a)]).map(toRect), strokes: a.strokes?.map(s => s.map(p => screen.screenToDipPoint(p))) })), { look: contents }).catch((e) => { console.error('desenho na tela:', e.message); return []; });
    if (mine !== round) return erase();
    drawn = areas.some(Boolean);
    for (const w of [msgWin, askWin, overlay]) if (shown(w)) w.moveTop(); // o que se lê e se clica fica por cima
    const i = found.findIndex(x => x.about === first);
    if (areas[i] && areas[i].shape !== 'seta') target = areas[i].bounds; // ao lado do desenho, e não em cima dele
    if (drawn) keepDrawn(lifetime(m.ms), found.map(x => [x.about, spots.get(x.about)]));
  }
  say({ ...m, ...(target && !tooBig(target) ? { target } : {}), ...(drawn ? { drawn } : {}) });
}

// ---------------------------------------------------------------- desenhos na tela
// Somem com o tempo, no próximo pedido, quando o assistente age ou quando o que eles mostram sai do lugar (rolou a página, trocou de janela):
// um círculo em volta da coisa errada é pior que nenhum.
const drawings = createDrawings({ popup });
const WATCH_MS = 1000;
let drawnFor = null, wipes = 0;
function erase() { drawnFor = null; wipes++; if (drawings.on) { drawings.clear(); arrange(); } }
const contents = async (d) => {
  const b = d.bounds, r = await desk('detail', screen.dipToScreenPoint({ x: b.x + Math.round(b.width / 2), y: b.y + Math.round(b.height / 2) }), LOOK_MS);
  return r?.cells ? { cols: r.cols, rows: r.rows, cells: r.cells, bounds: b } : null;
};
async function keepDrawn(ms, spots) {
  const mine = drawnFor = {}, end = Date.now() + ms;
  for (let missing = 0; drawnFor === mine;) {
    await new Promise(r => setTimeout(r, Math.min(WATCH_MS, Math.max(0, end - Date.now()))));
    if (drawnFor !== mine) return;
    if (Date.now() >= end || !active()) return erase();
    if (session.state === 'trabalhando') continue; // não disputa o auxiliar com a tarefa; se ele agir, o desenho sai (acted)
    let list = null, moved = false, gone = false;
    const read = () => list = list || session.list(600);
    for (const [about, was] of spots) {
      const now = await session.locate(about, read);
      if (!now) gone = true; else if (Math.abs(now.x - was.x) > 4 || Math.abs(now.y - was.y) > 4) moved = true;
    }
    missing = gone ? missing + 1 : 0; // uma vez só pode ser o programa que demorou a responder
    if (drawnFor === mine && (moved || missing > 1)) return erase();
  }
}
// ---------------------------------------------------------------- caneta do usuário (sketch.js)
const sketch = createSketch({ popup, onChange: () => tray?.show(status, !!ask, remote?.controlled) });
function pen() {
  // a janela da caneta fica na frente de tudo: os cliques do assistente cairiam nela
  if (!sketch.on && session?.state === 'trabalhando') return messages.add({ kind: 'aviso', text: 'Espere a tarefa terminar, ou interrompa, para desenhar na tela.', ms: 6000 });
  if (!sketch.on) { setOpen(false); erase(); }
  return sketch.toggle();
}
const openNote = (title, text) => notes.show(title, text);
// a legenda só pode isto
const messageActions = {
  ready: () => sendMessages(),
  size: (w, h) => { if (w > 0 && h > 0) { msgSize = { width: Math.ceil(w), height: Math.ceil(h) }; arrange(); } },
  hover: () => { msgHover = true; },
  dismiss: (id) => { const m = messages.items.find(x => x.id === id); if (session && m?.offer) session.decline(); if (m?.drawn) erase(); messages.dismiss(id); },
  accept: (id) => { if (session?.offer?.open && messages.items.some(m => m.id === id && m.offer)) session.say('sim'); },
  interrupt: () => session && session.interrupt(),
  note: async (id) => {
    const m = messages.items.find(x => x.id === id);
    if (!m) return;
    messages.dismiss(id);
    try { await openNote('Resposta do assistente', m.text); } catch (e) { messages.add({ kind: 'erro', text: 'Não consegui abrir o Bloco de Notas: ' + e.message, ms: 8000 }); }
  },
  speechSettings: (id) => { const m = messages.items.find(x => x.id === id); if (m?.speech) { actions.speechSettings(m.speech); messages.dismiss(id); } },
  update: () => applyUpdate(),
};

// ---------------------------------------------------------------- versão nova (update.js)
const CHECK_EVERY = 30 * 60000, SNOOZE = 4 * 3600000;
let updater = null, snoozed = 0, updating = false;
const updateView = () => ({ version: updater.next, running: updater.running, updating, remote: remote.active });
function onUpdate() {
  send({ type: 'update', ...updateView() });
  messages.keep(m => !m.update || m.update === updater.next); // saiu outra ainda mais nova
  showUpdate();
}
// O aviso passa pela tela e volta em 4 horas; no painel e no menu do ícone ele continua. Durante a sessão, espera: atualizar a encerraria.
function showUpdate() {
  if (!updater?.next || updating || open || !visible() || active() || remote.active || Date.now() < snoozed || messages.items.some(m => m.update)) return;
  snoozed = Date.now() + SNOOZE;
  messages.add({ kind: 'aviso', text: `O 2M Listen precisa ser atualizado: a versão ${updater.next} está disponível (você usa a ${updater.running}).`, ms: 30000, update: updater.next });
}
async function applyUpdate() {
  if (updating || !updater.next || active() || remote.active) return;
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
  if (typeof install === 'function') return install(); // o app instalado: o instalador fecha e abre de novo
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
const sendAsk = () => { if (askWin) askWin.webContents.send('assistant:event', { ask, style: captionLook() }); }; // do tamanho e do contraste da legenda
function showAsk(a) {
  ask = a;
  if (!a) { askSize = null; sendAsk(); hide(askWin); setFocusable(false, askWin); return arrange(); } // escondida antes de o pedido seguir: o foco volta para o programa em uso, que é o que o assistente vai ler
  if (askWin) return sendAsk();
  const w = askWin = popup('O que você quis dizer?');
  // sem a janelinha não há como responder a ela: vale como cancelar
  w.webContents.on('render-process-gone', () => { const id = ask && ask.id; closeAsk(); if (session && id) session.answerAsk(id, null); });
  w.on('blur', () => { if (askWin === w) setFocusable(false, w); });
  w.on('closed', () => { if (askWin === w) askWin = null; });
  w.loadFile(path.join(__dirname, 'ask.html'));
}
function closeAsk() { const w = askWin; ask = askSize = askWin = null; if (w && !w.isDestroyed()) w.destroy(); }
// responde só à pergunta que está na tela
const askActions = {
  ready: () => sendAsk(),
  size: (w, h) => { if (ask && w > 0 && h > 0) { askSize = { width: Math.ceil(w), height: Math.ceil(h) }; arrange(); } },
  focus: () => setFocusable(true, askWin),
  typing: (id) => session && session.touchAsk(id),
  answer: (id, c) => session && session.answerAsk(id, c && { option: Number.isInteger(c.option) ? c.option : -1, text: typeof c.text === 'string' ? c.text : '' }),
};

// ---------------------------------------------------------------- cursor do assistente
const cursor = createCursor({ home: () => screen.getCursorScreenPoint() });
const handle = (w) => (w && !w.isDestroyed() ? Number(w.getNativeWindowHandle().readBigUInt64LE()) : 0);
// alguma janela do assistente está por cima de um destes pontos (em pixels reais)?
const covers = (points) => onWindows(points.map(p => screen.screenToDipPoint({ x: Math.round(p.x), y: Math.round(p.y) })));
const onWindows = (points) => [overlay, msgWin, askWin].some((w) => {
  if (!w || w.isDestroyed() || !w.isVisible()) return false;
  const b = w.getBounds();
  return points.some(p => p.x >= b.x - 2 && p.x <= b.x + b.width + 2 && p.y >= b.y - 2 && p.y <= b.y + b.height + 2);
});

const keyName = (key) => key.replace('Control', 'Ctrl');
function setEnabled(on) {
  if (!on) return dispose();
  createOverlay();
  tray = tray || createTray({ onClick: () => { if (Date.now() - closedAt > 300) goTo(); }, menu: buildMenu }); // o clique no ícone já fechou o painel, por tirar o foco dele
  // registrado: outro programa pode já usar o atalho
  const taken = [[LISTEN_KEY, listen], [PANEL_KEY, panelKey], [PEN_KEY, pen]].filter(([key, run]) => !globalShortcut.isRegistered(key) && !globalShortcut.register(key, () => run())).map(([key]) => keyName(key));
  if (taken.length) messages.add({ kind: 'aviso', text: `${taken.join(' e ')}: já em uso por outro programa. Use o ícone do 2M Listen, perto do relógio.`, ms: 12000 });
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
let recipes = null, models = null, commands = null, shortcuts = null;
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
const showConfig = () => setOpen(true, { focus: true });
const showAt = (at) => () => setOpen(true, { focus: true, at });
// no Codex a escolha é de modelo e esforço, e vale já no próximo pedido (models.js)
function modelMenu() {
  if (cfg.engine !== 'codex') return [{ label: 'Modelo do Claude (vale na próxima sessão)', submenu: MODELS.map(([model, label]) => ({ label, type: 'radio', checked: cfg.model === model, click: () => { cfg.model = model; saveCfg(); send({ type: 'models' }); } })) }];
  const v = models.view('codex'), pick = (change) => () => { const r = models.choose(change), ev = { type: 'log', kind: r.ok ? 'acao' : 'erro', text: r.text }; send(ev); announce(ev); };
  const radio = (label, on, change) => ({ label, type: 'radio', checked: on, click: pick(change) });
  return [
    { label: 'Modelo do Codex (vale no próximo pedido)', submenu: [radio(`${cfg.fast ? 'Automático' : 'Padrão'} (${v.standard.model})`, !v.choice.model, { model: '' }), ...v.models.map(m => radio(m.label, v.choice.model === m.id, { model: m.id }))] },
    { label: 'Esforço de raciocínio (vale no próximo pedido)', submenu: [radio(`Padrão (${v.standard.effort})`, !v.choice.effort, { effort: '' }), ...v.efforts.map(e => radio(e.label, v.choice.effort === e.id, { effort: e.id }))] },
    { label: 'Modelo, esforço e diagnóstico…', click: showAt('mdl-title') },
  ];
}
// a conexão direto no menu; o que precisa ser digitado abre o painel já no campo
function remoteMenu() {
  const s = remote.settings, say = (r) => { const ev = { type: 'log', kind: r.ok ? 'acao' : 'erro', text: r.text }; send(ev); announce(ev); };
  const toggle = (name) => async () => { const r = await remoteSet(name, !s[name]); if (r) say(r); send({ type: 'remote' }); };
  if (!s.server) return [{ label: 'Colocar o código de ativação…', click: showAt('rem-code-form') }];
  return [
    { label: 'Conectar a outro computador…', enabled: s.on && !remote.active, click: showAt('rem-dial') },
    ...(s.on && s.id ? [{ label: `Copiar o ID deste computador: ${showId(s.id)}`, click: async () => { const id = showId(s.id); try { await clipboard.writeText(id); say({ ok: true, text: `ID ${id} copiado. Passe-o a quem vai controlar este computador.` }); } catch { say({ ok: false, text: `Não consegui copiar. O ID é ${id}.` }); } } }] : []),
    { type: 'separator' },
    { label: 'Ligado', type: 'checkbox', checked: s.on, click: toggle('on') },
    { label: 'Permitir que controlem este computador', type: 'checkbox', checked: s.allow, enabled: s.on, click: toggle('allow') },
    { type: 'separator' },
    { label: 'Senha, nome e registro de conexões…', click: showAt('remoto') },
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

// ---------------------------------------------------------------- acesso remoto (remote.js)
// Nunca junto com a sessão de voz: a IA mexeria no computador do outro pela janela dele, ou estaria com o mouse na hora de aceitar um pedido.
const remoteWindows = createWindows({ popup });
let remote = null, accesses = null, stopKey = false, awake = null;
function createRemote() {
  const dir = app.getPath('userData');
  accesses = new Log(path.join(dir, 'assistente-acessos.jsonl'));
  remote = new Remote({
    settings: new Settings(path.join(dir, 'assistente-remoto.json'), { seal: (t) => safeStorage.encryptString(t).toString('base64'), open: (t) => safeStorage.decryptString(Buffer.from(t, 'base64')), name: os.hostname() }),
    log: accesses, pid: process.pid, windows: remoteWindows, area, screens,
    makeLink: (server, key, on) => new Link({ ...server, key, ...on }),
    startInput: async (onExit) => helper.start(await helper.build(path.join(dir, 'assistente-bin')), 'desktop', { onExit }),
    busy: active, endVoice: () => session.stop('Sessão encerrada: alguém entrou neste computador pelo acesso remoto.'),
    tell: (kind, text) => { const ev = { type: 'log', kind, text }; send(ev); announce(ev); },
    awake: (on) => { if (awake !== null) powerSaveBlocker.stop(awake); awake = on ? powerSaveBlocker.start('prevent-display-sleep') : null; }, // com a tela apagada não há o que mostrar
    change: onRemote,
  });
  for (const [ev, on] of [['lock-screen', true], ['unlock-screen', false]]) powerMonitor.on(ev, () => remote.locked(on));
  for (const ev of ['display-metrics-changed', 'display-removed', 'display-added']) screen.on(ev, () => remote.screensChanged());
  remote.start();
}
function onRemote() {
  if (remote.controlled !== stopKey) {
    stopKey = remote.controlled; // o mesmo atalho que encerra a sessão de voz; quem controla de longe não consegue usá-lo (helper.cs)
    if (stopKey) globalShortcut.register(STOP_KEY, () => remote.end('aqui')); else globalShortcut.unregister(STOP_KEY);
  }
  send({ type: 'remote' });
  if (updater) send({ type: 'update', ...updateView() });
  tray?.show(status, !!ask, remote.controlled);
}
// abrir com o Windows: sem isso, depois de reiniciar, a senha de acesso não assistido não adianta
const startup = () => ({ path: process.execPath, args: app.isPackaged ? [] : [`"${ROOT}"`] });
const remoteView = () => {
  const s = remote.settings;
  return { on: s.on, allow: s.allow, server: s.server ? new URL(s.server.url).host : '', state: remote.state, note: remote.note, id: showId(s.id), name: s.name, password: !!s.password, locked: s.locked(),
    startup: app.getLoginItemSettings(startup()).openAtLogin, active: remote.active, log: accesses.list(30).map(r => ({ ...r, id: showId(r.id), nome: cleanName(r.nome) })) };
};
// Só o painel e o menu chegam aqui. Com alguém controlando, o que aumenta o acesso espera; desligar vale sempre.
async function remoteSet(name, value) {
  const s = remote.settings, off = value === false || name === 'removePassword';
  if (remote.controlled && !off) return { ok: false, text: 'Encerre o acesso remoto antes de mudar isto.' };
  try {
    if (name === 'on') return remote.setOn(!!value);
    if (name === 'allow') { remote.setAllow(!!value); return { ok: true, text: value ? 'Este computador pode ser controlado por quem você aceitar.' : 'Ninguém pode mais controlar este computador.' }; }
    if (name === 'code') return remote.activate(value);
    if (name === 'name') { const n = cleanName(value); if (n && n !== s.name) { s.name = n; s.save(); } return null; }
    if (name === 'startup') { app.setLoginItemSettings({ ...startup(), openAtLogin: !!value }); return null; }
    if (name === 'password') return await s.setPassword(String(value)) ? { ok: true, text: 'Senha guardada. Anote-a: ela não aparece de novo.' } : { ok: false, text: 'Use uma senha com pelo menos 10 caracteres.' };
    if (name === 'removePassword') { s.removePassword(); return { ok: true, text: 'Senha removida. Agora só entra quem alguém aceitar na hora.' }; }
  } catch (e) { return { ok: false, text: 'Não consegui guardar: ' + e.message }; }
  return null;
}

// ---------------------------------------------------------------- sessão
function startSession() {
  if (active()) return;
  if (remote.active) return messages.add({ kind: 'aviso', text: 'Encerre o acesso remoto para usar o assistente de voz.', ms: 6000 });
  setOpen(false); partial = request = '';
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
        if (!want) for (const w of [msgWin, askWin, overlay]) if (shown(w)) w.moveTop(); // clicar numa janela “sempre visível” a põe por cima do botão Interromper
        const on = want && covers(points);
        if (passing === on) return;
        passing = on;
        for (const w of [overlay, msgWin, askWin]) if (shown(w)) w.setIgnoreMouseEvents(on);
      },
      userAt: () => { const p = screen.getCursorScreenPoint(); return onWindows([p]) ? `${p.x},${p.y}` : ''; },
      attend,
      acted: () => { erase(); if (sketch.on || sketch.drawn) sketch.clear(); },
      owns: (hwnd) => handle(msgWin) === hwnd || handle(askWin) === hwnd || cursor.owns(hwnd) || drawings.owns(hwnd) || sketch.owns(hwnd),
    },
    context: () => cfg.context,
    tabs: () => !!cfg.tabs,
    drawn: () => sketch.take(),
    hasDrawn: () => sketch.drawn || sketch.on,
    cursor,
    notepad: openNote,
    panelOpen: () => open,
    resolve,
    recipes,
    commands,
    shortcuts,
    timings: new Timings(path.join(app.getPath('userData'), 'assistente-tempos.jsonl')),
    emit: (ev) => {
      if (ev.type === 'status') {
        status = ev;
        if (ev.state !== 'trabalhando') cursor.hide(ev.state === 'parada' ? 0 : undefined);
      }
      if (ev.type === 'partial') partial = ev.text;
      if (ev.type === 'log' && ev.kind === 'usuario') request = ev.text;
      if (ev.type === 'stopped') { globalShortcut.unregister(STOP_KEY); models.claude = null; partial = ''; send({ type: 'models' }); closeAsk(); }
      if (ev.type === 'ask') showAsk(ev.ask);
      if (ev.type === 'sketch') { if (!ev.on) sketch.clear(); else if (!sketch.on) pen(); return; } // “quero desenhar na tela”, “apague o desenho”
      if (ev.type === 'config') return setOpen(!ev.close, { talk: ev.talk, command: ev.command }); // “abra as configurações”, “edite o comando…”
      if (ev.type === 'captions') return captionCommand(ev); // atalho de voz: “aumente a legenda”
      send(ev);
      announce(ev);
      if (['status', 'partial', 'log', 'stopped'].includes(ev.type)) setLine();
      if (ev.type === 'status') { if (open) shape('painel'); arrange(); } // o painel fica por cima só durante a sessão
      tray?.show(status, !!ask, remote.controlled);
      const cue = cues.next(ev); // sempre: é ele que acompanha o estado, mesmo com os toques desligados
      if (cue === 'pronto') messages.add({ kind: 'aviso', text: 'Pode falar. Ctrl+Alt+P encerra.', ms: 4000 });
      if (cue && cfg.sounds) { session.cued(); send({ type: 'cue', name: cue }); }
    },
  });
  if (!globalShortcut.register(STOP_KEY, () => session && session.stop())) { const ev = { type: 'log', kind: 'aviso', text: 'O atalho Ctrl+Alt+P já está em uso por outro programa. Para encerrar, use o ícone perto do relógio.' }; send(ev); announce(ev); }
  messages.keep(m => !m.update); // volta quando a sessão acabar
  session.start({ mic: true });
}

const actions = {
  ready: () => ({ open, status, keys: [[LISTEN_KEY, 'começar a ouvir; na sessão, ligar e desligar o microfone'], [PANEL_KEY, 'ir para a pergunta na tela ou abrir e fechar as configurações'], [PEN_KEY, 'ligar e desligar a caneta, para desenhar à mão sobre a tela'], [STOP_KEY, 'encerrar a sessão, em qualquer programa']].map(([key, what]) => [keyName(key), what, key === STOP_KEY || globalShortcut.isRegistered(key)]), cfg: { sounds: cfg.sounds, engine: cfg.engine, textSize: cfg.textSize }, settings: savedSettings(), claudeModels: MODELS, state: session ? session.state : 'parada', update: updateView() }),
  update: () => applyUpdate(),
  start: () => startSession(),
  engine: (name) => setEngine(name),
  stop: () => session && session.stop(),
  interrupt: () => session && session.interrupt(),
  mic: (on) => session && session.setMic(!!on),
  text: (t) => { setOpen(false); if (session) session.say(String(t).slice(0, 8000)); },
  context: () => ({ on: cfg.context, tabs: !!cfg.tabs, sent: session?.shared || '' }),
  setContext: (on) => { cfg.context = !!on; saveCfg(); },
  setTabs: (on) => { cfg.tabs = !!on; saveCfg(); },
  pen: () => pen(),
  // draft: as escolhas ainda não salvas da página; vêm junto, em preview, as opções como ficariam com elas
  models: (draft) => {
    const engine = session?.active ? session.d.engine : cfg.engine, v = models.view(engine);
    return draft && typeof draft === 'object' ? { ...v, preview: withDraft(cfg, draft, () => models.view(draft.engine === 'codex' || draft.engine === 'claude' ? draft.engine : engine)) } : v;
  },
  chooseModel: (change) => models.choose(change && { ...(typeof change.model === 'string' ? { model: change.model } : {}), ...(typeof change.effort === 'string' ? { effort: change.effort } : {}) }),
  resetModel: () => models.reset(),
  fast: (on) => models.setFast(!!on),
  refreshModels: () => refreshModels(),
  clearRuns: () => { try { models.clearRuns(); return { ok: true, text: 'Registro de execuções apagado.' }; } catch (e) { return { ok: false, text: 'Não consegui apagar o registro: ' + e.message }; } },
  remote: () => remoteView(),
  remoteSet: (name, value) => remoteSet(name, value),
  remotePassword: () => newPassword(),
  remoteDial: async (id, password) => { const r = await remote.dial(id, String(password || '')); if (r.ok) setOpen(false); return r; },
  remoteEnd: () => remote.end('aqui'),
  clearAccesses: () => { try { accesses.clear(); send({ type: 'remote' }); return { ok: true, text: 'Registro de conexões apagado.' }; } catch (e) { return { ok: false, text: 'Não consegui apagar o registro: ' + e.message }; } },
  commands: () => commands.view(),
  editCommand: (id, change) => commands.edit(id, change && typeof change === 'object' ? change : {}),
  forgetCommand: (id) => commands.forget(id),
  forgetCommands: () => commands.clear(),
  // atalhos de voz (shortcuts.js): agem na hora, como os comandos lembrados
  shortcuts: () => shortcuts.view(),
  addShortcut: (frase, acao) => shortcuts.add(String(frase ?? ''), String(acao ?? '')),
  editShortcut: (id, frase, acao) => shortcuts.edit(String(id ?? ''), String(frase ?? ''), String(acao ?? '')),
  removeShortcut: (id) => shortcuts.remove(String(id ?? '')),
  clearShortcuts: () => shortcuts.clear(),
  // a legenda como ficaria com o rascunho, numa mensagem de exemplo na tela; nada é gravado
  captionSample: (draft) => {
    const style = captionCfg({ ...captionCfg(cfg), ...clean(draft) });
    messages.keep(m => m.id !== sample?.id);
    sample = { id: messages.rid + 1, style };
    say({ kind: 'resposta', text: 'Exemplo de legenda: as respostas do assistente aparecem assim, por cima dos programas.', ms: 6000, pace: style.captionTime || 1 }); // “até dispensar” no exemplo: some no tempo normal
    restyle();
    return { ok: true, text: style.captionTime ? 'Exemplo na tela, com as escolhas ainda não salvas.' : 'Exemplo na tela, com as escolhas ainda não salvas. Ele some sozinho; as respostas de verdade vão ficar até você dispensar.' };
  },
  sounds: (on) => { cfg.sounds = !!on; saveCfg(); if (on && session) session.cued(); }, // ao ligar, a janela toca uma amostra
  open: (v) => setOpen(!!v),
  focus: () => setFocusable(true),
  speechSettings: (code) => shell.openExternal(code === 'microfone' ? 'ms-settings:privacy-microphone' : 'ms-settings:privacy-speech'),
  menu: () => buildMenu().popup({ window: overlay }),
  // ---- o painel em módulos (ui.js): as preferências com Salvar e Cancelar, e o que cada módulo mostra
  settings: () => savedSettings(),
  saveSettings: (changes) => {
    const r = applySettings(changes, settingOps);
    send({ type: 'models' });
    return { ...r, saved: savedSettings() };
  },
  agents: (again) => agents(!!again),
  about: () => ({ version: app.getVersion(), packaged: app.isPackaged, data: app.getPath('userData'), recipes: recipes.size, commands: commands.size }),
  openData: async () => { const err = await shell.openPath(app.getPath('userData')); return err ? { ok: false, text: 'Não consegui abrir a pasta: ' + err } : { ok: true, text: '' }; },
  forgetRecipes: () => { if (!recipes.size) return { ok: true, text: 'Nenhuma receita guardada.' }; forgetRecipes(); return { ok: true, text: 'Receitas apagadas.' }; },
  quit: () => { if (session) session.stop(); app.quit(); },
};
// o que está salvo, como a página edita
const savedSettings = () => ({
  engine: cfg.engine, claudeModel: cfg.model ?? 'sonnet', codexModel: cfg.codexModel || '', codexEffort: cfg.codexEffort || '',
  fast: !!cfg.fast, sounds: !!cfg.sounds, context: !!cfg.context, tabs: !!cfg.tabs, textSize: cfg.textSize, ...captionCfg(cfg),
});
// cada preferência gravada pela função de sempre, a mesma do menu do ícone e da voz
const settingOps = {
  textSize: (v) => { cfg.textSize = v; saveCfg(); },
  captions: (c) => saveCaptions(c),
  sounds: (on) => actions.sounds(on),
  context: (on) => actions.setContext(on),
  tabs: (on) => actions.setTabs(on),
  engine: (e) => setEngine(e),
  claudeModel: (m) => { cfg.model = m; saveCfg(); },
  fast: (on) => models.setFast(on),
  codex: (change) => models.choose(change),
};
// as IAs que o app sabe usar e se o programa de cada uma está neste computador. Procurar leva um instante: vale por um minuto
let agentList = null;
function agents(again) {
  if (again || !agentList || Date.now() - agentList.at > 60000) {
    agentList = { at: Date.now(), list: Object.entries(ENGINES).map(([id, label]) => { const bin = deps.findBin(id); return { id, label, found: !!bin, path: bin || '' }; }) };
  }
  return agentList.list;
}
const buildMenu = () => Menu.buildFromTemplate([
  ...(updater.next ? [{ label: `Atualizar para a versão ${updater.next}`, enabled: !updating && !active() && !remote.active, click: applyUpdate }, { type: 'separator' }] : []),
  ...(remote.active ? [{ label: remote.controlled ? 'Encerrar acesso remoto\tCtrl+Alt+P' : 'Encerrar acesso remoto', click: () => remote.end('aqui') }, { type: 'separator' }] : []),
  ...(active() ? [
    ...(session.state === 'trabalhando' ? [{ label: 'Interromper a tarefa', click: () => session && session.interrupt() }] : []),
    { label: 'Microfone\tCtrl+Alt+L', type: 'checkbox', checked: !!session.mic, click: listen },
    { label: 'Encerrar sessão\tCtrl+Alt+P', click: () => session && session.stop() },
  ] : [{ label: 'Começar a ouvir\tCtrl+Alt+L', click: startSession }]),
  { type: 'separator' },
  { label: 'Configurações\tCtrl+Alt+O', click: showConfig },
  { label: 'Desenhar na tela\tCtrl+Alt+D', type: 'checkbox', checked: sketch.on, click: () => pen() },
  { label: 'Conversa', click: () => setOpen(true, { focus: true, talk: true }) },
  { label: 'Acesso remoto', submenu: remoteMenu() },
  { type: 'separator' },
  { label: 'IA (vale na próxima sessão)', submenu: Object.entries(ENGINES).map(([id, label]) => ({ label, type: 'radio', checked: cfg.engine === id, click: () => setEngine(id) })) },
  ...modelMenu(),
  { label: 'Modo rápido', type: 'checkbox', checked: !!cfg.fast, click: () => { const ev = { type: 'log', kind: 'acao', text: models.setFast(!cfg.fast).text }; send(ev); announce(ev); } },
  { label: `Comandos lembrados (${commands.size})…`, click: showAt('cmd-title') },
  { label: `Atalhos de voz (${shortcuts.size})…`, click: showAt('vsc-title') },
  { label: recipes.size ? `Apagar receitas guardadas (${recipes.size})` : 'Nenhuma receita guardada', enabled: recipes.size > 0, click: forgetRecipes },
  { type: 'separator' },
  { label: 'Fechar o 2M Listen', click: () => { if (session) session.stop(); app.quit(); } },
]);

// ---------------------------------------------------------------- usado pelo main.js
// d: { cleanEnv(), findBin('claude' ou 'codex'), showMain(), hasMain(), closeMain(), isMain(webContents) }
function init(d) {
  deps = d;
  loadCfg();
  models = new Models({ cfg, save: saveCfg, runs: new Runs(path.join(app.getPath('userData'), 'assistente-execucoes.jsonl')), onChange: () => send({ type: 'models' }) });
  notes = new Notes(path.join(app.getPath('userData'), 'assistente-textos'));
  recipes = new Recipes(path.join(app.getPath('userData'), 'assistente-receitas.json'));
  commands = new Commands(path.join(app.getPath('userData'), 'assistente-comandos.json'), { recipes, onChange: () => send({ type: 'commands' }) }); // %APPDATA% é de cada usuário do Windows
  // atalhos de voz, em assistente.json. A frase não pode ser a de um comando lembrado nem uma sobre o modelo: a do atalho passaria na frente
  shortcuts = new Shortcuts(cfg.shortcuts, {
    save: (list) => { const was = cfg.shortcuts; cfg.shortcuts = list; try { saveCfg(); } catch (e) { cfg.shortcuts = was; throw e; } send({ type: 'shortcuts' }); },
    taken: (text) => (commands.match(text).length || commands.command(text) ? 'um comando lembrado (ou uma frase sobre eles)' : models.command(text) ? 'uma frase sobre o modelo e o esforço da IA' : ''),
  });
  ipcMain.handle('assistant:do', (e, name, ...args) => {
    if (msgWin && e.sender === msgWin.webContents) return Object.hasOwn(messageActions, name) ? messageActions[name](...args) : null;
    if (remoteWindows.sender(e.sender)) return remoteWindows.do(e.sender, name, args);
    if (sketch.sender(e.sender)) return Object.hasOwn(sketch.actions, name) ? sketch.actions[name](...args) : null;
    if (askWin && e.sender === askWin.webContents) return Object.hasOwn(askActions, name) ? askActions[name](...args) : null;
    // só a janela do assistente manda aqui: é a das configurações, que a IA não alcança
    if (!overlay || overlay.isDestroyed() || e.sender !== overlay.webContents || !Object.hasOwn(actions, name)) return null;
    return actions[name](...args);
  });
  ipcMain.handle('assistant:getConfig', () => ({ enabled: cfg.enabled, model: cfg.model }));
  ipcMain.handle('assistant:setConfig', (e, c) => {
    if (!deps.isMain(e.sender)) return;
    cfg.enabled = !!c.enabled; cfg.model = ['sonnet', 'opus', 'haiku', ''].includes(c.model) ? c.model : 'sonnet';
    saveCfg(); setEnabled(cfg.enabled);
  });
  for (const change of ['display-metrics-changed', 'display-removed']) screen.on(change, () => {
    erase(); sketch.clear();
    if (open && shown(overlay) && !overlay.isMaximized()) overlay.setBounds(panelPlace(overlay.getBounds())); // o painel não fica num monitor que saiu
    arrange();
  });
  updater = app.isPackaged ? new Installed({ feed: require('electron-updater').autoUpdater, running: app.getVersion(), onChange: onUpdate })
    : new Updater({ root: ROOT, env: deps.cleanEnv(), onChange: onUpdate });
  createRemote();
  setEnabled(cfg.enabled);
  updater.check();
  setInterval(() => { if (!updating) updater.check(); }, CHECK_EVERY);
}
function dispose() {
  if (session) session.stop();
  remote?.dispose(); remoteWindows.dispose();
  if (overlay && !overlay.isDestroyed()) overlay.destroy();
  overlay = null; open = false;
  clearTimeout(lineTimer); line = null; messages.clear();
  if (msgWin && !msgWin.isDestroyed()) msgWin.destroy();
  if (tray) tray.destroy();
  tray = null;
  for (const key of [LISTEN_KEY, PANEL_KEY, PEN_KEY]) globalShortcut.unregister(key);
  cursor.dispose();
  drawings.dispose();
  sketch.dispose();
}
const visible = () => !!overlay && !overlay.isDestroyed();

module.exports = { init, dispose, visible, reveal };
