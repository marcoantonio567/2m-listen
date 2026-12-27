// A janela do 2M Listen: a conversa e as configurações em módulos (settings.js), os controles da sessão sempre à vista e a confirmação.
// As preferências ficam num rascunho até Salvar; o que é ação (revogar, esquecer, apagar) vale na hora, com um segundo clique quando apaga tudo.
const $ = (id) => document.getElementById(id);
const act = (name, ...args) => window.assistant.do(name, ...args);
const LABEL = { parada: 'Assistente parado', iniciando: 'Iniciando…', pronta: 'Sessão ativa', trabalhando: 'Controlando o computador' };
const ENGINE_NAME = { claude: 'Claude', codex: 'Codex' };

let state = 'parada', stopping = false, interruptedAt = 0, mic = false, micNote = '', hearing = false, sounds = true, approval = null, asking = false;
let claudeModels = [], keys = [];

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

function showEngine(engine) {
  for (const el of document.querySelectorAll('.ai')) el.textContent = ENGINE_NAME[engine] || 'Claude';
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
  const busy = state !== 'parada';
  if (update.version) {
    $('up-text').textContent = update.updating ? `Atualizando para a versão ${update.version}. O app vai fechar e abrir de novo.`
      : `O 2M Listen precisa ser atualizado: versão ${update.version} disponível (você usa a ${update.running}).${busy ? ' Encerre a sessão para atualizar.' : ''}`;
    $('up-go').disabled = busy || update.updating;
  }
  $('about-go').hidden = !update.version;
  $('about-go').disabled = busy || !!update.updating;
  $('about-update').textContent = update.version ? $('up-text').textContent : 'Nenhuma versão nova encontrada. O app confere ao abrir e a cada 30 minutos.';
}
function showApproval(a) {
  if (a?.id === approval?.id) return;
  approval = a;
  $('approval').hidden = !a;
  document.body.classList.toggle('asking', !!a);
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
  showHeard(a.heard);
  // evita aceitar sem querer um clique que já estava a caminho
  $('ap-yes').disabled = $('ap-always').disabled = true;
  readyAt = Date.now() + 700;
  setTimeout(() => { if (approval === a) allowButtons(); }, 700);
  showKeys();
}
// Numa ação de risco, o pedido como foi ouvido, com Corrigir. Corrigir recusa a ação e refaz o pedido com o texto certo (session.correct):
// enquanto o campo está aberto, Permitir fica desligado, para um Enter ou um Ctrl+Alt+O não permitirem o que está sendo corrigido.
let readyAt = 0;
const fixing = () => !$('ap-fixing').hidden;
function allowButtons() { $('ap-yes').disabled = $('ap-always').disabled = fixing() || Date.now() < readyAt; }
function showHeard(h) {
  $('ap-heard').hidden = !h;
  openFix(false);
  if (!h) return;
  $('ap-said').textContent = `${h.voice ? 'Entendi da sua fala' : 'Seu pedido'}: “${h.text}”`;
  $('ap-fix').textContent = h.voice ? 'Ouvi errado? Corrigir o pedido' : 'Corrigir o pedido';
}
function openFix(on, focus = false) {
  $('ap-fixing').hidden = !on;
  $('ap-fix').hidden = on;
  $('ap-fix').setAttribute('aria-expanded', String(on));
  if (on) {
    $('ap-fix-text').value = approval?.heard?.text || '';
    $('ap-fix-note').textContent = 'Enter refaz o pedido com este texto, e a ação acima não é feita. Esc volta. Por voz: “eu disse …”.';
    if (focus) { $('ap-fix-text').focus({ preventScroll: true }); $('ap-fix-text').select(); }
  }
  allowButtons();
  measure();
  showKeys();
}
// a mesma conta do heard.same(): acentos, maiúsculas e pontuação não contam
const words = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sameText = (a, b) => words(a) === words(b);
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
  if (approval && fixing()) { $('ap-keys').textContent = 'Corrigindo o pedido: Permitir fica desligado até você voltar.'; return; }
  $('ap-keys').textContent = `Ctrl+Alt+O: ${$('ap-yes').textContent}` + (on ? ` · Enter: ${(cardButton() || $('ap-yes')).textContent} · Esc: Recusar` : '');
}

