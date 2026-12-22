const test = require('node:test');
const assert = require('node:assert');
const { SOUNDS, synth, Cues } = require('../assistant/cues');

const st = (state, more) => ({ type: 'status', state, mic: true, micNote: '', approval: null, asked: false, ...more });
const said = { type: 'log', kind: 'usuario', text: 'abrir o Gmail' };
const run = (...evs) => { const c = new Cues(); return evs.map(e => c.next(e)).filter(Boolean); };

test('“pode falar” só quando o microfone está mesmo ouvindo, e uma vez só', () => {
  assert.deepStrictEqual(run(st('iniciando'), st('iniciando', { micNote: 'Preparando' }), st('pronta', { micNote: 'Preparando' })), []);
  assert.deepStrictEqual(run(st('pronta', { micNote: 'Preparando' }), st('pronta'), st('pronta')), ['pronto']);
  assert.deepStrictEqual(run(st('pronta', { mic: false })), []);
  assert.deepStrictEqual(run(st('pronta'), st('pronta', { mic: false }), st('pronta')), ['pronto', 'pronto']); // religou o microfone
});
test('um pedido: recebi, e no fim terminei ou perguntei', () => {
  assert.deepStrictEqual(run(st('pronta'), said, st('trabalhando'), { type: 'log', kind: 'acao', text: 'Clicando' }, { type: 'reply', text: 'Pronto.' }, st('pronta'), st('pronta')), ['pronto', 'ouvi', 'concluido']);
  assert.deepStrictEqual(run(said, st('trabalhando'), st('pronta', { asked: true })), ['ouvi', 'pergunta']);
});
test('confirmação toca quando aparece, não a cada mudança da lista', () => {
  assert.deepStrictEqual(run(st('trabalhando'), st('trabalhando', { approval: { id: '1' } }), st('trabalhando', { approval: { id: '1.2' } }), st('trabalhando'), st('trabalhando', { approval: { id: '3' } })), ['confirmar', 'confirmar']);
});
test('interrupção e erro não são seguidos de “terminei”; o pedido seguinte volta ao normal', () => {
  assert.deepStrictEqual(run(said, st('trabalhando'), { type: 'interrupted' }, st('trabalhando'), st('pronta'), said, st('trabalhando'), st('pronta')), ['ouvi', 'parou', 'ouvi', 'concluido']);
  assert.deepStrictEqual(run(said, st('trabalhando'), { type: 'failed' }, st('pronta')), ['ouvi', 'erro']);
});
test('microfone, fala não entendida e fim da sessão', () => {
  assert.deepStrictEqual(run({ type: 'micError' }, { type: 'log', kind: 'aviso', repeat: true }, { type: 'log', kind: 'aviso' }, st('parada'), { type: 'stopped' }), ['erro', 'repita', 'fim']);
});
test('os sons são curtos, sem estalo e agudos o bastante para não parecer voz', () => {
  for (const [name, notes] of Object.entries(SOUNDS)) {
    const pcm = synth(name, 48000);
    assert.ok(pcm.length <= 48000 * .65, name);
    assert.ok(pcm.every(x => Math.abs(x) < .5), name);
    assert.ok(Math.abs(pcm[0]) < .001 && Math.abs(pcm[pcm.length - 1]) < .001, name);
    assert.ok(notes.every(([hz]) => hz > 600), name);
  }
});
