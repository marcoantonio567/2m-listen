const $ = (id) => document.getElementById(id);
const act = (name, ...args) => window.assistant.do(name, ...args);
const LABEL = { parada: 'Assistente parado', iniciando: 'Iniciando…', pronta: 'Sessão ativa', trabalhando: 'Controlando o computador' };

let state = 'parada', stopping = false, interruptedAt = 0, mic = false, micNote = '', hearing = false, sounds = true, approval = null, asking = false;

// ------------------------------------------------------------ registro
function add(kind, text) {
  const intro = document.querySelector('.intro');
  if (intro) intro.remove();
  const el = document.createElement('div');
  el.className = kind;
  el.textContent = text;
  const log = $('log');
  log.append(el);
  while (log.children.length > 200) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  return el;
}

// ------------------------------------------------------------ toques (cues.js)
let audio = null, playing = null;
async function play(name) {
  if (playing) playing.stop(); // o toque mais novo é o que vale
  const mine = playing = { stop() {} };
  try {
    audio = audio || new AudioContext();
    await audio.resume();
    if (playing !== mine) return;
    const pcm = synth(name, audio.sampleRate), buf = audio.createBuffer(1, pcm.length, audio.sampleRate);
    buf.copyToChannel(pcm, 0);
    const src = audio.createBufferSource(), vol = audio.createGain();
    src.buffer = buf; src.connect(vol).connect(audio.destination);
    mine.stop = () => { vol.gain.setTargetAtTime(0, audio.currentTime, .008); src.stop(audio.currentTime + .05); }; // some sem estalo
    src.onended = () => setTimeout(() => { if (playing === mine) { playing = null; audio.suspend(); } }, 300); // solta o dispositivo de som
    src.start();
  } catch {} // sem saída de som, as mensagens na tela continuam
}

