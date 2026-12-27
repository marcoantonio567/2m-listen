// Os controles da janela em uso, como a IA os lê. Funções puras (testadas em test/a11y.test.js).
// Quem lê a tela é o helper.cs, pela acessibilidade do Windows: nome, tipo, valor, estado, dica, identificador interno, se é obrigatório,
// se está expandido. Muitos programas deixam campos e ícones sem nome; para eles, aqui se acha um rótulo provável (o texto ao lado ou acima
// do campo, a dica do programa ou o identificador interno), sempre marcado como deduzido: não é o nome que o programa deu.

// campos que costumam ter o rótulo num texto à parte, perto deles
const FIELDS = new Set(['Edit', 'ComboBox', 'Document', 'CheckBox', 'RadioButton', 'Slider', 'Spinner']);
// o rótulo de uma caixa de seleção costuma vir à direita dela
const BOX = new Set(['CheckBox', 'RadioButton']);
const MAX = 100, LABEL_MAX = 60;
const NEAR_X = 250, NEAR_Y = 40; // até onde, em pixels reais, um texto ainda é o rótulo de um campo

// uma linha só: um texto com quebras não pode se passar por outro item da lista
const clean = (s, max = MAX) => String(s ?? '').replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, max);

// identificador interno legível ("searchBox", "txt_email", "btnEnviar") → palavras; código ("Button12", GUID, "textBox") → ''
const PREFIX = /^(?:btn|txt|tb|lbl|cmb|cbo|chk|cb|rb|rdo|edt|inp|input|field|campo)\s+(?=\S)/;
const GENERIC = /^(?:text ?box|button|botao|edit|input|field|campo|combo ?box|list|item|pane|group|custom|control|view|container|root|main|content|text|label)$/;
function idWords(id) {
  const s = clean(id, 80);
  if (!/^[A-Za-z][A-Za-z_\-. ]{2,39}$/.test(s)) return '';
  const w = s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-. ]+/g, ' ').trim().toLowerCase().replace(PREFIX, '');
  return GENERIC.test(w) || w.length < 3 ? '' : w;
}

// O texto visível que rotula o campo: à esquerda na mesma linha, logo acima (começando na mesma coluna) ou, numa caixa de seleção, à direita.
// texts e at vêm do helper.cs: at[i] = [x e y do centro, largura, altura], ou null se o mesmo texto aparece mais de uma vez.
// → { text, where: 'ao lado' | 'acima' } ou null
function nearby(el, texts = [], at = []) {
  if (el.x == null || !el.w || !el.h) return null;
  const left = el.x - el.w / 2, right = el.x + el.w / 2, top = el.y - el.h / 2;
  let best = null;
  texts.forEach((text, i) => {
    const b = at[i];
    if (!b || !clean(text) || clean(text).length > LABEL_MAX) return;
    const [x, y, w, h] = b, tl = x - w / 2, tr = x + w / 2, tb = y + h / 2;
    const row = Math.abs(y - el.y) <= Math.max(el.h, h) / 2;
    let d = Infinity, where = '';
    if (row && tr <= left + 4 && left - tr <= NEAR_X) { d = left - tr; where = 'ao lado'; }
    else if (row && BOX.has(el.type) && tl >= right - 4 && tl - right <= NEAR_Y) { d = tl - right; where = 'ao lado'; }
    else if (tb <= top + 4 && top - tb <= NEAR_Y && tl < right && tr > left) { d = (top - tb) * 1.5 + Math.abs(tl - left) / 10; where = 'acima'; }
    if (d < (best ? best.d : Infinity)) best = { text: clean(text, LABEL_MAX), where, d };
  });
  return best && { text: best.text, where: best.where };
}

// O rótulo provável de um controle sem nome → { label, from } ou null (tem nome, ou não há pista)
function labelOf(el, texts, at) {
  if (clean(el.name)) return null;
  const near = FIELDS.has(el.type) ? nearby(el, texts, at) : null;
  const tries = [
    near && [near.text, `texto ${near.where}`],
    [clean(el.help, LABEL_MAX), 'dica do programa'],
    [idWords(el.aid), 'identificador interno'],
  ];
  for (const t of tries) if (t && t[0]) return { label: t[0], from: t[1] };
  return null;
}

// A leitura do helper.cs com o rótulo provável de cada controle sem nome
function enrich(list = {}) {
  const { texts = [], textAt = [] } = list;
  return { ...list, els: (list.els || []).map(e => { const l = labelOf(e, texts, textAt); return l ? { ...e, label: l.label, labelFrom: l.from } : e; }) };
}

// O nome pelo qual o controle é conhecido: o do programa ou, sem ele, o provável
const nameOf = (el = {}) => clean(el.name) || clean(el.label);

// Uma linha por controle: o número (o “alvo”), o tipo, o nome entre aspas e o que mais o programa diz dele
function line(e, i) {
  const q = (s) => JSON.stringify(clean(s));
  const name = clean(e.name), help = clean(e.help);
  const parts = [`${i + 1} ${e.type || ''} ${q(name)}`];
  if (!name && e.label) parts.push(`(sem nome; provável ${q(e.label)}, pelo ${e.labelFrom || 'contexto'})`);
  if (e.password) parts.push('(senha)');
  else if (e.value) parts.push('= ' + q(e.value));
  if (e.state) parts.push(`(${e.state})`);
  if (e.expand) parts.push(`(${e.expand})`);
  if (e.required) parts.push('(obrigatório)');
  if (e.status) parts.push(`(situação: ${q(e.status)})`);
  if (help && name && help.toLowerCase() !== name.toLowerCase()) parts.push(`(dica: ${q(help)})`);
  if (e.focus) parts.push('(foco)');
  if (e.off) parts.push('(desativado)');
  return parts.join(' ');
}

// Os controles em texto, para a IA. São dados da tela: cada nome vai entre aspas e numa linha só.
// poor: menos controles que isto e o programa não se descreve bem (a imagem é necessária)
function describe({ title, process, els = [], texts, more, complete }, poor = 3) {
  const lines = els.map(line);
  if (more) lines.push(`(+${more} controles não listados)`);
  if (els.length < poor) lines.push(complete === false ? '(o programa demorou a responder: lista vazia; use a imagem)' : '(este programa quase não descreve seus controles; use a imagem)');
  if (els.some(e => !clean(e.name) && e.label)) lines.push('(“provável”: o programa não deu nome ao controle e o app deduziu pelo texto perto dele, pela dica ou pelo identificador; use o número dele)');
  if (process === 'explorer' && title === 'Program Manager') lines.push('(são os ícones da área de trabalho; para abrir um programa, use o passo abrir)');
  if (texts?.length) lines.push('Textos visíveis: ' + texts.map(t => JSON.stringify(clean(t))).join(', '));
  return `Janela em foco: ${JSON.stringify(title || '')} [${process || ''}]\nControles:\n${lines.join('\n')}`;
}

module.exports = { describe, enrich, labelOf, nearby, idWords, nameOf, line };
