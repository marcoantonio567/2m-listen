// npm run telas: abre as janelas de verdade, com a IA, o microfone e a área de trabalho simulados, e confere a legenda, as perguntas, a
// confirmação, o painel, o ícone e os atalhos. Leva uns 20 segundos e aparece na sua tela; usa uma pasta de dados própria, apagada na vez seguinte.
//   npm run telas -- [pasta para guardar as imagens] [--so="iniciar|caneta": só as etapas com uma dessas palavras] [--escala=1.5: como num monitor em 150%]
const { app, BrowserWindow, globalShortcut, Menu, nativeImage, screen } = require('electron');
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const { Session } = require('../assistant/session');
const helper = require('../assistant/helper');

const arg = (name) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
if (arg('escala')) app.commandLine.appendSwitch('force-device-scale-factor', arg('escala'));
const out = process.argv.slice(2).find(a => !a.startsWith('-') && !/telas\.js$/.test(a)), tmp = os.tmpdir();
for (const d of fs.readdirSync(tmp).filter(d => /^2m-telas-\w{6}$/.test(d))) try { fs.rmSync(path.join(tmp, d), { recursive: true, force: true }); } catch {} // a da vez anterior: o Chromium só a solta ao fechar
const data = fs.mkdtempSync(path.join(tmp, '2m-telas-'));
app.setPath('userData', data);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const until = async (what, fn, ms = 5000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) { try { const v = await fn(); if (v) return v; } catch {} } throw new Error('não aconteceu: ' + what); };

// a sessão é a de verdade; só o que fala com o mundo é de mentira
let s = null, real = null;
const told = [], opened = [];
Session.prototype.start = async function () {
  s = this; this.set('iniciando'); this.run = {}; this.exe = 'x';
  this.proc = { exitCode: 0, stdin: { write: l => told.push(JSON.parse(l)) } };
  this.desk = { close() {}, call: async (op, a) => (real ? real.call(op, a) : op === 'list' ? { process: 'notepad', title: 'Bloco', els: [], texts: [], complete: true } : { hwnd: 0, process: 'notepad', title: 'Bloco', name: '', type: '' }) };
  this.setMic(true); this.set('pronta');
};
Session.prototype.setMic = function (on) { this.micNote = ''; this.mic = on ? { send() {}, kill() {} } : null; this.emitStatus(); };

const win = (title) => BrowserWindow.getAllWindows().find(w => w.getTitle() === title);
const main = () => win('2M Listen'), caption = () => win('Mensagem do assistente'), question = () => win('O que você quis dizer?');
const on = (w) => !!w && w.isVisible();
const js = (w, code) => w.webContents.executeJavaScript(code);
const text = (w) => js(w, 'document.body.innerText');
const click = (w, sel) => js(w, `document.querySelector(${JSON.stringify(sel)}).click()`);
const say = (t) => s.onSpeech({ ev: 'final', text: t, end: Date.now() });
const key = (w, keyCode) => { for (const type of ['keyDown', 'keyUp']) w.webContents.sendInputEvent({ type, keyCode }); };
// pelo auxiliar, como um teclado: só assim o Windows deixa a janela tomar o foco. Se o atalho não for nosso, não aperta
const press = async () => { assert.ok(globalShortcut.isRegistered('Control+Alt+O'), 'Ctrl+Alt+O em uso'); await real.call('keys', { keys: 'ctrl+alt+o', avoid: 0 }); };
const inside = (w) => { const b = w.getBounds(), a = screen.getDisplayMatching(b).workArea; return b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height; };
async function photo(name, w) {
  assert.ok(inside(w), name + ': fora da tela ' + JSON.stringify(w.getBounds()));
  if (!out) return;
  await sleep(250); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, name + '.png'), (await w.webContents.capturePage()).toPNG());
}
const steps = [];
const step = (name, fn) => { if (new RegExp(arg('so') || '').test(name)) steps.push([name, fn]); };