// ------------------------------------------------------------ qual IA (só dá para trocar com a sessão parada)
const engines = [...document.querySelectorAll('#engine button')];
function showEngine(engine) {
  for (const b of engines) { const on = b.dataset.engine === engine; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
  for (const el of document.querySelectorAll('.ai')) el.textContent = { claude: 'Claude', codex: 'Codex' }[engine];
}

// ------------------------------------------------------------ estado
function render() {
  document.body.dataset.state = state;
  $('status').textContent = approval ? 'Aguardando sua confirmação' : asking ? 'Aguardando sua resposta' : state === 'pronta' ? (mic ? micNote || (hearing ? 'Ouvindo você…' : 'Ouvindo: pode falar') : 'Sessão ativa, microfone desligado') : LABEL[state];
  document.body.classList.toggle('mic', mic);
  $('btn-mic').classList.toggle('on', mic);
  $('btn-mic').setAttribute('aria-pressed', mic);
  $('btn-int').disabled = state !== 'trabalhando' || stopping;
  $('mini-int').disabled = stopping;
  $('btn-int').textContent = $('mini-int').textContent = stopping ? 'Parando…' : '■ Interromper';
  $('btn-sounds').textContent = sounds ? '🔔' : '🔕';
  $('btn-sounds').setAttribute('aria-pressed', sounds);
  $('orb').title = `${$('status').textContent} (arraste para mover)`;
}
function showApproval(a) {
  if (a?.id === approval?.id) return;
  approval = a;
  $('approval').hidden = !a;
  if (!a) return;
  const n = a.items.length, risk = a.items.filter(i => !i.always).length;
  $('ap-title').textContent = n > 1 ? `Confirme ${n} ações antes de continuar${risk ? ` (${risk} de risco)` : ''}` : 'Confirme antes de continuar';
  $('ap-list').replaceChildren(...a.items.map(({ title, detail, always }) => {
    const li = document.createElement('li'), b = document.createElement('b'), pre = document.createElement('pre'), span = document.createElement('span');
    b.textContent = title; pre.textContent = detail;
    span.textContent = always ? 'Permitir sempre libera: ' + always : 'Ação de risco: sempre pede confirmação';
    span.classList.toggle('risk', !always);
    li.append(b, pre, span);
    return li;
  }));
  $('ap-later').textContent = a.later.length ? 'Ainda vão pedir confirmação na hora: ' + a.later.join('; ') : '';
  $('ap-yes').textContent = n > 1 ? `Permitir tudo (${n})` : 'Permitir uma vez';
  $('ap-always').hidden = !a.items.some(i => i.always);
  // evita aceitar sem querer um clique que já estava a caminho
  $('ap-yes').disabled = $('ap-always').disabled = true;
  setTimeout(() => { if (approval === a) $('ap-yes').disabled = $('ap-always').disabled = false; }, 700);
}
// ------------------------------------------------------------ configurações: o que está sempre permitido
function showConfig(on) {
  $('config').hidden = !on; $('log').hidden = on;
  $('btn-cfg').setAttribute('aria-pressed', on);
  if (on) loadConfig();
}
async function loadConfig() {
  const list = await act('permissions');
  $('cfg-note').textContent = list.length ? 'O assistente faz isto sem perguntar. Excluir, pagar, comprar, enviar e outras ações de risco sempre pedem confirmação.' : 'Nada foi liberado. Quando escolher “Permitir sempre” numa confirmação, aparece aqui.';
  $('cfg-all').hidden = !list.length;
  $('cfg-list').replaceChildren(...list.map(({ key, label, em }) => {
    const li = document.createElement('li'), text = document.createElement('div'), when = document.createElement('small'), b = document.createElement('button');
    text.textContent = label; when.textContent = em ? 'Liberado em ' + new Date(em).toLocaleDateString('pt-BR') : '';
    b.textContent = 'Revogar'; b.setAttribute('aria-label', 'Revogar: ' + label);
    b.onclick = async () => { await act('revoke', key); loadConfig(); };
    text.append(when); li.append(text, b);
    return li;
  }));
}
function setOpen(open) { document.body.classList.toggle('open', open); $('panel').hidden = !open; $('log').scrollTop = $('log').scrollHeight; }

window.assistant.onEvent((ev) => {
  if (ev.type === 'status') { state = ev.state; stopping = ev.stopping; mic = ev.mic; micNote = ev.micNote; showApproval(ev.approval); render(); }
  else if (ev.type === 'open') setOpen(ev.open);
  else if (ev.type === 'config') showConfig(true);
  else if (ev.type === 'engine') showEngine(ev.engine);
  else if (ev.type === 'permissions') { if (!$('config').hidden) loadConfig(); }
  else if (ev.type === 'log') add(ev.kind, ev.text);
  else if (ev.type === 'reply') add('resposta', ev.text);
  else if (ev.type === 'partial') $('partial').textContent = ev.text;
  else if (ev.type === 'level') $('vu').firstElementChild.style.width = ev.v + '%';
  else if (ev.type === 'hearing') { hearing = ev.on; render(); }
  else if (ev.type === 'cue') play(ev.name);
  else if (ev.type === 'ask') { asking = !!ev.ask; render(); }
  else if (ev.type === 'stopped') add('aviso', ev.reason || 'Sessão encerrada.');
  else if (ev.type === 'micError') {
    const el = add('erro', ev.text + ' ');
    if (ev.code === 'privacidade' || ev.code === 'microfone') {
      const b = document.createElement('button');
      b.textContent = 'Abrir configurações do Windows';
      b.onclick = () => act('speechSettings', ev.code);
      el.append(b);
    }
  }
});

// ------------------------------------------------------------ botões
$('btn-start').onclick = () => act('start');
engines.forEach((b, i) => {
  b.onclick = () => act('engine', b.dataset.engine);
  b.onkeydown = (e) => { if (/^Arrow/.test(e.key)) { const other = engines[1 - i]; other.focus(); other.click(); } };
});
// o ✕ aparece onde estava o Interromper: o segundo clique de um clique duplo não pode encerrar a sessão
$('btn-stop').onclick = $('mini-stop').onclick = () => { if (Date.now() - interruptedAt > 800) act('stop'); };
for (const b of [$('btn-int'), $('mini-int')]) {
  const go = () => { interruptedAt = Date.now(); act('interrupt'); };
  // já no apertar: uma ação do assistente pode levar o mouse embora antes de o usuário soltar o botão
  b.addEventListener('pointerdown', (e) => { if (e.button === 0) go(); });
  b.addEventListener('click', (e) => { if (e.detail === 0) go(); }); // teclado
}
$('btn-mic').onclick = () => act('mic', !mic);
$('btn-min').onclick = () => act('open', false);
$('btn-sounds').onclick = () => { sounds = !sounds; if (sounds) play('pronto'); else if (playing) playing.stop(); act('sounds', sounds); render(); };
$('ap-yes').onclick = () => approval && act('approve', approval.id, 'uma');
$('ap-always').onclick = () => approval && act('approve', approval.id, 'sempre');
$('ap-no').onclick = () => approval && act('approve', approval.id, 'nao');
$('btn-cfg').onclick = () => showConfig($('config').hidden);
$('cfg-back').onclick = () => showConfig(false);
$('cfg-all').onclick = async () => { await act('revokeAll'); loadConfig(); };
$('text').addEventListener('pointerdown', () => act('focus'));
$('text').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target.value.trim()) return;
  act('text', e.target.value);
  e.target.value = '';
  e.target.blur();
});

// arrastar pelo botão ou pelo cabeçalho; sem movimento, é clique
function draggable(el, onClick) {
  let from = null, moved = false;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.target !== el && e.target.closest('button'))) return;
    from = { x: e.screenX, y: e.screenY }; moved = false;
    el.setPointerCapture(e.pointerId); act('dragStart');
  });
  el.addEventListener('pointermove', (e) => {
    if (!from) return;
    if (!moved && Math.hypot(e.screenX - from.x, e.screenY - from.y) < 5) return;
    moved = true; act('dragMove');
  });
  const end = () => { if (from && moved) act('dragEnd'); from = null; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  if (onClick) el.addEventListener('click', () => { if (!moved) onClick(); moved = false; });
}
draggable($('orb'), () => act('open', true));
draggable($('head'));
document.addEventListener('contextmenu', (e) => { e.preventDefault(); act('menu'); });

act('ready').then((r) => { state = r.state; sounds = r.cfg.sounds; showEngine(r.cfg.engine); setOpen(r.open); render(); });
