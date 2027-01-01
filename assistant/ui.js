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
  $('btn-int').textContent = stopping ? 'Parando…' : '■ Interromper';
  $('btn-sounds').textContent = sounds ? '🔔' : '🔕';
  $('btn-sounds').setAttribute('aria-pressed', sounds);
  showUpdate();
}
// ------------------------------------------------------------ versão nova (update.js)
let update = { version: '' };
function showUpdate() {
  $('update').hidden = !update.version;
  if (!update.version) return;
  const busy = state !== 'parada' || !!update.remote;
  $('up-text').textContent = update.updating ? `Atualizando para a versão ${update.version}. O app vai fechar e abrir de novo.`
    : `O 2M Listen precisa ser atualizado: versão ${update.version} disponível (você usa a ${update.running}).${busy ? ` Encerre ${update.remote ? 'o acesso remoto' : 'a sessão'} para atualizar.` : ''}`;
  $('up-go').disabled = busy || update.updating;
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
  showKeys();
}
// O cartão da confirmação, sozinho na tela: diz ao app o tamanho de que precisa
function measure() {
  if (!document.body.classList.contains('card') || !approval) return;
  document.body.classList.add('measure');
  const r = $('panel').getBoundingClientRect();
  document.body.classList.remove('measure');
  act('size', r.width, r.height);
}
// Enter e Esc só respondem com a confirmação ativa (approve-keys.js). Ela não toma o foco ao aparecer: o usuário clica nela ou no ícone.
// Ctrl+Alt+O permite de qualquer programa (evento “allow”).
const inCard = () => document.hasFocus() && $('approval').contains(document.activeElement);
const cardButton = () => document.activeElement.closest('button');
function showKeys() {
  const on = !!approval && inCard();
  $('approval').classList.toggle('active', on);
  $('ap-keys').textContent = `Ctrl+Alt+O: ${$('ap-yes').textContent}` + (on ? ` · Enter: ${(cardButton() || $('ap-yes')).textContent} · Esc: Recusar` : '');

}
// ------------------------------------------------------------ configurações: modelo e esforço (models.js)
const el = (tag, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
const when = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
let asked = false; // já tentou buscar a lista sozinho nesta abertura do app
function tell(r) { if (!r) return; $('mdl-msg').textContent = r.text; $('mdl-msg').classList.toggle('bad', !r.ok); }
// troca os botões sem perder o foco do teclado
function picks(box, list) {
  const at = [...box.children].indexOf(document.activeElement);
  box.replaceChildren(...list.map(({ label, text, on, off, choose }) => {
    const b = el('button');
    b.append(el('b', label), el('small', text)); b.setAttribute('aria-pressed', !!on); b.disabled = !!off;
    b.onclick = async () => tell(await act('chooseModel', choose));
    return b;
  }));
  if (at >= 0) box.children[at]?.focus();
}
async function loadModels() {
  const v = await act('models');
  $('fast').checked = v.fast;
  $('using').textContent = (v.fast ? '⚡ ' : '') + v.line + (v.swapped ? ' · trocado no último pedido' : '');
  if ($('config').hidden) return;
  const r = v.report, seen = r.none ? 'não informado (nenhum pedido ainda)' : r.confirmed;
  const rows = [['IA', r.ia], ['Solicitado', r.asked], r.later && ['Depois', r.later], ['Padrão', r.standard], v.engine === 'codex' && ['Na sessão', r.session], ['Confirmado', seen, r.fallback], ['Fonte', r.source || 'nenhum evento confirmou'], r.at && ['Pedido de', r.at]].filter(Boolean);
  $('mdl-diag').replaceChildren(...rows.flatMap(([k, t, changed]) => [el('dt', k), el('dd', t, changed ? 'changed' : '')]));
  $('mdl-diag-note').textContent = [...r.notes, v.engine === 'codex' ? '“Na sessão” é o que o Codex anotou do pedido; não prova qual modelo respondeu. Ele só avisa o modelo efetivo quando troca o que foi pedido, e não informa o esforço efetivo.' : 'O modelo confirmado vem em cada resposta do Claude; o esforço não é informado. A escolha abaixo vale quando a IA for o Codex.'].join(' ');
  $('mdl-when').textContent = v.when;
  picks($('mdl-profiles'), v.profiles.map(p => ({ label: p.label, text: p.ok || !v.at ? p.text : 'Este modelo não aceita este esforço.', on: p.on, off: !p.ok, choose: { effort: p.effort } })));
  picks($('mdl-efforts'), [{ label: `Padrão (${v.standard.effort})`, text: 'O padrão do 2M Listen: em tarefas faladas, a demora pesa mais.', on: !v.choice.effort, choose: { effort: '' } }, ...v.efforts.map(e => ({ label: e.label[0].toUpperCase() + e.label.slice(1), text: e.description, on: v.choice.effort === e.id, choose: { effort: e.id } }))]);
  $('mdl-ultra').textContent = v.ultra;
  picks($('mdl-models'), [{ label: `${v.fast ? 'Automático' : 'Padrão do Codex'} (${v.standard.model})`, text: v.fast ? 'O escolhido pelo modo rápido, próprio para usar o computador.' : 'Acompanha o que o Codex indicar para a sua conta.', on: !v.choice.model, choose: { model: '' } },
    ...v.models.map(m => ({ label: m.label, text: m.description + (m.retires ? ` Sai do ar em ${new Date(m.retires).toLocaleDateString('pt-BR')}.` : ''), on: v.choice.model === m.id, choose: { model: m.id } }))]);
  $('mdl-at').textContent = v.at ? `Lista informada pelo Codex em ${when(v.at)}.` : 'A lista de modelos ainda não foi recebida.';
  $('runs').firstElementChild.textContent = `Registro de execuções (${v.runs})`;
  $('runs-clear').disabled = !v.runs;
  $('runs-list').replaceChildren(...v.recent.map((x) => {
    const li = el('li'), text = el('div', `${x.ia === 'codex' ? 'Codex' : 'Claude'} · ${x.asked}`);
    text.append(el('small', `Confirmado: ${x.confirmed}${x.fallback ? ' (trocado)' : ''}`), el('small', `${when(x.em)} · ${(x.ms / 1000).toFixed(1).replace('.', ',')} s · ${x.status}`));
    li.append(text);
    return li;
  }));
  if (!v.at && !asked) { asked = true; refreshModels(); }
}
async function refreshModels() {
  $('mdl-refresh').disabled = true; tell({ ok: true, text: 'Buscando a lista de modelos no Codex…' });
  tell(await act('refreshModels'));
  $('mdl-refresh').disabled = false;
}
// ------------------------------------------------------------ configurações: o que está sempre permitido
function showConfig(on) {
  $('config').hidden = !on; $('log').hidden = on;
  $('btn-cfg').textContent = on ? 'Conversa' : 'Configurações';
  if (!on) $('log').scrollTop = $('log').scrollHeight;
  if (on) { $('cfg-body').scrollTop = 0; tell({ ok: true, text: '' }); editing = ''; return Promise.all([loadModels(), loadConfig(), loadCommands(), loadContext(), loadRemote()]); }
}
async function loadContext() {
  const c = await act('context');
  $('ctx').checked = c.on; $('ctx-tabs').checked = c.tabs; $('ctx-tabs').disabled = !c.on && !c.tabs;
  $('ctx-text').textContent = c.sent || 'Nada ainda.';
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
// ------------------------------------------------------------ configurações: comandos lembrados (commands.js)
let editing = ''; // o que está sendo editado: a lista não é redesenhada por cima do que se escreve
async function loadCommands(edit = editing) {
  editing = edit;
  const list = await act('commands');
  if (!list.some(c => c.id === editing)) editing = '';
  $('cmd-note').textContent = list.length ? 'Ficam só neste computador, no seu usuário do Windows. São lembranças, não autorizações: ação de risco pede confirmação toda vez.' : 'Nenhum. Depois de uma tarefa que deu certo, diga “lembre deste comando”.';
  $('cmd-all').hidden = !list.length; calm($('cmd-all'), 'Esquecer todos');
  $('cmd-list').replaceChildren(...list.map((c, i) => (c.id === editing ? commandForm(c) : commandItem(c, i))));
  if (editing) $('cmd-list').querySelector('.edit').scrollIntoView();
}
function commandItem(c, i) {
  const li = el('li'), text = el('div', `${i + 1}. “${c.frase}”`), side = el('div', '', 'side'), edit = el('button', 'Editar'), forget = el('button', 'Esquecer');
  if (c.pedido !== c.frase) text.append(el('small', 'Faz: ' + c.pedido));
  if (c.resumo) text.append(el('small', 'Da outra vez: ' + c.resumo));
  if (c.contexto) text.append(el('small', 'Vale no programa: ' + c.contexto));
  if (c.faltou.length) text.append(el('small', 'Não guardado: ' + c.faltou.join(', ')));
  if (c.risco) text.append(el('small', 'Tem ação de risco: sempre pede confirmação', 'risk'));
  edit.setAttribute('aria-label', 'Editar: ' + c.frase); forget.setAttribute('aria-label', 'Esquecer: ' + c.frase);
  edit.onclick = () => loadCommands(c.id);
  forget.onclick = async () => tell(await act('forgetCommand', c.id));
  side.append(edit, forget); li.append(text, side);
  return li;
}
function commandForm(c) {
  const li = el('li', '', 'edit'), row = el('div', '', 'row'), cancel = el('button', 'Cancelar'), save = el('button', 'Salvar', 'primary');
  const field = (name, value) => {
    const label = el('label', name), input = document.createElement('input');
    input.type = 'text'; input.value = value; input.maxLength = 1000;
    input.addEventListener('pointerdown', () => act('focus')); // só agora tira o foco do programa em uso
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); if (e.key === 'Escape') cancel.click(); });
    label.append(input); li.append(label);
    return input;
  };
  const frase = field('Quando eu disser', c.frase), pedido = field('Faça', c.pedido), rest = c.campos.map(f => [f, field(f.nome, f.valor)]);
  if (c.campos.length) li.append(el('small', 'Deixe um campo vazio para apagá-lo. Mudar o que o comando faz apaga os detalhes guardados.'));
  cancel.onclick = () => loadCommands('');
  save.onclick = async () => {
    // só o que mudou
    const change = { campos: Object.fromEntries(rest.filter(([f, i]) => i.value.trim() !== f.valor).map(([f, i]) => [f.id, i.value])) };
    if (frase.value !== c.frase) change.frase = frase.value;
    if (pedido.value !== c.pedido) change.pedido = pedido.value;
    const r = await act('editCommand', c.id, change);
    tell(r);
    if (r.ok) loadCommands('');
  };
  row.append(cancel, save); li.append(row);
  return li;
}
// apagar tudo pede um segundo clique
function calm(b, text) { clearTimeout(b.timer); b.dataset.sure = ''; b.textContent = text; }
function setMode(card) { document.body.classList.toggle('card', !!card); measure(); }

