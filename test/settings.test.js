// As preferências da janela em módulos: o que é aceito, o rascunho de Salvar e Cancelar e a navegação pela lista de módulos.
const test = require('node:test');
const assert = require('node:assert');
const { clean, Draft, MODULES, moduleOf, navKey, FIELDS, TEXT_SIZES } = require('../assistant/settings');

const SAVED = { engine: 'claude', claudeModel: 'sonnet', codexModel: '', codexEffort: '', fast: true, sounds: true, context: true, tabs: false, textSize: 100 };

test('só passa o que é conhecido e válido', () => {
  assert.deepStrictEqual(clean({ engine: 'codex', textSize: 130, fast: false }), { engine: 'codex', textSize: 130, fast: false });
  assert.deepStrictEqual(clean({ engine: 'gpt', textSize: 17, fast: 'sim', tabs: 1, outra: true, codexModel: 'a\nb' }), {});
  assert.deepStrictEqual(clean({ claudeModel: '', codexEffort: '' }), { claudeModel: '', codexEffort: '' }, 'vazio é o padrão');
  assert.deepStrictEqual(clean({ codexModel: 'x'.repeat(201) }), {});
  for (const v of [null, undefined, 'texto', 3]) assert.deepStrictEqual(clean(v), {});
  assert.deepStrictEqual(clean(JSON.parse('{"__proto__": {"engine": "codex"}}')), {});
});

test('rascunho: só conta o que difere do salvo; voltar ao valor salvo desfaz a alteração', () => {
  const d = new Draft(SAVED);
  assert.strictEqual(d.dirty, 0);
  assert.ok(d.set('engine', 'codex'));
  assert.strictEqual(d.value('engine'), 'codex');
  assert.strictEqual(d.dirty, 1);
  assert.ok(d.set('engine', 'claude'));
  assert.strictEqual(d.dirty, 0, 'igual ao salvo não é alteração');
  assert.strictEqual(d.set('engine', 'gpt'), false, 'valor inválido não entra');
  assert.strictEqual(d.set('nada', 1), false);
  assert.strictEqual(d.dirty, 0);
});

test('cancelar descarta tudo e volta a mostrar o salvo', () => {
  const d = new Draft(SAVED);
  d.set('textSize', 150); d.set('tabs', true);
  assert.deepStrictEqual(d.changes(), { textSize: 150, tabs: true });
  d.discard();
  assert.strictEqual(d.dirty, 0);
  assert.strictEqual(d.value('textSize'), 100);
});

test('o salvo mudou por fora (menu do ícone, voz): o que ficou igual deixa de ser alteração, o resto continua', () => {
  const d = new Draft(SAVED);
  d.set('engine', 'codex'); d.set('fast', false);
  d.sync({ ...SAVED, engine: 'codex' });
  assert.deepStrictEqual(d.changes(), { fast: false });
  assert.strictEqual(d.value('engine'), 'codex');
});

test('depois de salvar, o que não foi gravado continua como alteração', () => {
  const d = new Draft(SAVED);
  d.set('textSize', 130); d.set('codexModel', 'gpt-x'); d.set('codexEffort', 'high');
  d.commit({ ...SAVED, textSize: 130 }, ['codexModel', 'codexEffort']);
  assert.deepStrictEqual(d.changes(), { codexModel: 'gpt-x', codexEffort: 'high' });
  d.commit({ ...SAVED, textSize: 130, codexModel: 'gpt-x', codexEffort: 'high' });
  assert.strictEqual(d.dirty, 0);
});

test('cada preferência pertence a um módulo, e as marcas de alteração contam por módulo', () => {
  const owned = MODULES.flatMap(m => m.keys);
  assert.deepStrictEqual([...owned].sort(), Object.keys(FIELDS).sort(), 'nenhuma fica sem módulo nem em dois');
  assert.strictEqual(new Set(owned).size, owned.length);
  const d = new Draft(SAVED);
  d.set('engine', 'codex'); d.set('codexEffort', 'high'); d.set('context', false);
  assert.strictEqual(d.count('ia'), 2);
  assert.strictEqual(d.count('privacidade'), 1);
  assert.strictEqual(d.count('conversa'), 0);
});

test('os módulos pedidos existem, com a IA logo depois da conversa', () => {
  assert.deepStrictEqual(MODULES.map(m => m.id), ['conversa', 'ia', 'voz', 'acoes', 'aparencia', 'privacidade', 'geral']);
  assert.strictEqual(MODULES[1].label, 'Inteligência Artificial');
  assert.ok(TEXT_SIZES.includes(100));
});

test('os lugares que o app pede (menu do ícone, voz) levam ao módulo certo', () => {
  assert.strictEqual(moduleOf('cmd-title'), 'acoes');
  assert.strictEqual(moduleOf('ctx-title'), 'privacidade');
  assert.strictEqual(moduleOf('cfg-title'), '', 'a lista de permissões liberadas não existe mais');
  assert.strictEqual(moduleOf('mdl-title'), 'ia');
  assert.strictEqual(moduleOf('geral'), 'geral');
  assert.strictEqual(moduleOf('nada'), '');
});

test('setas, Home e End na lista de módulos; ela dá a volta', () => {
  assert.strictEqual(navKey('ArrowDown', 0, 7), 1);
  assert.strictEqual(navKey('ArrowRight', 6, 7), 0);
  assert.strictEqual(navKey('ArrowUp', 0, 7), 6);
  assert.strictEqual(navKey('ArrowLeft', 3, 7), 2);
  assert.strictEqual(navKey('Home', 4, 7), 0);
  assert.strictEqual(navKey('End', 1, 7), 6);
  for (const key of ['Enter', 'Tab', 'a', ' ']) assert.strictEqual(navKey(key, 2, 7), -1, key);
});
