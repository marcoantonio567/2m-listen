// npm run telas: abre as janelas de verdade, com a IA, o microfone e a área de trabalho simulados, e confere a legenda, as perguntas, a
// confirmação, o painel, o ícone e os atalhos. Leva uns 20 segundos e aparece na sua tela; usa uma pasta de dados própria, apagada na vez seguinte.
//   npm run telas -- [pasta para guardar as imagens]
const { app, BrowserWindow, globalShortcut, Menu, nativeImage, screen } = require('electron');
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Session } = require('../assistant/session');
const helper = require('../assistant/helper');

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
const step = (name, fn) => steps.push([name, fn]);

step('primeira vez: apresentação aberta; Esc fecha e nada fica na tela', async () => {
  await until('painel', () => on(main())); await until('texto', async () => /perto do relógio/.test(await text(main())));
  await photo('1-apresentacao', main());
  await until('foco', () => main().isFocused()); key(main(), 'Escape');
  await until('fechar', () => !on(main())); await sleep(300);
  assert.ok(BrowserWindow.getAllWindows().every(w => !w.isVisible()));
});
step('iniciar: “pode falar” some sozinho e nada fica na tela', async () => {
  await click(main(), '#btn-start'); await until('legenda', async () => on(caption()) && /Pode falar/.test(await text(caption())));
  assert.ok(!on(main())); await photo('2-pode-falar', caption());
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
step('pergunta: número pelo teclado, depois do atalho', async () => {
  say('Relatório'); await until('janelinha', () => on(question()), 7000); assert.ok(!question().isFocused()); await photo('6-pergunta', question());
  globalShortcut.run('Control+Alt+O'); await until('foco', () => question().isFocused()); await until('opção', () => js(question(), "document.activeElement.closest('#options') !== null"));
  key(question(), '1'); await sleep(50); question().webContents.sendInputEvent({ type: 'char', keyCode: '1' });
  await until('responder', () => !on(question())); await until('pedido', () => told.some(m => JSON.stringify(m).includes('Abrir Relatório'))); s.interrupt(); s.state = 'pronta'; s.interrupting = 0; s.stopping = false; s.emitStatus();
});
step('confirmação: não toma o foco, a IA não alcança, atalho + Enter permite, Esc recusa', async () => {
  s.state = 'trabalhando'; s.emitStatus();
  const exe = await helper.build(data); real = helper.start(exe, 'desktop', {});
  let ok = null; const ask = () => { ok = null; s.approve({ title: 'Enviar o e-mail para ana@exemplo.com', once: 'x' }, 'Assunto: Relatório de vendas\nSegue o relatório de maio.').then(v => { ok = v; }); };
  ask(); await until('cartão', () => on(main())); assert.ok(!main().isFocused()); assert.ok(main().getBounds().height < 420, 'só o cartão'); await photo('7-confirmacao', main());
  await sleep(800); await press(); await until('foco', () => main().isFocused()); await until('ativa', async () => /Enter:/.test(await text(main())));
  const hwnd = s.d.overlay.hwnd(), b = main().getBounds(), c = screen.dipToScreenPoint({ x: b.x + b.width - 60, y: b.y + b.height - 50 });
  assert.deepStrictEqual(await real.call('keys', { keys: 'f15', avoid: hwnd }).then(r => r.overlay), true); // as teclas da IA são recusadas
  assert.strictEqual((await real.call('click', { ...c, button: 'esquerdo', count: 1, avoid: hwnd })).overlay, true); assert.strictEqual(ok, null); // e os cliques
  key(main(), 'Return'); await until('permitir', () => ok === true); await until('sumir', () => !on(main()));
  ask(); await until('de novo', () => on(main())); await sleep(200); globalShortcut.run('Control+Alt+O'); await until('foco', () => main().isFocused()); await sleep(100);
  key(main(), 'Escape'); await until('recusar', () => ok === false); await until('sumir', () => !on(main()));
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
  await until('conteúdo', async () => /Atalhos e voz/.test(await text(main()))); await photo('8-configuracoes', main());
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
  items.find(i => i.label === 'Conversa').click(); await until('conversa', async () => on(main()) && await js(main(), "!document.getElementById('log').hidden")); await photo('10-conversa', main());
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
  for (const [name, fn] of steps) try { await fn(); console.log('certo   ' + name); } catch (e) { failed++; console.log(`ERRADO  ${name}\n        ${e.stack.split('\n').slice(0, 3).join('\n        ')}`); if (!s) break; }
  assistant.dispose();
  setTimeout(() => app.exit(failed ? 1 : 0), 300);
});
app.on('window-all-closed', () => {});