// ------------------------------------------------------------ módulos (settings.js)
const el = (tag, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
const when = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
let current = '', lastSettings = 'ia';
const tabs = MODULES.map((m) => {
  const b = el('button');
  b.id = 'tab-' + m.id; b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'view-' + m.id); b.dataset.module = m.id;
  b.append(el('span', m.label));
  b.onclick = () => go(m.id);
  b.onkeydown = (e) => {
    const i = navKey(e.key, MODULES.indexOf(m), MODULES.length);
    if (i < 0) return;
    e.preventDefault(); go(MODULES[i].id, { focus: true });
  };
  return b;
});
$('tabs').replaceChildren(...tabs);
// a lista fica de lado na janela larga e no alto na estreita (ui.css)
new ResizeObserver(() => $('tabs').setAttribute('aria-orientation', getComputedStyle($('tabs')).flexDirection === 'row' ? 'horizontal' : 'vertical')).observe($('panel'));

const LOADERS = {
  ia: () => Promise.all([loadModels(), loadAgents()]),
  acoes: () => Promise.all([loadShortcuts(), loadCommands(), loadAbout()]),
  privacidade: () => Promise.all([loadConfig(), loadContext(), loadAbout()]),
  geral: () => loadAbout(),
};
// at: o id de um título para onde rolar; focus: levar o teclado à aba
function go(id, { focus = false, at = '' } = {}) {
  if (!MODULES.some(m => m.id === id)) id = 'conversa';
  const changed = id !== current;
  current = id;
  if (id !== 'conversa') lastSettings = id;
  for (const t of tabs) { const on = t.dataset.module === id; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; }
  for (const m of MODULES) $('view-' + m.id).hidden = m.id !== id;
  document.body.classList.toggle('settings', id !== 'conversa');
  const tab = $('tab-' + id);
  if (focus) tab.focus();
  tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (id !== 'acoes') editing = '';
  if (id === 'conversa') $('log').scrollTop = $('log').scrollHeight;
  else if (changed && !at) $('view-' + id).scrollTop = 0;
  return Promise.resolve(LOADERS[id]?.()).then(() => { if (at) $(at)?.scrollIntoView({ block: 'start' }); });
}

