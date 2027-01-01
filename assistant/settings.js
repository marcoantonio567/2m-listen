// As preferências que a janela do 2M Listen edita com Salvar e Cancelar, e os módulos em que ela se divide.
// Serve aos dois lados: a página (ui.js) guarda o rascunho; o app (index.js) confere o que chega antes de gravar.
// Testado em test/settings.test.js.

const TEXT_SIZES = [90, 100, 115, 130, 150]; // % do tamanho do texto da janela
// A legenda (e a janelinha de dúvida) por cima dos programas: tamanho, tempo na tela, lugar e contraste (messages.js, place.js, messages-ui.js)
const CAPTION_SIZES = [100, 125, 150, 175, 200];  // % do tamanho de sempre
const CAPTION_TIMES = [1, 1.5, 2, 3, 0];          // quantas vezes o tempo de leitura; 0: fica até ser dispensada
const CAPTION_PLACES = ['auto', 'baixo', 'cima']; // auto: onde tapa menos (place.js); baixo e cima: sempre ali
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
  captionSize: (v) => CAPTION_SIZES.includes(v),
  captionTime: (v) => CAPTION_TIMES.includes(v),
  captionPlace: (v) => CAPTION_PLACES.includes(v),
  captionContrast: isBool,
};
const CAPTION_KEYS = ['captionSize', 'captionTime', 'captionPlace', 'captionContrast'];
const CAPTION_DEFAULTS = { captionSize: 100, captionTime: 1, captionPlace: 'auto', captionContrast: false };

// Os módulos, na ordem da lista. keys: as preferências de cada um (para marcar onde há alteração não salva)
const MODULES = [
  { id: 'conversa', label: 'Conversa', keys: [] },
  { id: 'ia', label: 'Inteligência Artificial', keys: ['engine', 'claudeModel', 'codexModel', 'codexEffort', 'fast'] },
  { id: 'voz', label: 'Voz e escuta', keys: ['sounds'] },
  { id: 'acoes', label: 'Ações e controle', keys: [] },
  { id: 'remoto', label: 'Acesso remoto', keys: [] },
  { id: 'aparencia', label: 'Aparência e acessibilidade', keys: ['textSize', ...CAPTION_KEYS] },
  { id: 'privacidade', label: 'Privacidade', keys: ['context', 'tabs'] },
  { id: 'geral', label: 'Geral', keys: [] },
];
// os lugares para onde o app manda a página (“Comandos lembrados…” no menu do ícone, editar um comando por voz)
const PLACES = { 'cmd-title': 'acoes', 'vsc-title': 'acoes', 'ctx-title': 'privacidade', 'mdl-title': 'ia', 'cap-title': 'aparencia', 'rem-dial': 'remoto', 'rem-code-form': 'remoto' };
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

// o que o app usa da legenda, com o padrão no lugar do que faltar ou não valer (assistente.json de versões anteriores)
const captionCfg = (c) => Object.fromEntries(CAPTION_KEYS.map(k => [k, c && FIELDS[k](c[k]) ? c[k] : CAPTION_DEFAULTS[k]]));
// “aumente a legenda”, “diminua a legenda”: o tamanho vizinho da lista, parando nas pontas
function stepSize(now, dir) {
  const i = CAPTION_SIZES.indexOf(now), at = i < 0 ? CAPTION_SIZES.indexOf(100) : i;
  return CAPTION_SIZES[Math.max(0, Math.min(CAPTION_SIZES.length - 1, at + Math.sign(dir)))];
}
const timeLabel = (t) => (t === 0 ? 'Até eu dispensar' : t === 1 ? 'Normal' : `${String(t).replace('.', ',')} vezes mais`);

// teclas da lista de módulos (vertical na janela larga, horizontal na estreita): devolve o índice do módulo seguinte, ou -1
function navKey(key, at, n) {
  if (key === 'ArrowDown' || key === 'ArrowRight') return (at + 1) % n;
  if (key === 'ArrowUp' || key === 'ArrowLeft') return (at - 1 + n) % n;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return -1;
}

if (typeof module !== 'undefined') module.exports = { FIELDS, MODULES, TEXT_SIZES, CLAUDE_MODELS, CAPTION_SIZES, CAPTION_TIMES, CAPTION_PLACES, CAPTION_KEYS, CAPTION_DEFAULTS, captionCfg, stepSize, timeLabel, clean, moduleOf, Draft, navKey };
