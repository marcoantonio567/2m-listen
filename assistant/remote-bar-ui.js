// O pedido de acesso remoto e, enquanto alguém controla este computador, o aviso com o botão Encerrar (remote-windows.js).
const $ = (id) => document.getElementById(id);
const act = (name, ...args) => window.assistant.do(name, ...args);
let end = 0, since = 0;

function measure() { const r = (($('ask').hidden ? $('on') : $('ask'))).getBoundingClientRect(); act('size', r.width, r.height); }
function tick() {
  if (!$('ask').hidden) $('left').textContent = `Some em ${Math.max(0, Math.ceil((end - Date.now()) / 1000))} s`;
  if (!$('on').hidden) { const s = Math.max(0, Math.floor((Date.now() - since) / 1000)), two = (n) => String(n).padStart(2, '0'); $('time').textContent = `${two(Math.floor(s / 60))}:${two(s % 60)}`; }
}
setInterval(tick, 500);

window.assistant.onEvent((ev) => {
  $('ask').hidden = ev.type !== 'ask'; $('on').hidden = ev.type !== 'on';
  if (ev.type === 'ask') {
    $('ask-title').textContent = `${ev.name} (${ev.peer}) quer controlar este computador`; $('ask-code').textContent = ev.code; end = Date.now() + ev.ms;
    $('yes').disabled = true; setTimeout(() => { $('yes').disabled = false; }, 700); // evita aceitar sem querer um clique que já estava a caminho
  } else { $('who').textContent = `${ev.name} (${ev.peer})`; since = ev.since || since || Date.now(); }
  tick(); measure();
});
$('yes').onclick = () => act('accept');
$('no').onclick = () => act('refuse');
// já no apertar: quem controla pode levar o mouse embora antes de o botão ser solto
$('end').addEventListener('pointerdown', (e) => { if (e.button === 0) act('end'); });
$('end').addEventListener('click', (e) => { if (e.detail === 0) act('end'); });
addEventListener('contextmenu', e => e.preventDefault());
act('ready');