// ------------------------------------------------------------ rascunho: Salvar e Cancelar
const draft = new Draft({});
const MODEL_KEYS = ['engine', 'claudeModel', 'codexModel', 'codexEffort', 'fast'];
function tell(r) { if (!r) return; $('mdl-msg').textContent = r.text || ''; $('mdl-msg').classList.toggle('bad', !r.ok); }
async function loadSettings() { draft.sync(await act('settings')); renderDraft(); }
function change(key, v) {
  if (!draft.set(key, v)) return;
  renderDraft();
  if (MODEL_KEYS.includes(key)) loadModels();
}
function applyScale() {
  document.documentElement.style.setProperty('--scale', String((draft.value('textSize') || 100) / 100)); // dá para ver antes de salvar
  measure();
}
// Rádios de verdade: as setas escolhem dentro do grupo e o leitor de tela diz qual está marcado. Redesenha sem perder o foco do teclado.
function radios(box, name, list, pick) {
  const f = document.activeElement, keep = f && box.contains(f) ? f.value : null;
  box.replaceChildren(box.querySelector('legend'), ...list.map((o) => {
    const label = el('label', '', 'pick' + (o.unsaved ? ' unsaved' : '')), input = document.createElement('input'), span = el('span');
    input.type = 'radio'; input.name = name; input.value = o.value; input.checked = !!o.on; input.disabled = !!o.off;
    input.onchange = () => { if (input.checked) pick(o.value); };
    span.append(el('b', o.label));
    if (o.text) span.append(el('small', o.text, o.bad ? 'bad' : ''));
    label.append(input, span);
    return label;
  }));
  if (keep !== null) [...box.querySelectorAll('input')].find(i => i.value === keep)?.focus();
}
const checks = [['fast', 'fast'], ['sounds', 'sounds'], ['ctx', 'context'], ['ctx-tabs', 'tabs'], ['cap-contrast', 'captionContrast']];
// as opções de uma preferência, com a marca de “não salvo” na escolhida
const options = (key, list) => list.map(([value, label, text = '']) => ({ value: String(value), label, text, on: draft.value(key) === value, unsaved: draft.value(key) === value && draft.changed(key) }));
const PLACE_LABELS = { auto: ['Automática', 'Onde tapa menos conteúdo, ao lado do elemento de que fala.'], baixo: ['Sempre embaixo', 'No centro, na parte de baixo da tela.'], cima: ['Sempre em cima', 'No centro, na parte de cima da tela.'] };
const TIME_TEXTS = { 1: 'padrão', 0: 'some só no × ou com um pedido novo' };
function renderCaption() {
  radios($('cap-sizes'), 'legenda', options('captionSize', CAPTION_SIZES.map(n => [n, `${n}%`, n === 100 ? 'padrão' : ''])), v => change('captionSize', Number(v)));
  radios($('cap-times'), 'tempo', options('captionTime', CAPTION_TIMES.map(t => [t, timeLabel(t), TIME_TEXTS[t] || ''])), v => change('captionTime', Number(v)));
  radios($('cap-places'), 'posicao', options('captionPlace', CAPTION_PLACES.map(p => [p, ...PLACE_LABELS[p]])), v => change('captionPlace', v));
  $('cap-preview').style.setProperty('--cap', String((draft.value('captionSize') || 100) / 100));
  $('cap-preview').classList.toggle('contrast', !!draft.value('captionContrast'));
}
function renderDraft() {
  for (const [id, key] of checks) { $(id).checked = !!draft.value(key); $(id).closest('label').classList.toggle('unsaved', draft.changed(key)); }
  $('ctx-tabs').disabled = !draft.value('context') && !draft.value('tabs');
  radios($('sizes'), 'tamanho', TEXT_SIZES.map(n => ({ value: String(n), label: `${n}%`, text: n === 100 ? 'padrão' : '', on: draft.value('textSize') === n, unsaved: draft.value('textSize') === n && draft.changed('textSize') })), v => change('textSize', Number(v)));
  renderCaption();
  radios($('claude-models'), 'claude', claudeModels.map(([id, label]) => ({ value: id, label, on: draft.value('claudeModel') === id, unsaved: draft.value('claudeModel') === id && draft.changed('claudeModel') })), v => change('claudeModel', v));
  renderAgents();
  applyScale();
  for (const t of tabs) {
    const n = draft.count(t.dataset.module);
    t.querySelector('.badge')?.remove();
    if (n) { const b = el('span', String(n), 'badge'); b.setAttribute('aria-label', n > 1 ? `${n} alterações não salvas` : '1 alteração não salva'); t.append(b); }
  }
  const n = draft.dirty;
  document.body.classList.toggle('dirty', !!n);
  $('dirty').textContent = n ? (n > 1 ? `${n} alterações não salvas` : '1 alteração não salva') : 'Nenhuma alteração por salvar';
  $('save').disabled = $('cancel').disabled = !n;
}
async function save() {
  if (!draft.dirty) return true;
  $('save').disabled = true;
  const r = await act('saveSettings', draft.changes());
  draft.commit(r.saved, r.failed);
  sounds = r.saved.sounds; showEngine(r.saved.engine);
  tell(r); render(); renderDraft(); loadModels();
  if (current === 'privacidade') loadContext();
  return r.ok;
}
function cancel() {
  if (!draft.dirty) return;
  draft.discard(); renderDraft(); loadModels();
  tell({ ok: true, text: 'Alterações descartadas.' });
}
// fechar com alterações não salvas: pergunta antes
function showLeaving(on) {
  $('leaving').hidden = !on;
  document.body.classList.toggle('leaving', on);
  if (on) $('leave-save').focus();
}
function closeWindow() {
  if (draft.dirty) { if ($('leaving').hidden) showLeaving(true); return; }
  act('open', false);
}

