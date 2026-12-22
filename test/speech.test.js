const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { Joiner, download, LANGUAGE } = require('../assistant/speech-local');
const { voiceCommand } = require('../assistant/gate');

const clip = (n = 20000) => new Float32Array(n);
function make(texts) {
  const out = [], st = { talking: false };
  const j = new Joiner({ decode: async () => texts.shift(), talking: () => st.talking, emit: e => out.push(e) });
  return { j, out, st };
}
test('uma pausa no meio não corta o pedido em dois', async () => {
  const { j, out, st } = make(['Abra o Gmail', 'e procure o e-mail do Arthur.']);
  st.talking = true; await j.push(clip(), 100);
  assert.strictEqual(out.length, 0);
  st.talking = false; await j.push(clip(), 200);
  assert.deepStrictEqual(out, [{ ev: 'final', text: 'Abra o Gmail e procure o e-mail do Arthur.', at: 100 }]);
});
test('se o resto era só ruído, o que já foi dito não se perde', async () => {
  const { j, out, st } = make(['Abra o Gmail']);
  st.talking = true; await j.push(clip(), 1);
  st.talking = false; j.flush();
  assert.strictEqual(out[0].text, 'Abra o Gmail');
});
test('“pare” sai na hora, mesmo com a pessoa ainda falando', async () => {
  const { j, out, st } = make(['Pare agora.']);
  st.talking = true; await j.push(clip(), 1);
  assert.strictEqual(out[0].text, 'Pare agora.');
});
test('o idioma do reconhecimento é português, fixo', () => assert.strictEqual(LANGUAGE, 'pt'));
test('ruído e vazio não viram pedido', async () => {
  for (const t of ['', 'Hum.', '...']) { const { j, out } = make([t]); await j.push(clip(), 1); assert.deepStrictEqual(out.map(e => e.ev), ['rejected'], t); }
});
test('comandos como o modelo local os escreve', () => {
  for (const t of ['Pare.', 'Party.', 'Pari', 'Padre.', 'Body.', 'Parás.', 'Para', 'Não?', 'No?', 'Cancela!', 'Pare, por favor.']) assert.strictEqual(voiceCommand(t), 'parar', t);
  for (const t of ['Encerrar seção.', 'Encerrar a sessão.']) assert.strictEqual(voiceCommand(t), 'encerrar', t);
  for (const t of ['Abra o party no Gmail', 'Para o Arthur, escreva um e-mail', 'Sim.', 'Não abra esse']) assert.strictEqual(voiceCommand(t), null, t);
});
test('download: continua de onde parou, confere o hash e recusa arquivo adulterado', async () => {
  const body = crypto.randomBytes(5000), sha = crypto.createHash('sha256').update(body).digest('hex'), ranges = [];
  const srv = http.createServer((q, r) => {
    const from = +(/bytes=(\d+)/.exec(q.headers.range || '') || [])[1] || 0; ranges.push(from);
    r.writeHead(from ? 206 : 200); r.end(body.subarray(from));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '2m-voz-')), url = `http://127.0.0.1:${srv.address().port}/`;
  try {
    fs.writeFileSync(path.join(dir, 'a.part'), body.subarray(0, 2000));
    await download(dir, () => {}, [{ name: 'a', url, size: 5000, sha }]);
    assert.deepStrictEqual(ranges, [2000]);
    assert.ok(fs.readFileSync(path.join(dir, 'a')).equals(body));
    await assert.rejects(download(dir, () => {}, [{ name: 'b', url, size: 5000, sha: 'x' }]), /corrompido/);
    assert.deepStrictEqual(fs.readdirSync(dir), ['a']);
  } finally { srv.closeAllConnections(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('“para” no meio do pedido, com pausa, não apaga o que já foi dito', async () => {
  const { j, out, st } = make(['Abra o Gmail e escreva', 'para', 'o Arthur']);
  st.talking = true; await j.push(clip(), 1); await j.push(clip(), 2);
  st.talking = false; await j.push(clip(), 3, 9);
  assert.deepStrictEqual(out, [{ ev: 'final', text: 'Abra o Gmail e escreva para o Arthur', at: 1, end: 9 }]);
});
test('quem volta a falar depois da pausa é reconhecido junto com o que já disse', async () => {
  const { j, out } = make(['Abrau.', 'Hum.', 'Abra o Gmail.', '', 'Abra o Gmail.', 'Pesquise bolos']);
  const after = async () => { await j.push(clip(), 5, 6); await j.tail; return out.at(-1); };
  assert.strictEqual((await after()).whole, undefined);
  assert.deepStrictEqual(await after(), { ev: 'final', text: '', at: 5, end: 6, whole: 'Abra o Gmail.' });
  assert.deepStrictEqual(await after(), { ev: 'rejected', text: '', at: 5 }); // barulho não acrescenta nada
  j.fresh(); assert.deepStrictEqual(await after(), { ev: 'final', text: 'Pesquise bolos', at: 5, end: 6 });
});
test('“para” descarta o que ainda estava sendo reconhecido', async () => {
  let free; const texts = ['Abra o', 'Gmail', null, 'Para.'], out = [];
  const j = new Joiner({ talking: () => false, emit: e => out.push(e.text), decode: async () => { const t = texts.shift(); if (t === null) await new Promise(r => { free = r; }); return t; } });
  await j.push(clip(), 1); await j.push(clip(), 2); await new Promise(setImmediate); await j.push(clip(), 3); free(); await j.tail;
  assert.deepStrictEqual(out, ['Abra o', 'Para.']);
});
