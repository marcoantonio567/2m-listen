// A janela aberta como painel: onde ela aparece e como as preferências salvas chegam ao app.
const test = require('node:test');
const assert = require('node:assert');
const { PANEL, MIN, panelBounds, withDraft, applySettings, inside } = require('../assistant/panel');

const AREA = { x: 0, y: 0, width: 1920, height: 1040 };
const SMALL = { x: 0, y: 0, width: 1024, height: 728 };
const RIGHT = { x: 1920, y: 0, width: 1280, height: 984 };

test('da primeira vez: ampla e no meio do monitor', () => {
  const b = panelBounds(AREA, null, null);
  assert.deepStrictEqual({ width: b.width, height: b.height }, PANEL);
  assert.strictEqual(b.x, (AREA.width - PANEL.width) / 2);
  assert.strictEqual(b.y, (AREA.height - PANEL.height) / 2);
  assert.ok(inside(b, AREA));
});

test('num monitor pequeno, encolhe sem passar da borda e sem ficar menor que o mínimo', () => {
  const b = panelBounds(SMALL, null, null);
  assert.ok(inside(b, SMALL));
  assert.ok(b.width <= SMALL.width && b.width >= MIN.width);
  const tiny = { x: 0, y: 0, width: 360, height: 400 }, t = panelBounds(tiny, null, null);
  assert.ok(inside(t, tiny), 'num monitor menor que o mínimo, cabe nele');
});

test('volta ao lugar e ao tamanho da última vez', () => {
  const saved = { x: 2000, y: 40, width: 700, height: 600 };
  assert.deepStrictEqual(panelBounds(AREA, saved, RIGHT), saved);
});

test('o lugar guardado que passou da borda é trazido para dentro; grande demais, encolhe', () => {
  const b = panelBounds(AREA, { x: 1500, y: 600, width: 900, height: 700 }, AREA);
  assert.ok(inside(b, AREA));
  assert.strictEqual(b.width, 900);
  const big = panelBounds(SMALL, { x: 10, y: 10, width: 3000, height: 3000 }, SMALL);
  assert.ok(inside(big, SMALL));
});

test('se a barra de cima ficou fora (monitor que saiu, acima da tela), abre no meio do monitor em uso', () => {
  const lost = { x: 5000, y: -900, width: 800, height: 600 };
  const b = panelBounds(AREA, lost, AREA);
  assert.strictEqual(b.x, (AREA.width - PANEL.width) / 2);
  for (const bad of [{ x: NaN, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: -5, height: 10 }, 'texto']) assert.ok(inside(panelBounds(AREA, bad, AREA), AREA));
});

test('ver o rascunho não grava nada: as escolhas voltam como estavam, mesmo com erro', () => {
  const cfg = { model: 'sonnet', codexModel: '', codexEffort: 'low', fast: true, engine: 'claude' };
  const seen = withDraft(cfg, { claudeModel: 'opus', codexModel: 'gpt-x', fast: false, engine: 'codex', sounds: false }, () => ({ ...cfg }));
  assert.deepStrictEqual(seen, { model: 'opus', codexModel: 'gpt-x', codexEffort: 'low', fast: false, engine: 'claude' }, 'só o que muda o modelo; a IA vai à parte');
  assert.deepStrictEqual(cfg, { model: 'sonnet', codexModel: '', codexEffort: 'low', fast: true, engine: 'claude' });
  assert.throws(() => withDraft(cfg, { codexEffort: 'high' }, () => { throw new Error('x'); }));
  assert.strictEqual(cfg.codexEffort, 'low');
});

const recorder = (over = {}) => {
  const calls = [];
  const ops = Object.fromEntries(['textSize', 'sounds', 'context', 'tabs', 'engine', 'claudeModel', 'fast', 'codex'].map(k => [k, (v) => { calls.push([k, v]); return over[k]?.(v); }]));
  return { calls, ops };
};

test('salvar: cada preferência pela função de sempre; o modo rápido antes do modelo do Codex', () => {
  const { calls, ops } = recorder();
  const r = applySettings({ codexEffort: 'high', fast: false, engine: 'codex', textSize: 130 }, ops);
  assert.deepStrictEqual(calls, [['textSize', 130], ['engine', 'codex'], ['fast', false], ['codex', { effort: 'high' }]]);
  assert.ok(r.ok);
  assert.deepStrictEqual(r.done.sort(), ['codexEffort', 'engine', 'fast', 'textSize']);
});

test('salvar: modelo e esforço do Codex vão juntos, numa escolha só', () => {
  const { calls, ops } = recorder();
  applySettings({ codexModel: 'gpt-x', codexEffort: '' }, ops);
  assert.deepStrictEqual(calls, [['codex', { model: 'gpt-x', effort: '' }]]);
});

test('salvar: o que falha fica de fora e é dito; o resto é gravado', () => {
  const { ops } = recorder({ codex: () => ({ ok: false, text: 'Este modelo não aceita.' }), tabs: () => { throw new Error('disco cheio'); } });
  const r = applySettings({ codexModel: 'gpt-x', tabs: true, sounds: false }, ops);
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.failed.sort(), ['codexModel', 'tabs']);
  assert.deepStrictEqual(r.done, ['sounds']);
  assert.match(r.text, /não aceita/);
  assert.match(r.text, /disco cheio/);
});

test('salvar: valores inválidos não chegam às funções', () => {
  const { calls, ops } = recorder();
  const r = applySettings({ engine: 'rm -rf', textSize: 9999, tabs: 'sim' }, ops);
  assert.deepStrictEqual(calls, []);
  assert.match(r.text, /ignorados/);
  assert.deepStrictEqual(applySettings(null, ops).done, []);
});

test('salvar: a mensagem começa dizendo o que foi salvo', () => {
  const { ops } = recorder({ codex: () => ({ ok: false, text: 'Não aceita.' }) });
  assert.match(applySettings({ sounds: false }, ops).text, /^Alterações salvas\./);
  assert.match(applySettings({ sounds: false, codexModel: 'x' }, ops).text, /^Parte das alterações foi salva\. Não aceita\./);
  assert.match(applySettings({ codexModel: 'x' }, ops).text, /^Nada foi salvo\./);
  assert.match(applySettings({}, ops).text, /^Nada para salvar\./);
});

test('salvar: a legenda vai junta, numa chamada só, logo depois do tamanho do texto', () => {
  const calls = [], ops = Object.fromEntries(['textSize', 'captions', 'sounds', 'context', 'tabs', 'engine', 'claudeModel', 'fast', 'codex'].map(k => [k, (v) => { calls.push([k, v]); }]));
  const r = applySettings({ captionTime: 0, sounds: false, captionSize: 150, textSize: 115, captionPlace: 'baixo', captionContrast: true }, ops);
  assert.deepStrictEqual(calls, [['textSize', 115], ['captions', { captionSize: 150, captionTime: 0, captionPlace: 'baixo', captionContrast: true }], ['sounds', false]]);
  assert.ok(r.ok);
  calls.length = 0;
  applySettings({ captionPlace: 'meio', captionSize: 125 }, ops);
  assert.deepStrictEqual(calls, [['captions', { captionSize: 125 }]], 'o que não vale fica de fora');
});

test('salvar: se a legenda não grava, as quatro continuam como alteração', () => {
  const ops = { captions: () => { throw new Error('disco cheio'); }, sounds: () => {} };
  const r = applySettings({ captionSize: 150, captionContrast: true, sounds: false }, ops);
  assert.deepStrictEqual(r.failed.sort(), ['captionContrast', 'captionSize']);
  assert.deepStrictEqual(r.done, ['sounds']);
});