// ------------------------------------------------------------ Inteligência Artificial: agentes, modelo e esforço (models.js)
let asked = false; // já tentou buscar a lista sozinho nesta abertura do app
let agentList = [];
async function loadAgents(again = false) { agentList = await act('agents', again); renderAgents(); }
function renderAgents() {
  const who = { claude: 'Claude, da Anthropic', codex: 'Codex, da OpenAI' };
  radios($('agents'), 'ia', agentList.map(a => ({
    value: a.id, label: who[a.id] || a.label, bad: !a.found, on: draft.value('engine') === a.id, unsaved: draft.value('engine') === a.id && draft.changed('engine'),
    text: a.found ? `Programa “${a.id}” encontrado: ${a.path}` : `Programa “${a.id}” não encontrado neste computador. Instale-o e entre na sua conta para usar esta IA.`,
  })), v => change('engine', v));
}
const draftChoice = () => Object.fromEntries(MODEL_KEYS.map(k => [k, draft.value(k)]));
async function loadModels() {
  const v = await act('models', draftChoice());
  $('using').textContent = (v.fast ? '⚡ ' : '') + v.line + (v.swapped ? ' · trocado no último pedido' : '');
  if (current !== 'ia') return;
  const r = v.report, seen = r.none ? 'não informado (nenhum pedido ainda)' : r.confirmed;
  const rows = [['IA', r.ia], ['Solicitado', r.asked], r.later && ['Depois', r.later], ['Padrão', r.standard], v.engine === 'codex' && ['Na sessão', r.session], ['Confirmado', seen, r.fallback], ['Fonte', r.source || 'nenhum evento confirmou'], r.at && ['Pedido de', r.at]].filter(Boolean);
  $('mdl-diag').replaceChildren(...rows.flatMap(([k, t, changed]) => [el('dt', k), el('dd', t, changed ? 'changed' : '')]));
  $('mdl-diag-note').textContent = [...r.notes, v.engine === 'codex' ? '“Na sessão” é o que o Codex anotou do pedido; não prova qual modelo respondeu. Ele só avisa o modelo efetivo quando troca o que foi pedido, e não informa o esforço efetivo.' : 'O modelo confirmado vem em cada resposta do Claude; o esforço não é informado.'].join(' ') + (draft.dirty ? ' Mostra o que está salvo, não as alterações por salvar.' : '');
  // as escolhas, como ficariam com o rascunho
  const p = v.preview || v, effort = draft.value('codexEffort'), model = draft.value('codexModel');
  if (effort && p.at && !p.efforts.some(e => e.id === effort)) { // o modelo escolhido não aceita o esforço: volta ao padrão, como o app faria ao salvar
    tell({ ok: true, text: 'O modelo escolhido não aceita aquele esforço: o esforço voltou ao padrão.' });
    return change('codexEffort', '');
  }
  $('mdl-when').textContent = p.when;
  const mark = (key, value) => draft.value(key) === value && draft.changed(key);
  radios($('mdl-profiles'), 'perfil', p.profiles.map(x => ({ value: x.effort, label: x.label, text: x.ok || !p.at ? x.text : 'Este modelo não aceita este esforço.', on: x.on, off: !x.ok, unsaved: x.on && draft.changed('codexEffort') })), e => change('codexEffort', e));
  radios($('mdl-efforts'), 'esforco', [{ value: '', label: `Padrão (${p.standard.effort})`, text: 'O padrão do 2M Listen: em tarefas faladas, a demora pesa mais.', on: !effort, unsaved: mark('codexEffort', '') },
    ...p.efforts.map(e => ({ value: e.id, label: e.label[0].toUpperCase() + e.label.slice(1), text: e.description, on: effort === e.id, unsaved: mark('codexEffort', e.id) }))], e => change('codexEffort', e));
  $('mdl-ultra').textContent = p.ultra;
  radios($('mdl-models'), 'modelo', [{ value: '', label: `${p.fast ? 'Automático' : 'Padrão do Codex'} (${p.standard.model})`, text: p.fast ? 'O escolhido pelo modo rápido, próprio para usar o computador.' : 'Acompanha o que o Codex indicar para a sua conta.', on: !model, unsaved: mark('codexModel', '') },
    ...p.models.map(m => ({ value: m.id, label: m.label, text: m.description + (m.retires ? ` Sai do ar em ${new Date(m.retires).toLocaleDateString('pt-BR')}.` : ''), on: model === m.id, unsaved: mark('codexModel', m.id) }))], m => change('codexModel', m));
  $('mdl-at').textContent = p.at ? `Lista informada pelo Codex em ${when(p.at)}.` : 'A lista de modelos do Codex ainda não foi recebida. Ela chega quando uma sessão com ele começa, ou em Atualizar lista.';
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

// ------------------------------------------------------------ Privacidade e permissões
async function loadContext() {
  const c = await act('context');
  $('ctx-text').textContent = c.sent || 'Nada ainda.';
}
async function loadConfig() {
  const list = await act('permissions');
  $('cfg-note').textContent = list.length ? 'O assistente faz isto sem perguntar. Excluir, pagar, comprar, enviar e outras ações de risco sempre pedem confirmação. Revogar vale na hora.' : 'Nada foi liberado. Quando escolher “Permitir sempre” numa confirmação, aparece aqui.';
  $('cfg-all').hidden = !list.length;
  $('cfg-list').replaceChildren(...list.map(({ key, label, em }) => {
    const li = el('li'), text = el('div', label), b = el('button', 'Revogar');
    text.append(el('small', em ? 'Liberado em ' + new Date(em).toLocaleDateString('pt-BR') : ''));
    b.setAttribute('aria-label', 'Revogar: ' + label);
    b.onclick = async () => { await act('revoke', key); loadConfig(); loadSettings(); };
    li.append(text, b);
    return li;
  }));
}
let about = null;
async function loadAbout() {
  about = await act('about');
  $('about').replaceChildren(el('dt', 'Em uso'), el('dd', `${about.version} (${about.packaged ? 'instalada' : 'aberta pela pasta do projeto'})`));
  $('data-path').textContent = about.data;
  $('rec-note').textContent = about.recipes
    ? `${about.recipes} ${about.recipes > 1 ? 'receitas guardadas' : 'receita guardada'}: tarefas que já deram certo e são repetidas sem consultar a IA quando você faz o mesmo pedido, com as mesmas confirmações.`
    : 'Nenhuma. Tarefas que dão certo podem virar receitas: o mesmo pedido é repetido sem consultar a IA, com as mesmas confirmações.';
  $('rec-clear').disabled = !about.recipes;
  showUpdate();
}

// ------------------------------------------------------------ Ações e controle: comandos lembrados (commands.js)
let editing = ''; // o que está sendo editado: a lista não é redesenhada por cima do que se escreve
async function loadCommands(edit = editing) {
  editing = edit;
  const list = await act('commands');
  if (!list.some(c => c.id === editing)) editing = '';
  $('cmd-note').textContent = list.length ? 'Ficam só neste computador, no seu usuário do Windows. São lembranças, não autorizações: ação de risco pede confirmação toda vez.' : 'Nenhum. Depois de uma tarefa que deu certo, diga “lembre deste comando”.';
  $('cmd-all').hidden = !list.length;
  $('cmd-list').replaceChildren(...list.map((c, i) => (c.id === editing ? commandForm(c) : commandItem(c, i))));
  if (editing) $('cmd-list').querySelector('.edit').scrollIntoView({ block: 'nearest' });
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
  const li = el('li', '', 'edit'), row = el('div', '', 'row start'), cancelEdit = el('button', 'Cancelar'), saveEdit = el('button', 'Salvar comando', 'primary');
  const field = (name, value) => {
    const label = el('label', name), input = document.createElement('input');
    input.type = 'text'; input.value = value; input.maxLength = 1000;
    input.addEventListener('pointerdown', () => act('focus')); // só agora tira o foco do programa em uso
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveEdit.click(); if (e.key === 'Escape') cancelEdit.click(); });
    label.append(input); li.append(label);
    return input;
  };
  const frase = field('Quando eu disser', c.frase), pedido = field('Faça', c.pedido), rest = c.campos.map(f => [f, field(f.nome, f.valor)]);
  if (c.campos.length) li.append(el('small', 'Deixe um campo vazio para apagá-lo. Mudar o que o comando faz apaga os detalhes guardados.'));
  cancelEdit.onclick = () => loadCommands('');
  saveEdit.onclick = async () => {
    // só o que mudou
    const ch = { campos: Object.fromEntries(rest.filter(([f, i]) => i.value.trim() !== f.valor).map(([f, i]) => [f.id, i.value])) };
    if (frase.value !== c.frase) ch.frase = frase.value;
    if (pedido.value !== c.pedido) ch.pedido = pedido.value;
    const r = await act('editCommand', c.id, ch);
    tell(r);
    if (r.ok) loadCommands('');
  };
  row.append(cancelEdit, saveEdit); li.append(row);
  return li;
}
// ------------------------------------------------------------ Ações e controle: atalhos de voz (shortcuts.js)
// Agem na hora, como os comandos lembrados. O mesmo formulário cria e edita.
let shortcutEdit = ''; // o id do atalho no formulário, ou '' para criar
async function loadShortcuts() {
  const v = await act('shortcuts');
  if (!v) return;
  const pick = $('vsc-action'), was = pick.value;
  if (pick.options.length !== v.actions.length) pick.replaceChildren(...v.actions.map(a => { const o = el('option', a.label); o.value = a.id; o.title = a.text; return o; }));
  if (was) pick.value = was;
  if (!v.list.some(s => s.id === shortcutEdit)) setShortcutForm(null);
  $('vsc-note').textContent = v.list.length ? `${v.list.length} de ${v.max}. Ficam só neste computador. Dá para perguntar por voz: “quais são os meus atalhos de voz?”.` : 'Nenhum ainda. Escolha uma frase e o que ela faz.';
  $('vsc-all').hidden = !v.list.length;
  $('vsc-add').disabled = !shortcutEdit && v.list.length >= v.max;
  $('vsc-list').replaceChildren(...v.list.map((s) => {
    const li = el('li', '', s.id === shortcutEdit ? 'editing' : ''), text = el('div', `“${s.frase}”`), side = el('div', '', 'side'), edit = el('button', 'Editar'), drop = el('button', 'Apagar');
    text.append(el('small', s.label));
    edit.setAttribute('aria-label', 'Editar o atalho: ' + s.frase); drop.setAttribute('aria-label', 'Apagar o atalho: ' + s.frase);
    edit.onclick = () => { setShortcutForm(s); loadShortcuts(); $('vsc-phrase').focus(); };
    drop.onclick = async () => { const r = await act('removeShortcut', s.id); tell(r); if (shortcutEdit === s.id) setShortcutForm(null); loadShortcuts(); };
    side.append(edit, drop); li.append(text, side);
    return li;
  }));
}
function setShortcutForm(s) {
  shortcutEdit = s ? s.id : '';
  if (s) { $('vsc-phrase').value = s.frase; $('vsc-action').value = s.acao; }
  $('vsc-add').textContent = s ? 'Salvar atalho' : 'Criar atalho';
  $('vsc-cancel').hidden = !s;
}
async function submitShortcut() {
  const frase = $('vsc-phrase').value, acao = $('vsc-action').value;
  const r = shortcutEdit ? await act('editShortcut', shortcutEdit, frase, acao) : await act('addShortcut', frase, acao);
  tell(r);
  if (!r.ok) { $('vsc-phrase').setAttribute('aria-invalid', 'true'); $('vsc-phrase').focus(); return; }
  $('vsc-phrase').removeAttribute('aria-invalid'); $('vsc-phrase').value = '';
  setShortcutForm(null); loadShortcuts();
}

