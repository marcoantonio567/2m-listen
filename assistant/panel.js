// A janela do 2M Listen aberta como painel: onde ela aparece e como as preferências salvas pela página chegam ao app.
// Sem Electron aqui, para dar para testar (test/panel.test.js); quem usa é o index.js.
const { clean, CAPTION_KEYS } = require('./settings');

const PANEL = { width: 980, height: 700 }; // da primeira vez; depois, o tamanho e o lugar em que o usuário a deixou
const MIN = { width: 400, height: 460 };   // abaixo disso, os botões essenciais não cabem
const GAP = 16;

const inside = (r, a) => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height;
const valid = (r) => !!r && ['x', 'y', 'width', 'height'].every(k => Number.isFinite(r[k])) && r.width > 0 && r.height > 0;

// area: a área útil do monitor em que ela deve abrir; saved: o lugar guardado; savedArea: a área útil do monitor em que ele está.
// O lugar guardado vale se a barra de cima dele estiver num monitor que ainda existe; ela é trazida para dentro se passar da borda.
function panelBounds(area, saved, savedArea) {
  const size = (a, want) => ({ width: Math.max(Math.min(MIN.width, a.width), Math.min(Math.round(want.width), a.width - GAP)), height: Math.max(Math.min(MIN.height, a.height), Math.min(Math.round(want.height), a.height - GAP)) });
  if (valid(saved) && savedArea && saved.y >= savedArea.y && saved.y < savedArea.y + savedArea.height - 40 && saved.x + saved.width > savedArea.x + 80 && saved.x < savedArea.x + savedArea.width - 80) {
    const s = size(savedArea, saved);
    const x = Math.min(Math.max(Math.round(saved.x), savedArea.x), savedArea.x + savedArea.width - s.width);
    const y = Math.min(Math.max(Math.round(saved.y), savedArea.y), savedArea.y + savedArea.height - s.height);
    return { x, y, ...s };
  }
  const s = size(area, PANEL);
  return { x: area.x + Math.round((area.width - s.width) / 2), y: area.y + Math.round((area.height - s.height) / 2), ...s };
}

// O que a página mostraria com o rascunho, sem gravar nada: troca as escolhas por um instante e devolve tudo como estava.
// cfg é o mesmo objeto que models.js lê. draft: { claudeModel, codexModel, codexEffort, fast } (os que vierem)
function withDraft(cfg, draft, fn) {
  const d = clean(draft), map = { claudeModel: 'model', codexModel: 'codexModel', codexEffort: 'codexEffort', fast: 'fast' };
  const was = {};
  for (const [k, key] of Object.entries(map)) if (Object.hasOwn(d, k)) { was[key] = cfg[key]; cfg[key] = d[k]; }
  try { return fn(); } finally { Object.assign(cfg, was); }
}

// Salvar: grava cada grupo de preferências com a função de sempre (ops) e diz o que não deu. Nesta ordem: o modo rápido antes do
// modelo do Codex, porque o modelo padrão depende dele. Cada op devolve nada ou { ok, text }; se lançar, aquele grupo não foi gravado.
function applySettings(raw, ops) {
  const c = clean(raw), done = [], failed = [], texts = [];
  const step = (keys, fn) => {
    const mine = keys.filter(k => Object.hasOwn(c, k));
    if (!mine.length) return;
    let r;
    try { r = fn(); } catch (e) { r = { ok: false, text: `Não consegui salvar: ${e.message}` }; }
    (r && r.ok === false ? failed : done).push(...mine);
    if (r?.text) texts.push(r.text);
  };
  step(['textSize'], () => ops.textSize(c.textSize));
  // a legenda vai junta: tamanho, tempo, lugar e contraste mudam a mesma janela
  step(CAPTION_KEYS, () => ops.captions(Object.fromEntries(CAPTION_KEYS.filter(k => Object.hasOwn(c, k)).map(k => [k, c[k]]))));
  step(['sounds'], () => ops.sounds(c.sounds));
  step(['context'], () => ops.context(c.context));
  step(['tabs'], () => ops.tabs(c.tabs));
  step(['engine'], () => ops.engine(c.engine));
  step(['claudeModel'], () => ops.claudeModel(c.claudeModel));
  step(['fast'], () => ops.fast(c.fast));
  step(['codexModel', 'codexEffort'], () => ops.codex({ ...(Object.hasOwn(c, 'codexModel') ? { model: c.codexModel } : {}), ...(Object.hasOwn(c, 'codexEffort') ? { effort: c.codexEffort } : {}) }));
  const ignored = Object.keys(raw && typeof raw === 'object' ? raw : {}).filter(k => !Object.hasOwn(c, k));
  if (ignored.length) texts.push('Valores inválidos foram ignorados.');
  const head = done.length ? (failed.length ? 'Parte das alterações foi salva.' : 'Alterações salvas.') : failed.length ? 'Nada foi salvo.' : 'Nada para salvar.';
  return { ok: !failed.length, done, failed, text: [head, ...texts].join(' ') };
}

module.exports = { PANEL, MIN, panelBounds, withDraft, applySettings, inside, valid };
