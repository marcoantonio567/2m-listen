// A janela de quem controla: mostra a tela do outro computador e leva até ele o mouse e o teclado. Nada é enviado antes de o outro lado aceitar.
const $ = (id) => document.getElementById(id), video = $('video'), stage = $('stage');
let peer = null, on = false, over = false, since = 0, seq = 0, next = null, motion = false, noteTimer = null;
const held = new Set(); // teclas apertadas aqui

const send = (m, channel) => { if (on) peer.send(JSON.stringify(m), channel); };

// ------------------------------------------------------------ o que a janela diz
function card(title, text = '', { code = '', button = 'Cancelar' } = {}) {
  $('card').hidden = !title; if (!title) return;
  $('title').textContent = title; $('text').textContent = text; $('big').hidden = !code; $('big').textContent = code; $('close').textContent = button;
}
function note(text, ms = 6000) {
  clearTimeout(noteTimer); $('note').hidden = !text; $('note').textContent = text || '';
  if (text && ms) noteTimer = setTimeout(() => note(''), ms);
}
function phase(ev) {
  const who = ev.name ? `${ev.name} (${ev.peer})` : ev.peer;
  $('who').textContent = who; document.title = `${who} – Acesso remoto`;
  if (ev.phase === 'chamando') card(`Chamando ${ev.peer}…`);
  if (ev.phase === 'esperando') card(`Esperando ${ev.name || 'a pessoa'} aceitar`, 'Confira com a pessoa, por telefone por exemplo: este número tem de ser o mesmo na tela dela.', { code: ev.code });
  if (ev.phase === 'senha') card('Conferindo a senha…');
  if (ev.phase !== 'ativo') return;
  if (ev.go) { on = true; since = Date.now(); document.body.classList.add('on'); $('tools').hidden = false; $('code').textContent = 'Código ' + ev.code; card('Recebendo a imagem…'); stage.focus(); }
  if (ev.screens) $('screens').replaceChildren(...(ev.screens.length > 1 ? ev.screens : []).map((name, n) => {
    const b = document.createElement('button'); b.textContent = n + 1; b.title = name; b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', n === ev.screen);
    b.onclick = () => { release(); send({ t: 'screen', n }); for (const x of $('screens').children) x.setAttribute('aria-pressed', x === b); stage.focus(); };
    return b;
  }));
  if (ev.lost !== undefined) { document.body.classList.toggle('lost', ev.lost); note(ev.lost ? 'A conexão falhou. Tentando de novo…' : '', 0); }
  if (ev.note) note(ev.note);
}
setInterval(() => { if (on && !over) { const s = Math.floor((Date.now() - since) / 1000), two = (n) => String(n).padStart(2, '0'); $('time').textContent = `${s >= 3600 ? Math.floor(s / 3600) + ':' : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; } }, 500);
// com a imagem de verdade na tela, o cartão sai
video.onplaying = () => { if (on && !over) card(''); };

// ------------------------------------------------------------ mouse
const at = (e) => { const r = stage.getBoundingClientRect(); return pointIn(r, video.videoWidth, video.videoHeight, e.clientX, e.clientY); };
function flush() { if (next) { send({ t: 'move', x: next.x, y: next.y, i: ++seq }, peer.move); next = null; } }
// na janela toda: um arrasto que sai da imagem continua valendo, pela borda
addEventListener('pointermove', (e) => { const p = on && at(e); if (!p || (!e.buttons && (p.out || e.target !== stage))) return; if (!next) requestAnimationFrame(flush); next = p; });
// mousedown e mouseup, e não os de ponteiro: com vários botões apertados, o navegador só manda o primeiro “pointerdown”
stage.addEventListener('mousedown', (e) => {
  e.preventDefault(); stage.focus();
  const p = on && at(e);
  if (!p || p.out) return;
  next = null; send({ t: 'down', b: e.button, x: p.x, y: p.y, i: ++seq });
});
addEventListener('mouseup', (e) => { const p = on && at(e); if (!p || e.target.closest?.('#bar, #card')) return; next = null; send({ t: 'up', b: e.button, x: p.x, y: p.y, i: ++seq }); });
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  const p = on && at(e), k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1.2; // um “clique” da roda: 100 pixels aqui, 120 no Windows
  if (p && !p.out) send({ t: 'wheel', x: p.x, y: p.y, dx: e.deltaX * k, dy: e.deltaY * k, i: ++seq });
}, { passive: false });
addEventListener('contextmenu', e => e.preventDefault());

// ------------------------------------------------------------ teclado
const key = (code, down) => { if (down) held.add(code); else held.delete(code); send({ t: 'key', code, down }); };
function release() { if (held.size || on) send({ t: 'free' }); held.clear(); }
stage.addEventListener('keydown', (e) => { e.preventDefault(); if (on && e.code) key(e.code, true); });
stage.addEventListener('keyup', (e) => {
  e.preventDefault();
  if (!on || !e.code) return;
  if (e.code === 'PrintScreen' && !held.has(e.code)) key(e.code, true); // desta tecla o Windows só avisa que foi solta
  key(e.code, false);
});
stage.addEventListener('blur', release);
addEventListener('blur', release);

// ------------------------------------------------------------ botões
for (const b of document.querySelectorAll('[data-keys]')) b.onclick = () => { const all = b.dataset.keys.split(' '); for (const c of all) key(c, true); for (const c of all.reverse()) key(c, false); stage.focus(); };
$('motion').onclick = () => { motion = !motion; $('motion').setAttribute('aria-pressed', motion); send({ t: 'look', motion }); stage.focus(); };
$('full').onclick = () => { act('full'); stage.focus(); };
$('end').onclick = $('close').onclick = () => act(over ? 'close' : 'hangup');
// em tela cheia, a barra aparece com o mouse no alto
addEventListener('mousemove', (e) => { document.body.classList.toggle('near', e.clientY <= 2 || !!e.target.closest?.('#bar')); });

window.assistant.onEvent(async (ev) => {
  try {
    if (ev.type === 'phase') phase(ev);
    else if (ev.type === 'start') {
      peer = new Peer(ev.ice);
      const t = peer.pc.addTransceiver('video', { direction: 'recvonly' }), codecs = RTCRtpReceiver.getCapabilities('video')?.codecs || [];
      const better = codecs.filter(c => c.mimeType === 'video/VP9'); // mais nítido que o padrão (VP8) em letras e linhas
      if (better.length) t.setCodecPreferences([...better, ...codecs.filter(c => !better.includes(c))]);
      if ('jitterBufferTarget' in t.receiver) t.receiver.jitterBufferTarget = 0; // a imagem mais nova possível, mesmo com alguns tropeços
      peer.pc.ontrack = ({ track }) => { video.srcObject = new MediaStream([track]); };
      peer.use(peer.pc.createDataChannel('control')); peer.use(peer.pc.createDataChannel('move', { ordered: false, maxRetransmits: 0 }));
      await peer.describe('createOffer');
    } else if (ev.type === 'signal') await peer.signal(ev);
    else if (ev.type === 'message') peer?.send(ev.text);
    else if (ev.type === 'blur') release();
    else if (ev.type === 'full') { document.body.classList.toggle('full', ev.on); $('full').textContent = ev.on ? 'Sair da tela cheia' : 'Tela cheia'; }
    else if (ev.type === 'over') {
      over = true; on = false; held.clear(); note(''); peer?.pc.close(); video.srcObject = null;
      document.body.classList.remove('on', 'lost', 'full'); $('tools').hidden = true; $('end').hidden = true;
      card(ev.clean ? 'Conexão encerrada' : 'Não conectado', ev.text, { button: 'Fechar' }); $('close').focus();
    }
  } catch (e) { console.error(e); act('failed'); }
});
act('ready');