// apagar tudo pede um segundo clique em até 4 segundos
function sure(b, again, fn) {
  const text = b.textContent;
  b.onclick = async () => {
    if (!b.dataset.sure) {
      b.dataset.sure = '1'; b.textContent = again;
      b.timer = setTimeout(() => { b.dataset.sure = ''; b.textContent = text; }, 4000);
      return;
    }
    clearTimeout(b.timer); b.dataset.sure = ''; b.textContent = text;
    await fn();
  };
}
function setMode(card) { document.body.classList.toggle('card', !!card); measure(); }

// ------------------------------------------------------------ o que vem do app
window.assistant.onEvent((ev) => {
  if (ev.type === 'status') { state = ev.state; stopping = ev.stopping; mic = ev.mic; micNote = ev.micNote; showApproval(ev.approval); render(); setMode(ev.card); }
  else if (ev.type === 'open') { setMode(ev.card); if (!ev.open) { document.activeElement?.blur(); showLeaving(false); } }
  else if (ev.type === 'allow') { if (approval?.id === ev.id && !fixing()) $('ap-yes').click(); } // desligado nos primeiros 700 ms (aí o toque não era para este pedido) e enquanto o pedido é corrigido
  else if (ev.type === 'focusApproval') { if (approval) $(fixing() ? 'ap-fix-text' : 'approval').focus({ preventScroll: true }); }
  else if (ev.type === 'update') { update = ev; showUpdate(); }
  else if (ev.type === 'config') {
    // on: configurações (o último módulo usado, ou o do lugar pedido); sem on, a conversa. command: editar um comando lembrado.
    // again: já estava aberta e só veio para a frente (ícone, atalho): fica no módulo em que estava
    const id = ev.again && current ? current : ev.command ? 'acoes' : ev.at ? moduleOf(ev.at) || lastSettings : ev.on ? lastSettings : 'conversa';
    if (current !== id) tell({ ok: true, text: '' });
    const shown = go(id, { at: ev.command ? '' : ev.at });
    if (ev.focus) (id === 'conversa' ? (state === 'parada' ? $('btn-start') : $('text')) : $('tab-' + id)).focus();
    if (ev.command) shown.then(() => loadCommands(ev.command));
  }
  else if (ev.type === 'commands') { if (current === 'acoes' && !editing) loadCommands(); }
  else if (ev.type === 'shortcuts') { if (current === 'acoes') loadShortcuts(); }
  else if (ev.type === 'settings') loadSettings(); // mudou por fora: “aumente a legenda”, por voz
  else if (ev.type === 'engine') { showEngine(ev.engine); loadSettings(); }
  else if (ev.type === 'models') { loadSettings(); loadModels(); }
  else if (ev.type === 'permissions') { loadSettings(); if (current === 'privacidade') { loadConfig(); loadContext(); } }
  else if (ev.type === 'log') add(ev.kind, ev.text);
  else if (ev.type === 'reply') add('resposta', ev.text);
  else if (ev.type === 'partial') $('partial').textContent = ev.text;
  else if (ev.type === 'level') $('vu').firstElementChild.style.width = ev.v + '%';
  else if (ev.type === 'hearing') { hearing = ev.on; render(); }
  else if (ev.type === 'cue') play(ev.name);
  else if (ev.type === 'ask') { asking = !!ev.ask; render(); }
  else if (ev.type === 'stopped') add('aviso', ev.reason || 'Sessão encerrada.');
  else if (ev.type === 'micError') {
    const box = add('erro', ev.text + ' ');
    if (ev.code === 'privacidade' || ev.code === 'microfone') {
      const b = el('button', 'Abrir configurações do Windows');
      b.onclick = () => act('speechSettings', ev.code);
      box.append(b);
    }
  }
});

