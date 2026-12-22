// Janelinha de dúvida: mostra o que foi entendido e deixa escolher, completar ou cancelar.
const $ = (id) => document.getElementById(id);
const act = (name, ...args) => window.assistant.do(name, ...args);
let ask = null, typed = false;

function answer(choice) { if (!ask) return; const { id } = ask; ask = null; act('answer', id, choice); } // um clique duplo não responde a próxima
function show(a) {
  const keep = typed && document.activeElement === $('text') && ask?.kind === a.kind; // estava escrevendo e também falou: o que escreveu fica
  ask = a;
  $('question').textContent = a.question;
  $('heard').hidden = !a.heard; $('heard').lastElementChild.textContent = `“${a.heard}”`;
  $('options').replaceChildren(...a.options.map((label, i) => {
    const b = document.createElement('button'), n = document.createElement('i'), text = document.createElement('span');
    b.type = 'button'; n.textContent = i + 1; text.textContent = label;
    b.append(n, text); b.onclick = () => answer({ option: i });
    return b;
  }));
  const mine = a.kind === 'fala';
  if (!keep) { $('text').value = mine ? a.heard + ' ' : ''; typed = false; }
  $('text').placeholder = mine ? 'Complete o pedido…' : 'Ou escreva a resposta…';
  $('text').setAttribute('aria-label', $('text').placeholder);
  $('hint').textContent = mine ? 'Fale o resto ou o número da opção.' : 'Fale a resposta ou o número da opção.';
  $('card').scrollTop = 0;
  act('size', $('card').offsetWidth, $('card').scrollHeight + 2);
}
window.assistant.onEvent(({ ask: a }) => { if (a) show(a); else { ask = null; typed = false; $('text').blur(); } });
$('card').addEventListener('submit', (e) => { e.preventDefault(); const text = $('text').value.trim(); if (text) answer({ text }); });
$('cancel').onclick = () => answer(null);
$('text').addEventListener('pointerdown', () => act('focus')); // só agora tira o foco do programa em uso
$('text').addEventListener('input', () => { typed = true; if (ask) act('typing', ask.id); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') answer(null); });
act('ready');
