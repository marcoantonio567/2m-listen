// A legenda: as mensagens e, embaixo delas, o que está sendo ouvido ou feito agora.
const $ = (id) => document.getElementById(id), list = $('list');
const act = (name, ...args) => window.assistant.do(name, ...args);
let at = null; // última posição do mouse nesta aparição

function button(cls, text, label, run) {
  const b = document.createElement('button');
  b.className = cls; b.textContent = text; b.title = label; b.setAttribute('aria-label', label); b.onclick = run;
  return b;
}
function card(m) {
  const el = document.createElement('div'), text = document.createElement('div');
  el.className = 'msg ' + m.kind; el.dataset.id = m.id;
  text.className = 'text'; text.textContent = m.text;
  el.append(text, button('close', '×', m.offer ? 'Não, obrigado' : 'Dispensar mensagem', () => act('dismiss', m.id)));
  list.append(el);
  if (m.offer) el.append(button('go', 'Sim', 'Sim, pode fazer', () => act('accept', m.id)));
  else if (m.update) el.append(button('go', 'Atualizar', 'Atualizar o 2M Listen', () => act('update')));
  else if (m.speech) el.append(button('go', 'Abrir configurações do Windows', 'Abrir configurações do Windows', () => act('speechSettings', m.id)));
  else if (text.scrollHeight > text.clientHeight + 1) el.append(button('go', 'Ler no Bloco de Notas', 'Abrir o texto inteiro no Bloco de Notas', () => act('note', m.id))); // só quando não coube
}

// tamanho e contraste escolhidos em Aparência e acessibilidade (settings.js); a janela mede de novo logo abaixo
function restyle(style = {}) {
  document.documentElement.style.setProperty('--cap', String((Number(style.size) || 100) / 100));
  document.body.classList.toggle('contrast', !!style.contrast);
}
window.assistant.onEvent(({ items, line, style }) => {
  restyle(style);
  if (!list.children.length) at = null;
  for (const el of [...list.children]) if (!items.some(m => String(m.id) === el.dataset.id)) el.remove();
  for (const m of items) if (!list.querySelector(`[data-id="${m.id}"]`)) card(m);
  $('live').hidden = !line;
  if (line) {
    $('live').className = line.stop ? 'stop' : '';
    $('said').textContent = line.text; $('int').hidden = !line.stop; $('int').disabled = !!line.stopping;
  }
  const r = $('all').getBoundingClientRect();
  act('size', Math.ceil(r.width), Math.ceil(r.height));
});
// já no apertar: uma ação do assistente pode levar o mouse embora antes de o usuário soltar o botão
$('int').addEventListener('pointerdown', (e) => { if (e.button === 0) act('interrupt'); });
$('int').addEventListener('click', (e) => { if (e.detail === 0) act('interrupt'); });
// com o mouse em cima, a mensagem não some; mouse parado que já estava ali não conta
document.addEventListener('mousemove', (e) => {
  const p = `${e.screenX},${e.screenY}`;
  if (at && at !== p) act('hover');
  at = p;
});
act('ready');