// ------------------------------------------------------------ controles da sessão
$('btn-start').onclick = () => act('start');
// ao lado do Interromper: o segundo clique de um clique duplo não pode encerrar a sessão
$('btn-stop').onclick = () => { if (Date.now() - interruptedAt > 800) act('stop'); };
{
  const b = $('btn-int'), stop = () => { interruptedAt = Date.now(); act('interrupt'); };
  // já no apertar: uma ação do assistente pode levar o mouse embora antes de o usuário soltar o botão
  b.addEventListener('pointerdown', (e) => { if (e.button === 0) stop(); });
  b.addEventListener('click', (e) => { if (e.detail === 0) stop(); }); // teclado
}
$('btn-mic').onclick = () => act('mic', !mic);
$('up-go').onclick = () => act('update');
$('about-go').onclick = () => act('update');
$('btn-min').onclick = () => closeWindow();
// o 🔔 vale na hora; se havia uma mudança dos toques por salvar, ele a substitui
$('btn-sounds').onclick = () => {
  sounds = !sounds;
  if (sounds) play('pronto'); else if (playing) playing.stop();
  act('sounds', sounds);
  draft.sync({ ...draft.saved, sounds }); draft.set('sounds', sounds);
  render(); renderDraft();
};
$('using').onclick = () => go('ia', { focus: true });
$('text').addEventListener('pointerdown', () => act('focus'));
$('text').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target.value.trim()) return;
  act('text', e.target.value);
  e.target.value = '';
  e.target.blur();
});