window.assistant.onEvent((ev) => {
  if (ev.type === 'status') { state = ev.state; stopping = ev.stopping; mic = ev.mic; micNote = ev.micNote; showApproval(ev.approval); render(); setMode(ev.card); }
  else if (ev.type === 'open') { setMode(ev.card); if (!ev.open) document.activeElement?.blur(); }
  else if (ev.type === 'allow') { if (approval?.id === ev.id) $('ap-yes').click(); } // desligado nos primeiros 700 ms: aí o toque não era para este pedido
  else if (ev.type === 'focusApproval') { if (approval) $('approval').focus({ preventScroll: true }); }
  else if (ev.type === 'update') { update = ev; showUpdate(); }
  else if (ev.type === 'config') {
    const shown = showConfig(ev.on);
    if (ev.focus) (state === 'parada' ? $('btn-start') : $('text')).focus();
    shown?.then(() => {
      if (ev.command) return loadCommands(ev.command);
      const at = ev.at && $(ev.at); if (!at) return;
      const field = at.matches('form') && at.querySelector('input'); // um formulário: já pronto para digitar
      at.scrollIntoView({ block: field ? 'center' : 'start' });
      if (field && ev.focus) field.focus({ preventScroll: true });
    });
  }
  else if (ev.type === 'commands') { if (!$('config').hidden && !editing) loadCommands(); }
  else if (ev.type === 'engine') showEngine(ev.engine);
  else if (ev.type === 'models') loadModels();
  else if (ev.type === 'permissions') { if (!$('config').hidden) { loadConfig(); loadContext(); } }
  else if (ev.type === 'remote') { if (!$('config').hidden) loadRemote(); }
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
// ao lado do Interromper: o segundo clique de um clique duplo não pode encerrar a sessão
$('btn-stop').onclick = () => { if (Date.now() - interruptedAt > 800) act('stop'); };
{
  const b = $('btn-int'), go = () => { interruptedAt = Date.now(); act('interrupt'); };
  // já no apertar: uma ação do assistente pode levar o mouse embora antes de o usuário soltar o botão
  b.addEventListener('pointerdown', (e) => { if (e.button === 0) go(); });
  b.addEventListener('click', (e) => { if (e.detail === 0) go(); }); // teclado
}
$('btn-mic').onclick = () => act('mic', !mic);
$('up-go').onclick = () => act('update');
$('btn-min').onclick = () => act('open', false);
$('btn-sounds').onclick = () => { sounds = !sounds; if (sounds) play('pronto'); else if (playing) playing.stop(); act('sounds', sounds); render(); };
// com a confirmação ativa, o foco volta ao programa em uso antes de a tarefa seguir
for (const [id, choice] of [['ap-yes', 'uma'], ['ap-always', 'sempre'], ['ap-no', 'nao']]) $(id).onclick = () => {
  if (!approval) return;
  const focused = inCard();
  if (focused) document.activeElement.blur(); // cada ativação vale para uma resposta só
  act('approve', approval.id, choice, focused);
};
$('approval').addEventListener('pointerdown', async (e) => {
  if (e.button !== 0 || e.target.closest('button')) return;
  await act('focusApproval');
  if (approval) $('approval').focus({ preventScroll: true });
});
document.addEventListener('keydown', (e) => {
  const active = !!approval && inCard();
  const does = approveKey(e, { active, button: active && !!cardButton(), ready: !$('ap-yes').disabled });
  if (!does) return;
  e.preventDefault();
  if (does !== 'ignorar') $(does === 'permitir' ? 'ap-yes' : 'ap-no').click();
}, true);
// saiu para outra janela: ao voltar, é preciso ativar de novo
window.addEventListener('blur', () => { if ($('approval').contains(document.activeElement)) document.activeElement.blur(); showKeys(); });
for (const ev of ['focusin', 'focusout']) document.addEventListener(ev, () => setTimeout(showKeys));
window.addEventListener('focus', showKeys);
$('btn-cfg').onclick = () => showConfig($('config').hidden);
$('using').onclick = () => showConfig(true);
$('mdl-refresh').onclick = refreshModels;
$('fast').onchange = async (e) => tell(await act('fast', e.target.checked));
$('ctx').onchange = async (e) => { await act('setContext', e.target.checked); loadContext(); };
$('ctx-tabs').onchange = (e) => act('setTabs', e.target.checked);
$('ctx-sent').ontoggle = loadContext;
$('pen').onclick = () => act('pen');
$('mdl-reset').onclick = async () => tell(await act('resetModel'));
$('runs-clear').onclick = async () => tell(await act('clearRuns'));
$('cmd-all').onclick = async (e) => {
  const b = e.target;
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Clique de novo para esquecer todos'; b.timer = setTimeout(() => calm(b, 'Esquecer todos'), 4000); return; }
  editing = ''; tell(await act('forgetCommands')); loadCommands('');
};
$('cfg-all').onclick = async () => { await act('revokeAll'); loadConfig(); };
$('text').addEventListener('pointerdown', () => act('focus'));
$('text').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target.value.trim()) return;
  act('text', e.target.value);
  e.target.value = '';
  e.target.blur();
});

// Esc fecha o painel; na confirmação ele recusa (acima) e, editando um comando, cancela a edição
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !e.target.closest?.('.edit')) act('open', false); });
document.addEventListener('contextmenu', (e) => { e.preventDefault(); act('menu'); });

showConfig(false);
act('ready').then((r) => {
  state = r.state; mic = !!r.status.mic; update = r.update; sounds = r.cfg.sounds; showEngine(r.cfg.engine);
  if (r.status.approval) showApproval(r.status.approval);
  setMode(r.card);
  $('keys').replaceChildren(...r.keys.flatMap(([key, what, ok]) => [el('dt', key), el('dd', ok ? what : 'em uso por outro programa', ok ? '' : 'changed')]));
  render(); loadModels();
});
