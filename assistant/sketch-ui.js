// A página da caneta (sketch.js): transforma o movimento do mouse em traços e os envia ao app, ponto a ponto, quando o botão é solto.
const $ = (id) => document.getElementById(id), all = $('all'), body = document.body;
const act = (name, ...args) => window.assistant.do(name, ...args);
let on = false, now = null; // now: { points, paths } do traço em andamento

function begin() {
  const paths = ['under', 'line'].map((cls) => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('class', cls); return p; });
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.append(...paths); all.append(g);
  return { points: [], paths };
}
function add(e) {
  for (const p of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) now.points.push({ x: p.clientX, y: p.clientY });
  const d = curve(now.points);
  for (const p of now.paths) p.setAttribute('d', d);
}
function stop() {
  if (!now) return;
  act('stroke', thin(now.points)); now = null;
  body.classList.remove('drawing'); buttons();
}
const buttons = () => { $('undo').disabled = $('wipe').disabled = !all.childElementCount; };

addEventListener('pointerdown', (e) => {
  if (!on || e.button !== 0 || e.target.closest?.('#bar')) return;
  body.setPointerCapture(e.pointerId); body.classList.add('drawing');
  now = begin(); add(e);
});
addEventListener('pointermove', (e) => { if (now) add(e); });
addEventListener('pointerup', (e) => { if (now && e.button === 0) { add(e); stop(); } });
addEventListener('pointercancel', stop);
addEventListener('contextmenu', e => e.preventDefault());
$('undo').onclick = () => { all.lastElementChild?.remove(); act('undo'); buttons(); };
$('wipe').onclick = () => { all.replaceChildren(); act('wipe'); buttons(); };
$('done').onclick = () => act('done');

window.assistant.onEvent((ev) => {
  if (ev.type === 'fade') { body.classList.add('fade'); return; }
  if (ev.type !== 'pen') return;
  if (!ev.on && now) { all.lastElementChild.remove(); now = null; body.classList.remove('drawing'); } // desligada no meio de um traço: ele não chegou ao app
  on = ev.on; body.classList.toggle('on', on);
  if (ev.clear) { all.replaceChildren(); body.classList.remove('fade'); }
  if (ev.work) { $('bar').style.left = ev.work.x + ev.work.width / 2 + 'px'; $('bar').style.top = ev.work.y + 14 + 'px'; }
  buttons();
});