// ------------------------------------------------------------ confirmação
// com a confirmação ativa, o foco volta ao programa em uso antes de a tarefa seguir
for (const [id, choice] of [['ap-yes', 'uma'], ['ap-always', 'sempre'], ['ap-no', 'nao']]) $(id).onclick = () => {
  if (!approval || (fixing() && choice !== 'nao')) return; // corrigindo o pedido: só dá para recusar
  const focused = inCard();
  if (focused) document.activeElement.blur(); // cada ativação vale para uma resposta só
  act('approve', approval.id, choice, focused);
};
$('approval').addEventListener('pointerdown', async (e) => {
  if (e.button !== 0 || e.target.closest('button')) return;
  await act('focusApproval');
  if (approval && !e.target.closest('input')) $('approval').focus({ preventScroll: true });
});
// Corrigir: o campo precisa do teclado, então a confirmação é ativada (como num clique nela) antes de abri-lo
$('ap-fix').onclick = async () => {
  if (!approval?.heard) return;
  await act('focusApproval');
  if (approval?.heard) openFix(true, true);
};
$('ap-fix-back').onclick = () => { openFix(false); $('ap-fix').focus({ preventScroll: true }); };
$('ap-fixing').addEventListener('keydown', (e) => { // Esc no campo ou nos botões dele: volta, sem recusar
  if (e.key !== 'Escape' || e.isComposing) return;
  e.preventDefault(); e.stopPropagation();
  $('ap-fix-back').click();
});
$('ap-fixing').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('ap-fix-text').value.trim();
  if (!approval?.heard) return;
  if (!text) { $('ap-fix-note').textContent = 'Escreva o pedido certo, ou volte e recuse a ação.'; return $('ap-fix-text').focus(); }
  if (sameText(text, approval.heard.text)) { $('ap-fix-note').textContent = 'É o mesmo pedido. Mude o que foi entendido errado, ou volte e permita ou recuse.'; return $('ap-fix-text').focus(); }
  const focused = inCard();
  if (focused) document.activeElement.blur();
  act('correct', approval.id, text, focused);
});
document.addEventListener('keydown', (e) => {
  const active = !!approval && inCard();
  const does = approveKey(e, { active, button: active && !!cardButton(), ready: !$('ap-yes').disabled, editing: active && fixing() && $('ap-fixing').contains(document.activeElement) });
  if (!does) return;
  e.preventDefault();
  if (does !== 'ignorar') $(does === 'permitir' ? 'ap-yes' : 'ap-no').click();
}, true);
// saiu para outra janela: ao voltar, é preciso ativar de novo
window.addEventListener('blur', () => { if ($('approval').contains(document.activeElement)) document.activeElement.blur(); showKeys(); });
for (const type of ['focusin', 'focusout']) document.addEventListener(type, () => setTimeout(showKeys));
window.addEventListener('focus', showKeys);

