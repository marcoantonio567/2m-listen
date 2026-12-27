// As preferências que a janela do 2M Listen edita com Salvar e Cancelar, e os módulos em que ela se divide.
// Serve aos dois lados: a página (ui.js) guarda o rascunho; o app (index.js) confere o que chega antes de gravar.
// Testado em test/settings.test.js.

const TEXT_SIZES = [90, 100, 115, 130, 150]; // % do tamanho do texto da janela
const CLAUDE_MODELS = ['sonnet', 'opus', 'haiku', ''];
const isBool = (v) => typeof v === 'boolean';
const isText = (max) => (v) => typeof v === 'string' && v.length <= max && !/[\u0000-\u001f]/.test(v);
// o que cada preferência aceita; o resto é descartado
const FIELDS = {
  engine: (v) => v === 'claude' || v === 'codex',
  claudeModel: (v) => CLAUDE_MODELS.includes(v),
  codexModel: isText(200),
  codexEffort: isText(40),
  fast: isBool,
  sounds: isBool,
  context: isBool,
  tabs: isBool,
  textSize: (v) => TEXT_SIZES.includes(v),
};

// Os módulos, na ordem da lista. keys: as preferências de cada um (para marcar onde há alteração não salva)
const MODULES = [
  { id: 'conversa', label: 'Conversa', keys: [] },
  { id: 'ia', label: 'Inteligência Artificial', keys: ['engine', 'claudeModel', 'codexModel', 'codexEffort', 'fast'] },
  { id: 'voz', label: 'Voz e escuta', keys: ['sounds'] },
  { id: 'acoes', label: 'Ações e controle', keys: [] },
  { id: 'aparencia', label: 'Aparência e acessibilidade', keys: ['textSize'] },
  { id: 'privacidade', label: 'Privacidade e permissões', keys: ['context', 'tabs'] },
  { id: 'geral', label: 'Geral', keys: [] },
];
// os lugares para onde o app manda a página (“Comandos lembrados…” no menu do ícone, editar um comando por voz)
const PLACES = { 'cmd-title': 'acoes', 'cfg-title': 'privacidade', 'ctx-title': 'privacidade', 'mdl-title': 'ia' };
const moduleOf = (at) => PLACES[at] || (MODULES.some(m => m.id === at) ? at : '');

// só o que é conhecido e válido
function clean(changes) {
  const out = {};
  if (!changes || typeof changes !== 'object') return out;
  for (const [k, v] of Object.entries(changes)) if (Object.hasOwn(FIELDS, k) && FIELDS[k](v)) out[k] = v;
  return out;
}

// O rascunho: o que está salvo e o que o usuário mudou e ainda não salvou.
// Se o salvo muda por fora (menu do ícone, voz), o que ficou igual ao novo deixa de contar como alteração.
class Draft {
  constructor(saved = {}) { this.saved = { ...saved }; this.edits = {}; }
  value(key) { return Object.hasOwn(this.edits, key) ? this.edits[key] : this.saved[key]; }
  set(key, v) {
    if (!Object.hasOwn(FIELDS, key) || !FIELDS[key](v)) return false;
    if (v === this.saved[key]) delete this.edits[key]; else this.edits[key] = v;
    return true;
  }
  sync(saved) {
    this.saved = { ...saved };
    for (const k of Object.keys(this.edits)) if (this.edits[k] === this.saved[k]) delete this.edits[k];
  }
  get dirty() { return Object.keys(this.edits).length; }
  changed(key) { return Object.hasOwn(this.edits, key); }
  changes() { return { ...this.edits }; }
  // depois de salvar: o que não foi gravado continua como alteração
  commit(saved, failed = []) {
    const keep = failed.filter(k => this.changed(k)).map(k => [k, this.edits[k]]);
    this.saved = { ...saved }; this.edits = {};
    for (const [k, v] of keep) this.set(k, v);
  }
  discard() { this.edits = {}; }
  // quantas alterações em cada módulo
  count(mod) { return (MODULES.find(m => m.id === mod)?.keys || []).filter(k => this.changed(k)).length; }
}

// teclas da lista de módulos (vertical na janela larga, horizontal na estreita): devolve o índice do módulo seguinte, ou -1
function navKey(key, at, n) {
  if (key === 'ArrowDown' || key === 'ArrowRight') return (at + 1) % n;
  if (key === 'ArrowUp' || key === 'ArrowLeft') return (at - 1 + n) % n;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return -1;
}

if (typeof module !== 'undefined') module.exports = { FIELDS, MODULES, TEXT_SIZES, CLAUDE_MODELS, clean, moduleOf, Draft, navKey };