step('primeira vez: apresentação aberta; Esc fecha e nada fica na tela', async () => {
  await until('painel', () => on(main())); await until('texto', async () => /perto do relógio/.test(await text(main())));
  await photo('1-apresentacao', main());
  await until('foco', () => main().isFocused()); key(main(), 'Escape');
  await until('fechar', () => !on(main())); await sleep(300);
  assert.ok(BrowserWindow.getAllWindows().every(w => !w.isVisible()));
});
step('iniciar: “pode falar” some sozinho e nada fica na tela', async () => {
  await click(main(), '#btn-start'); await until('legenda', async () => on(caption()) && /Pode falar/.test(await text(caption())));
  await until('fechar o painel', () => !on(main())); await photo('2-pode-falar', caption());
  await until('sumir', () => !on(caption()), 7000);
});
step('ouvindo, trabalhando com Interromper, resposta', async () => {
  s.emit({ type: 'partial', text: 'crie um relatório de' }); await until('fala', async () => on(caption()) && /crie um relatório/.test(await text(caption()))); await photo('3-ouvindo', caption());
  s.emit({ type: 'partial', text: '' }); s.say('crie um relatório de vendas'); await until('trabalhando', async () => /Fazendo:.*Interromper/s.test(await text(caption())) && s.sent); await photo('4-trabalhando', caption());
  await js(caption(), "document.getElementById('int').dispatchEvent(new PointerEvent('pointerdown', { button: 0 }))"); await until('interromper', () => s.stopping);
  s.onMessage({ type: 'control_response', response: { subtype: 'success', request_id: told.findLast(m => m.request?.subtype === 'interrupt').request_id } }); s.onMessage({ type: 'result', is_error: true });
  await until('parar', () => s.state === 'pronta'); assert.match(await text(caption()), /Interrompido/); await until('limpar', () => !on(caption()), 8000);
});
step('texto que não cabe abre no Bloco de Notas', async () => {
  s.d.emit({ type: 'reply', text: 'Uma resposta comprida demais para a legenda. '.repeat(14) }); await until('botão', async () => /Ler no Bloco de Notas/.test(await text(caption()))); await photo('5-longa', caption());
  await click(caption(), '.go'); await until('arquivo', () => opened.length); assert.match(fs.readFileSync(opened[0], 'utf8'), /comprida/); await until('sumir', () => !on(caption()));
});
step('a legenda surge ao lado do elemento apontado, sai da frente das ações e procura o espaço vazio', async () => {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  const page = new BrowserWindow({ x, y, width, height, frame: false, show: false, focusable: false, alwaysOnTop: true, title: 'Página de teste' }); // abaixo da legenda, acima do resto
  // texto na metade de baixo; em cima, só um botão
  await page.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<title>Página de teste</title><body style="margin:0;background:#fff;font:15px Arial;overflow:hidden"><button id="b" style="position:absolute;left:70%;top:22%">Exportar</button><div style="position:absolute;top:50%;height:50%;overflow:hidden">${'Texto importante que não pode ficar tapado pela legenda. '.repeat(600)}</div>`));
  page.showInactive(); real = helper.start(await helper.build(data), 'desktop', {}); await sleep(500);
  let form = null;
  const over = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const clear = () => js(caption(), "document.querySelectorAll('.close').forEach(b => b.click())").then(() => until('limpar', () => !on(caption())));
  try {
    const o = page.getContentBounds(), b = await js(page, "(({ x, y, width, height }) => ({ x, y, width, height }))(document.getElementById('b').getBoundingClientRect())"), button = { x: Math.round(o.x + b.x), y: Math.round(o.y + b.y), width: Math.round(b.width), height: Math.round(b.height) };
    const px = (r) => { const p = screen.dipToScreenPoint({ x: r.x, y: r.y }), q = screen.dipToScreenPoint({ x: r.x + r.width, y: r.y + r.height }); return { x: Math.round((p.x + q.x) / 2), y: Math.round((p.y + q.y) / 2), w: q.x - p.x, h: q.y - p.y }; };
    const shoot = async (name) => { if (out) { caption().setContentProtection(false); await sleep(250); fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from((await real.call('shot', { screen: 0, maxW: 1366 })).jpg, 'base64')); caption().setContentProtection(true); } };
    s.d.emit({ type: 'reply', text: 'Os três relatórios já foram conferidos.' }); await until('legenda', () => on(caption()));
    let at = caption().getBounds(); assert.ok(inside(caption()) && at.y + at.height <= y + height / 2, 'em cima do texto: ' + JSON.stringify(at)); await shoot('5a-espaco-vazio'); await clear();
    // o ponto de uma captura (a janela da frente é a mesma) dispensa a acessibilidade, que o Chromium demora a ligar
    const about = { ...px(button), title: (await real.call('front', { avoid: s.d.overlay.hwnd() })).title };
    s.d.emit({ type: 'reply', text: 'O botão de exportar é este, “Exportar”.', about }); await until('legenda', () => on(caption()));
    at = caption().getBounds(); assert.ok(inside(caption()) && !over(at, button), 'tapou o botão'); assert.ok(over(at, { x: button.x - 20, y: button.y - 20, width: button.width + 40, height: button.height + 40 }), 'longe do botão: ' + JSON.stringify([at, button])); await shoot('5b-ao-lado'); await clear();
    s.d.emit({ type: 'reply', text: 'Vou clicar aqui embaixo.' }); await until('legenda', () => on(caption())); at = caption().getBounds();
    s.d.overlay.attend(px({ x: at.x + 40, y: at.y + 10, width: 60, height: 20 })); await until('sair da frente', () => !over(caption().getBounds(), { x: at.x + 40, y: at.y + 10, width: 60, height: 20 })); assert.ok(inside(caption())); await clear();
    // o primeiro Show não aparece: o processo foi aberto oculto
    form = spawn('powershell.exe', ['-NoProfile', '-Command', "Add-Type -A System.Windows.Forms; $f = New-Object Windows.Forms.Form -Property @{ Text = 'Teste de legenda'; Left = 200; Top = 150; Width = 700; Height = 400; StartPosition = 'Manual'; TopMost = $true }; $f.Controls.Add((New-Object Windows.Forms.Button -Property @{ Text = 'Salvar agora'; Left = 60; Top = 60; Width = 140; Height = 32 })); $f.Controls.Add((New-Object Windows.Forms.Label -Property @{ Text = 'Prazo vencido ontem'; Left = 60; Top = 200; Width = 200; Height = 24 })); $f.Show(); $f.Hide(); $f.Show(); [Windows.Forms.Application]::Run($f)"], { windowsHide: true, stdio: 'ignore' });
    await until('formulário', async () => { const w = (await real.call('windows', { avoid: 0 })).windows.find(w => w.title === 'Teste de legenda'); return w && (await real.call('activate', { hwnd: w.hwnd })).active; }, 15000);
    // um controle e um texto achados de verdade pela acessibilidade, numa janela comum do Windows
    for (const [name, left] of [['Salvar agora', 60], ['Prazo vencido ontem', 60]]) {
      const at = await until('achar “' + name + '”', () => s.locate({ name }), 8000); assert.ok(at.w > 20 && at.h > 5 && at.x > px({ x: x + left, y, width: 1, height: 1 }).x, JSON.stringify(at));
      s.d.emit({ type: 'reply', text: 'É este.', about: { name } }); await until('legenda', () => on(caption())); const c = px(caption().getBounds());
      assert.ok(inside(caption()) && (Math.abs(c.x - at.x) >= (c.w + at.w) / 2 || Math.abs(c.y - at.y) >= (c.h + at.h) / 2), 'tapou “' + name + '”'); assert.ok(Math.abs(c.x - at.x) < (c.w + at.w) / 2 + 40 && Math.abs(c.y - at.y) < (c.h + at.h) / 2 + 40, 'longe de “' + name + '”: ' + JSON.stringify([c, at])); await clear();
    }
  } finally { form?.kill(); page.destroy(); real.close(); real = null; }
});
step('desenhos por cima do programa: no lugar certo, sem foco, sem barrar cliques, fora das capturas; somem no próximo pedido e se o elemento sai do lugar', async () => {
  real = helper.start(await helper.build(data), 'desktop', {});
  const drawing = () => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Desenho do assistente' && w.isVisible());
  // o primeiro Show não aparece: o processo foi aberto oculto. O botão conta os cliques no título
  const form = spawn('powershell.exe', ['-NoProfile', '-Command', "Add-Type -A System.Windows.Forms; $f = New-Object Windows.Forms.Form -Property @{ Text = 'Teste de desenho'; Left = 200; Top = 150; Width = 760; Height = 420; StartPosition = 'Manual'; TopMost = $true }; $b = New-Object Windows.Forms.Button -Property @{ Text = 'Salvar agora'; Left = 60; Top = 60; Width = 140; Height = 32 }; $b.Add_Click({ $f.Text = 'Teste de desenho clicado' }); $f.Controls.Add($b); $f.Controls.Add((New-Object Windows.Forms.RichTextBox -Property @{ Text = 'O cliente Mariana deve entregar os documentos ate 30 de maio, nesta semana. Ana assina.'; Left = 60; Top = 140; Width = 330; Height = 90; Font = New-Object Drawing.Font('Arial', 12) })); $f.Controls.Add((New-Object Windows.Forms.TextBox -Property @{ Text = 'Campo'; Left = 60; Top = 270; Width = 200; AccessibleName = 'CPF' })); $f.Show(); $f.Hide(); $f.Show(); [Windows.Forms.Application]::Run($f)"], { windowsHide: true, stdio: 'ignore' });
  const front = () => real.call('front', { avoid: 0 }), find = (t) => real.call('windows', { avoid: 0 }).then(r => r.windows.find(w => w.title.startsWith(t)));
  const shot = async (name) => { if (!out) return; const all = [drawing(), caption()].filter(on); for (const w of all) w.setContentProtection(false); await sleep(500); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from((await real.call('shot', { screen: 0, maxW: 1920 })).jpg, 'base64')); for (const w of all) w.setContentProtection(true); };
  // o retângulo da janela do desenho contém o elemento, em pixels reais
  const holds = (e) => { const b = drawing().getBounds(), p = screen.dipToScreenPoint({ x: b.x, y: b.y }), q = screen.dipToScreenPoint({ x: b.x + b.width, y: b.y + b.height }); return p.x <= e.x - e.w / 2 + 2 && p.y <= e.y - e.h / 2 + 2 && q.x >= e.x + e.w / 2 - 2 && q.y >= e.y + e.h / 2 - 2; };
  try {
    const hwnd = await until('formulário', async () => { const w = await find('Teste de desenho'); return w && (await real.call('activate', { hwnd: w.hwnd })).active && w.hwnd; }, 15000);
    const button = await until('botão', () => s.locate({ name: 'Salvar agora' }), 8000), date = await until('trecho', () => s.locate({ name: '30 de maio' }), 8000);
    assert.ok(date.w < 130 && date.h < 60, 'o trecho, e não o texto todo: ' + JSON.stringify(date)); assert.strictEqual((await s.locate({ name: 'Ana' })).parts, undefined);
    const area = await real.call('shot', { screen: 0, maxW: 10000 });
    const focus = () => real.call('probeFocus', {}).then(r => [r.hwnd, r.type, r.name].join()), before = await focus();
    s.told('O prazo é 30 de maio. Falta o CPF, e depois é só salvar.\n[apontar grifo] 30 de maio\n[apontar círculo] Mariana\n[apontar sublinhado] Ana assina\n[apontar retângulo] CPF\n[apontar seta] Salvar agora');
    await until('desenho e legenda', () => drawing() && on(caption())); await sleep(600);
    assert.strictEqual(await js(drawing(), "document.querySelectorAll('.line').length + document.querySelectorAll('.fill').length"), 5); assert.ok(holds(date));
    await sleep(1500); // já conferiu de novo onde cada um está: procurar um texto não pode mexer no foco nem na ordem das janelas
    const now = await front(); assert.strictEqual(now.hwnd, hwnd, 'na frente está “' + now.title + '” (' + now.process + '): não troque de janela durante o teste'); assert.strictEqual(await focus(), before, 'o foco mudou de campo');
    const order = (await real.call('windows', { avoid: 0 })).windows.map(w => w.title); for (const t of ['Desenho do assistente', 'Mensagem do assistente']) assert.ok(order.indexOf(t) >= 0 && order.indexOf(t) < order.indexOf('Teste de desenho'), t + ' atrás do programa: ' + order.slice(0, 6));
    await shot('5c-desenhos'); assert.ok(s.d.overlay.owns(Number(drawing().getNativeWindowHandle().readBigUInt64LE())));
    const size = (r) => nativeImage.createFromBuffer(Buffer.from(r.jpg, 'base64')), withIt = size(await real.call('shot', { screen: 0, maxW: 10000 })), was = size(area), crop = { x: Math.round(date.x - date.w / 2 - area.x), y: Math.round(date.y - date.h / 2 - area.y), width: date.w, height: date.h };
    const a = withIt.crop(crop).toBitmap(), b = was.crop(crop).toBitmap(); let same = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) < 40) same++;
    assert.ok(same / (a.length / 4) > .95, 'o desenho aparece na captura da IA');
    s.say('qual é o total?'); await until('sumir no próximo pedido', () => !drawing()); s.interrupt(); s.state = 'pronta'; s.interrupting = 0; s.stopping = false; s.emitStatus();
    // o clique do usuário atravessa o desenho
    s.told('É este.\n[apontar círculo] Salvar agora'); await until('círculo', () => drawing()); await sleep(200); assert.ok(holds(button)); await shot('5d-circulo');
    await real.call('click', { x: button.x, y: button.y, button: 'esquerdo', count: 1, avoid: 0 }); await until('clique', () => find('Teste de desenho clicado'));
    assert.ok(drawing()); s.d.overlay.acted(); await until('sumir quando ele age', () => !drawing());
    // à mão livre, nas coordenadas da captura: uma volta no botão e um caminho até a data
    await s.runTool('ver_tela', {}); const z = s.shots, at = (px, py) => `${Math.round((px - z.x) * z.w / z.sw)},${Math.round((py - z.y) * z.h / z.sh)}`;
    s.told(`O caminho é este.\n[apontar traço] ${Array.from({ length: 13 }, (_, i) => at(button.x + 85 * Math.cos(i / 6 * Math.PI), button.y + 30 * Math.sin(i / 6 * Math.PI))).join(' ')} | ${at(button.x, button.y + 32)} ${at(button.x + 40, button.y + 60)} ${at(date.x, date.y - 14)}`);
    await until('traço à mão livre', () => drawing()); await sleep(300); assert.strictEqual(await js(drawing(), "document.querySelectorAll('.line').length"), 2); assert.ok(holds(button)); await shot('5e-mao-livre');
    const seen = (await s.glance({ fresh: true })).lines.join('\n'); assert.match(seen, /"Teste de desenho clicado"/); assert.ok(!/do assistente"|abas?:/.test(seen), 'o contexto traz as janelas do app, ou abas sem autorização'); s.d.overlay.acted(); await until('traço some', () => !drawing());
    // o usuário arrasta a janela: o que estava circulado não está mais ali
    s.told('É este.\n[apontar retângulo] CPF'); await until('retângulo', () => drawing()); await real.call('drag', { x: button.x + 200, y: button.y - 77, x2: button.x + 320, y2: button.y - 20, avoid: 0 }); await until('sumir quando sai do lugar', () => !drawing(), 6000);
    s.told('É este.\n[apontar círculo] Zebra'); await until('legenda', async () => on(caption()) && /É este/.test(await text(caption()))); assert.ok(!drawing());
    await js(caption(), "document.querySelectorAll('.close').forEach(b => b.click())"); await until('limpar', () => !on(caption()));
  } finally { form.kill(); real.close(); real = null; }
});
step('cursor: do tamanho do ponteiro do Windows, com a ponta no pixel do clique, fora das capturas', async () => {
  const { createCursor } = require('../assistant/cursor'), { scaleFactor } = screen.getPrimaryDisplay();
  real = helper.start(await helper.build(data), 'desktop', {});
  const { x, y, sw, sh } = await real.call('shot', { screen: 0, maxW: 100 }); // com --escala, o Electron informa um monitor menor que o de verdade
  const page = new BrowserWindow({ x, y, width: Math.ceil(sw / scaleFactor), height: Math.ceil(sh / scaleFactor), frame: false, show: false, focusable: false, alwaysOnTop: true, title: 'Fundo de teste' }), cursor = createCursor({ home: () => screen.getCursorScreenPoint() });
  await page.loadURL('data:text/html,<body style="background:%23f0f">'); page.setAlwaysOnTop(true, 'screen-saver'); page.showInactive();
  try {
    const drawn = () => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Cursor do assistente');
    // o que não é a cor do fundo perto de p, em pixels reais
    const look = async (p, r) => {
      const shot = await real.call('shot', { screen: 0, maxW: 10000 }), img = nativeImage.createFromBuffer(Buffer.from(shot.jpg, 'base64')).crop({ x: p.x - shot.x - r, y: p.y - shot.y - r, width: r * 2, height: r * 2 }), b = img.toBitmap(), box = { left: r, top: r, right: -r, bottom: -r, n: 0 };
      for (let i = 0; i < b.length; i += 4) if (b[i + 1] > 90 || b[i] < 150 || b[i + 2] < 150) { const x = (i / 4) % (r * 2) - r, y = Math.floor(i / 4 / (r * 2)) - r; box.n++; box.left = Math.min(box.left, x); box.top = Math.min(box.top, y); box.right = Math.max(box.right, x); box.bottom = Math.max(box.bottom, y); }
      return { ...box, img };
    };
    for (let i = 0; i < 4; i++) { // pontos seguidos: nas escalas quebradas, cada um cai numa fração diferente
      const p = { x: 501 + i * 101, y: 403 + i * 67 }; assert.strictEqual(await cursor.move(p), true); await sleep(350);
      const k = await js(drawn(), "Number(getComputedStyle(document.documentElement).getPropertyValue('--k'))") * scaleFactor, r = Math.ceil(26 * k);
      assert.strictEqual((await look(p, r)).n, 0, 'aparece na captura da IA');
      drawn().setContentProtection(false); await sleep(250); const at = await look(p, r); drawn().setContentProtection(true);
      if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, `5e-cursor-${i + 1}.png`), at.img.toPNG()); }
      const seen = JSON.stringify({ p, k, ...at, img: undefined }), slack = 1 + Math.ceil(k); // a curva do contorno e o JPEG da captura
      assert.ok(Math.abs(at.left) <= slack && Math.abs(at.top) <= slack, 'a ponta fora do clique: ' + seen);
      assert.ok(at.bottom >= 17 * k - 2 && at.bottom <= 24 * k + 2 && at.right <= 20 * k + 2, 'fora do tamanho do ponteiro: ' + seen);
    }
  } finally { cursor.dispose(); page.destroy(); real.close(); real = null; }
});
step('caneta: o usuário desenha por cima do programa sem mexer nele, e o pedido leva o desenho', async () => {
  real = helper.start(await helper.build(data), 'desktop', {});
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  const page = new BrowserWindow({ x, y, width, height, frame: false, show: false, title: 'Página da caneta' });
  await page.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<title>Página da caneta</title><body style="margin:0;background:#fff;font:22px Arial"><p style="margin:260px 0 0 420px">Total de maio: R$ 1.250</p><script>n=0;for(const t of ["mousedown","mousemove","keydown"])addEventListener(t,e=>{if(t!="mousemove"||e.buttons)n++})</script>'));
  page.show(); page.setAlwaysOnTop(true); page.focus();
  const penWin = () => win('Caneta do usuário'), px = (x1, y1) => screen.dipToScreenPoint({ x: x + x1, y: y + y1 }), touched = () => js(page, 'n');
  const bits = async () => { const r = await real.call('shot', { screen: 0, maxW: 10000 }), a = px(380, 200), b = px(820, 420); return nativeImage.createFromBuffer(Buffer.from(r.jpg, 'base64')).crop({ x: a.x - r.x, y: a.y - r.y, width: b.x - a.x, height: b.y - a.y }).toBitmap(); };
  const alike = (a, b) => { let same = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) < 30) same++; return same / (a.length / 4); };
  const snap = async (name, w) => { if (!out) return; w.setContentProtection(false); await sleep(250); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from((await real.call('shot', { screen: 0, maxW: 1920 })).jpg, 'base64')); w.setContentProtection(true); await sleep(100); };
  try {
    await until('página em foco', () => page.isFocused()); await sleep(300); const before = await bits();
    say('Quero desenhar na tela'); await until('caneta', () => on(penWin())); await sleep(300); assert.ok(page.isFocused(), 'tomou o foco');
    const a = px(410, 300), b = px(700, 304); await real.call('drag', { ...a, x2: b.x, y2: b.y, avoid: 0 });
    const line = (await until('traço', () => s.d.drawn()[0])); assert.ok(line.length > 5 && Math.hypot(line[0].x - a.x, line[0].y - a.y) < 4 && Math.hypot(line.at(-1).x - b.x, line.at(-1).y - b.y) < 4, JSON.stringify([line[0], line.at(-1), a, b]));
    assert.strictEqual(await touched(), 0, 'o programa recebeu o desenho'); assert.ok(alike(before, await bits()) > .99, 'o traço aparece na captura da IA'); await snap('5f-caneta', penWin());
    await real.call('keys', { keys: 'esc', avoid: 0 }); await until('Esc desliga', async () => !(await js(penWin(), "document.body.classList.contains('on')"))); assert.ok(on(penWin()), 'o traço fica'); assert.strictEqual(await touched(), 0, 'o Esc chegou ao programa');
    await real.call('click', { ...px(500, 300), button: 'esquerdo', count: 1, avoid: 0 }); await until('o clique atravessa o traço', async () => await touched() > 0);
    const n = told.length; s.say('quanto dá isto em dólar?'); const order = await until('pedido', () => told.slice(n).find(m => m.type === 'user'));
    const said = order.message.content.map(c => c.text || '').join('\n'); assert.match(said, /desenhou à mão livre[^]*risco aberto, passando por/); assert.ok(order.message.content.some(c => c.type === 'image')); assert.ok(on(penWin()), 'continua à vista enquanto ele responde');
    s.d.overlay.acted(); await until('some quando ele age', () => !on(penWin())); assert.deepStrictEqual(s.d.drawn(), []);
  } finally { s.interrupt(); s.state = 'pronta'; s.interrupting = 0; s.stopping = false; s.emitStatus(); page.destroy(); real.close(); real = null; }
  await js(caption(), "document.querySelectorAll('.close').forEach(b => b.click())").catch(() => {});
});
step('pergunta: número pelo teclado, depois do atalho', async () => {
  say('Relatório'); await until('janelinha', () => on(question()), 7000); assert.ok(!question().isFocused()); await photo('6-pergunta', question());
  globalShortcut.run('Control+Alt+O'); await until('foco', () => question().isFocused()); await until('opção', () => js(question(), "document.activeElement.closest('#options') !== null"));
  key(question(), '1'); await sleep(50); question().webContents.sendInputEvent({ type: 'char', keyCode: '1' });
  await until('responder', () => !on(question())); await until('pedido', () => told.some(m => JSON.stringify(m).includes('Abrir Relatório'))); s.interrupt(); s.state = 'pronta'; s.interrupting = 0; s.stopping = false; s.emitStatus();
});
step('confirmação: não toma o foco, a IA não alcança, o atalho permite na hora; clicando nela, Enter permite e Esc recusa', async () => {
  s.state = 'trabalhando'; s.emitStatus();
  const exe = await helper.build(data); real = helper.start(exe, 'desktop', {});
  let ok = null; const ask = () => { ok = null; s.approve({ title: 'Enviar o e-mail para ana@exemplo.com', once: 'x' }, 'Assunto: Relatório de vendas\nSegue o relatório de maio.').then(v => { ok = v; }); };
  ask(); await until('cartão', () => on(main())); assert.ok(!main().isFocused()); assert.ok(main().getBounds().height < 420, 'só o cartão'); await photo('7-confirmacao', main());
  assert.match(await text(main()), /Ctrl\+Alt\+O: Permitir uma vez/);
  globalShortcut.run('Control+Alt+O'); await sleep(150); assert.strictEqual(ok, null, 'acabou de aparecer: o toque não era para ela');
  await sleep(800); assert.strictEqual(ok, null); await assert.rejects(real.call('keys', { keys: 'ctrl+alt+a+o', avoid: s.d.overlay.hwnd() }), /só o usuário/); // a IA não aperta o atalho
  await press(); await until('permitir pelo atalho', () => ok === true); await until('sumir', () => !on(main())); assert.ok(!main().isFocused());
  // teclas seguradas: o Windows repete o atalho, e o pedido seguinte continua esperando
  await sleep(200); const { call } = real; let holding = true; real.call = (op, a) => (op === 'held' && holding ? Promise.resolve({ down: true }) : call(op, a));
  ask(); await until('segundo', () => on(main())); await sleep(900); globalShortcut.run('Control+Alt+O'); await until('permitir', () => ok === true);
  ask(); await until('terceiro', () => on(main())); await sleep(900); globalShortcut.run('Control+Alt+O'); await sleep(200); assert.strictEqual(ok, null, 'segurar permitiu o pedido seguinte');
  holding = false; await sleep(200); globalShortcut.run('Control+Alt+O'); await until('permitir', () => ok === true); await until('sumir', () => !on(main()));
  const activate = async () => { const b = main().getBounds(); await sleep(200); await real.call('click', { ...screen.dipToScreenPoint({ x: b.x + 60, y: b.y + 22 }), button: 'esquerdo', count: 1, avoid: 0 }); await until('foco', () => main().isFocused()); }; // o clique do usuário
  ask(); await until('quarto', () => on(main())); await sleep(800); await activate(); await until('ativa', async () => /Enter:/.test(await text(main())));
  const hwnd = s.d.overlay.hwnd(), b = main().getBounds(), c = screen.dipToScreenPoint({ x: b.x + b.width - 60, y: b.y + b.height - 50 });
  assert.deepStrictEqual(await real.call('keys', { keys: 'f15', avoid: hwnd }).then(r => r.overlay), true); // as teclas da IA são recusadas
  assert.strictEqual((await real.call('click', { ...c, button: 'esquerdo', count: 1, avoid: hwnd })).overlay, true); assert.strictEqual(ok, null); // e os cliques
  key(main(), 'Return'); await until('permitir', () => ok === true); await until('sumir', () => !on(main()));
  ask(); await until('de novo', () => on(main())); await activate(); await sleep(100);
  key(main(), 'Escape'); await until('recusar', () => ok === false); await until('sumir', () => !on(main()));
  // o clique de verdade em Recusar chega, mesmo no cartão que voltou do mesmo tamanho
  for (let i = 0; i < 2; i++) {
    ask(); await until('cartão', () => on(main())); await sleep(300); const b = main().getBounds(), r = await js(main(), "(r => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))(document.getElementById('ap-no').getBoundingClientRect())");
    await real.call('click', { ...screen.dipToScreenPoint({ x: Math.round(b.x + r.x), y: Math.round(b.y + r.y) }), button: 'esquerdo', count: 1, avoid: 0 }); await until('recusar com o mouse', () => ok === false); await until('sumir', () => !on(main()));
  }
  s.state = 'pronta'; s.emitStatus(); await js(caption(), "document.querySelectorAll('.close').forEach(b => b.click())"); await until('legenda sumir', () => !on(caption()));
  // a legenda, que já sumiu e voltou várias vezes, continua fora das capturas que vão para a IA
  const patch = async (b) => { const r = await real.call('shot', { screen: 0, maxW: 10000 }), img = nativeImage.createFromBuffer(Buffer.from(r.jpg, 'base64')), p = screen.dipToScreenPoint(b), q = screen.dipToScreenPoint({ x: b.x + b.width, y: b.y + b.height }); return img.crop({ x: p.x - r.x, y: p.y - r.y, width: q.x - p.x, height: q.y - p.y }).toBitmap(); };
  let equal = 0;
  for (let n = 0; n < 3 && equal < .97; n++) { // de novo se algo mudou atrás dela nesse meio tempo
    s.d.emit({ type: 'micError', code: 'microfone', text: 'Teste de captura. '.repeat(8) }); await until('legenda', () => on(caption())); await sleep(400);
    const at = caption().getBounds(), withIt = await patch(at); await click(caption(), '.close'); await until('sumir', () => !on(caption())); await sleep(300);
    const without = await patch(at); let same = 0;
    for (let i = 0; i < withIt.length; i += 4) if (Math.abs(withIt[i] - without[i]) + Math.abs(withIt[i + 1] - without[i + 1]) + Math.abs(withIt[i + 2] - without[i + 2]) < 30) same++;
    equal = same / (withIt.length / 4);
  }
  assert.ok(equal >= .97, 'a legenda aparece ou deixa um buraco preto na captura: só ' + Math.round(equal * 100) + '% igual');
  real.close(); real = null;
});
step('configurações por voz (sem tirar o foco) e pelo atalho; fecham por voz e pelo atalho', async () => {
  say('Abra as configurações do 2M Listen'); await until('painel', () => on(main())); assert.ok(!main().isFocused());
  await until('conteúdo', async () => /Inteligência Artificial/.test(await text(main())) && await js(main(), "!document.getElementById('view-ia').hidden")); await photo('8-configuracoes', main());
  say('Feche as configurações'); await until('fechar', () => !on(main()));
  globalShortcut.run('Control+Alt+O'); await until('atalho', () => on(main()) && main().isFocused()); await sleep(100);
  let ok = null; s.state = 'trabalhando'; s.approve({ title: 'Excluir o arquivo', once: 'y' }).then(v => { ok = v; }); // com o painel aberto, a confirmação vem nele
  await until('confirmação no painel', async () => /Excluir o arquivo/.test(await text(main())) && main().getBounds().height > 420); await photo('9-confirmacao-no-painel', main());
  await click(main(), '#ap-no'); await until('recusar', () => ok === false); s.state = 'pronta'; s.emitStatus();
  if (on(main())) globalShortcut.run('Control+Alt+O'); await until('fechar', () => !on(main()));
});
step('menu do ícone', async () => {
  let items = null; const popup = Menu.prototype.popup; Menu.prototype.popup = function (o) { items = this.items; o.callback(); };
  try { await js(main(), "assistant.do('menu')"); } finally { Menu.prototype.popup = popup; }
  const labels = items.map(i => i.label.split('\t')[0]); for (const l of ['Microfone', 'Encerrar sessão', 'Configurações', 'Conversa', 'Fechar o 2M Listen']) assert.ok(labels.includes(l), l + ' em ' + labels);
  items.find(i => i.label === 'Conversa').click(); await until('conversa', async () => on(main()) && await js(main(), "!document.getElementById('view-conversa').hidden")); await photo('10-conversa', main());
  key(main(), 'Escape'); await until('fechar', () => !on(main()));
});
step('microfone pelo atalho; encerrar avisa e limpa a tela', async () => {
  globalShortcut.run('Control+Alt+L'); await until('mudo', async () => !s.mic && /Microfone desligado/.test(await text(caption())));
  globalShortcut.run('Control+Alt+L'); await until('ligar', () => s.mic);
  globalShortcut.run('Control+Alt+P'); await until('encerrar', async () => s.state === 'parada' && /Sessão encerrada/.test(await text(caption())));
  await until('sumir', () => BrowserWindow.getAllWindows().every(w => !w.isVisible()), 7000);
});

app.whenReady().then(async () => {
  // os atalhos são registrados de verdade; quase sempre aqui só se chama o que cada um faz. O do foco é apertado mesmo (press)
  const keys = new Map(), register = globalShortcut.register.bind(globalShortcut);
  globalShortcut.register = (k, fn) => { keys.set(k, fn); const ok = register(k, fn); if (!ok) console.log('   em uso por outro programa (o 2M Listen aberto?): ' + k); return true; };
  globalShortcut.run = (k) => keys.get(k)();
  const { Notes } = require('../assistant/notes'), show = Notes.prototype.show;
  Notes.prototype.show = function (...a) { this.open = async f => { opened.push(f); }; return show.apply(this, a); };
  const assistant = require('../assistant');
  assistant.init({ cleanEnv: () => ({ ...process.env }), findBin: () => null, isMain: () => false });
  let failed = 0;
  for (const [name, fn] of steps) try { await fn(); console.log('certo   ' + name); } catch (e) { failed++; console.log(`ERRADO  ${name}\n        ${e.stack.split('\n').slice(0, 3).join('\n        ')}`); if (!s && !arg('so')) break; }
  assistant.dispose();
  setTimeout(() => app.exit(failed ? 1 : 0), 300);
});
app.on('window-all-closed', () => {});