// ------------------------------------------------------------ configurações
for (const [id, key] of checks) $(id).onchange = (e) => change(key, e.target.checked);
$('save').onclick = () => save();
$('cancel').onclick = () => cancel();
$('leave-back').onclick = () => { showLeaving(false); $('save').focus(); };
$('leave-drop').onclick = () => { cancel(); showLeaving(false); act('open', false); };
$('leave-save').onclick = async () => { if (await save()) { showLeaving(false); act('open', false); } };
$('agents-again').onclick = async () => { await loadAgents(true); tell({ ok: true, text: 'Programas procurados de novo.' }); };
$('mdl-refresh').onclick = refreshModels;
$('mdl-reset').onclick = () => { change('codexModel', ''); change('codexEffort', ''); tell({ ok: true, text: 'Modelo e esforço do Codex no padrão. Salve para aplicar.' }); };
$('ctx-sent').ontoggle = loadContext;
$('pen').onclick = () => act('pen');
$('win-mic').onclick = $('win-mic-2').onclick = () => act('speechSettings', 'microfone');
$('win-speech').onclick = () => act('speechSettings', 'privacidade');
$('sounds-try').onclick = () => play('pronto');
$('data-open').onclick = async () => tell(await act('openData'));
sure($('runs-clear'), 'Clique de novo para limpar o registro', async () => tell(await act('clearRuns')));
sure($('cmd-all'), 'Clique de novo para esquecer todos', async () => { editing = ''; tell(await act('forgetCommands')); loadCommands(''); });
sure($('rec-clear'), 'Clique de novo para apagar as receitas', async () => { tell(await act('forgetRecipes')); loadAbout(); });
sure($('vsc-all'), 'Clique de novo para apagar todos os atalhos', async () => { setShortcutForm(null); tell(await act('clearShortcuts')); loadShortcuts(); });
$('vsc-add').onclick = () => submitShortcut();
$('vsc-cancel').onclick = () => { $('vsc-phrase').value = ''; $('vsc-phrase').removeAttribute('aria-invalid'); setShortcutForm(null); loadShortcuts(); };
$('vsc-phrase').addEventListener('pointerdown', () => act('focus')); // só agora tira o foco do programa em uso
$('vsc-action').addEventListener('pointerdown', () => act('focus'));
$('vsc-phrase').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitShortcut(); } });
// a legenda como ficaria, de verdade, na tela; nada é gravado
$('cap-try').onclick = async () => tell(await act('captionSample', Object.fromEntries(CAPTION_KEYS.map(k => [k, draft.value(k)]))));
sure($('cfg-all'), 'Clique de novo para revogar todas', async () => { await act('revokeAll'); loadConfig(); loadSettings(); tell({ ok: true, text: 'Todas as permissões foram revogadas.' }); });
sure($('quit'), 'Clique de novo para fechar o 2M Listen', () => act('quit'));
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => go(b.dataset.go, { at: b.dataset.at });

// Esc: na confirmação ativa ela recusa (acima); editando um comando ou um atalho, cancela a edição; com a pergunta de sair na tela, volta a editar; senão, fecha.
// Ctrl+S salva.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && shortcutEdit && e.target.closest?.('.vsc-form')) { e.preventDefault(); $('vsc-cancel').click(); $('vsc-phrase').focus(); return; } // editando um atalho: cancela a edição
  if (e.key === 'Escape' && !e.defaultPrevented && !e.target.closest?.('.edit')) {
    e.preventDefault();
    if (!$('leaving').hidden) { showLeaving(false); $('save').focus(); } else closeWindow();
  }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
});
document.addEventListener('contextmenu', (e) => { e.preventDefault(); act('menu'); });

go('conversa');
act('ready').then((r) => {
  state = r.state; mic = !!r.status.mic; update = r.update; sounds = r.cfg.sounds; showEngine(r.cfg.engine);
  claudeModels = r.claudeModels || []; keys = r.keys;
  draft.sync(r.settings); renderDraft();
  if (r.status.approval) showApproval(r.status.approval);
  setMode(r.card);
  $('keys').replaceChildren(...keys.flatMap(([key, what, ok]) => [el('dt', key), el('dd', ok ? what : 'em uso por outro programa', ok ? '' : 'changed')]));
  render(); loadModels();
});
