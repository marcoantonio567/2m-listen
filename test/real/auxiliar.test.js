// TESTE REAL (não simulado): compila o auxiliar do Windows (assistant/helper.cs) e lê a tela deste computador pela acessibilidade do Windows.
// Só leitura: janela da frente, janelas abertas, controles, captura (fica só na memória) e foco. Nunca clica, digita, mexe o mouse nem traz janelas.
// Fica fora do npm test (e da publicação) porque depende de um Windows com área de trabalho: rode à mão com  npm run teste-real
// Áudio de verdade (microfone e reconhecimento) não tem teste automático: veja “Verificações manuais” no resumo da tarefa.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os'), path = require('path');
const helper = require('../../assistant/helper');
const context = require('../../assistant/context');

const LEITURA = new Set(['front', 'windows', 'list', 'still', 'probeFocus', 'shot']); // o que este teste pode pedir
const windows = process.platform === 'win32';

test('auxiliar do Windows de verdade: compila, lê a tela e não cai com um pedido inválido', { skip: !windows && 'só no Windows', timeout: 120000 }, async () => {
  const exe = await helper.build(path.join(os.tmpdir(), '2m-listen-teste-real'));
  let saiu = false;
  const desk = helper.start(exe, 'desktop', { onExit: () => { saiu = true; } });
  const ler = (op, a = {}) => { assert.ok(LEITURA.has(op), `${op} não é leitura`); return desk.call(op, { avoid: 0, ...a }); };
  try {
    const frente = await ler('front');
    assert.strictEqual(typeof frente.hwnd, 'number');

    const { windows: abertas } = await ler('windows');
    assert.ok(Array.isArray(abertas) && abertas.length, 'há janelas abertas');
    const linhas = context.lines(abertas, null, () => false); // o mesmo caminho do contexto que vai para a IA
    assert.ok(linhas.every(l => typeof l === 'string'));

    const lista = await ler('list', { limit: 200 });
    assert.ok(Array.isArray(lista.els));
    for (const e of lista.els) assert.ok(typeof e.type === 'string' && Number.isFinite(e.x) && Number.isFinite(e.y), JSON.stringify(e).slice(0, 200));

    const foto = await ler('shot', { screen: 0, maxW: 640 });
    assert.ok(foto.w > 0 && foto.w <= 640 && foto.h > 0 && foto.jpg.length > 100);

    await ler('still', { reset: 1 });
    const quieta = await ler('still');
    assert.strictEqual(typeof quieta.changed, 'boolean');

    assert.strictEqual(typeof (await ler('probeFocus')).hwnd, 'number');

    await assert.rejects(desk.call('operacao-que-nao-existe', {}));
    assert.strictEqual(typeof (await ler('front')).hwnd, 'number', 'continua respondendo depois do erro');
  } finally {
    desk.close();
  }
  for (const end = Date.now() + 5000; !saiu && Date.now() < end;) await new Promise(r => setTimeout(r, 50));
  assert.ok(saiu, 'o auxiliar fecha quando a entrada fecha');
});
