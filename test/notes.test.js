const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Notes, KEEP } = require('../assistant/notes');

test('grava o texto com um nome seguro, abre e guarda só os últimos; outros arquivos da pasta ficam', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '2m-textos-')), opened = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const n = new Notes(dir, async f => { opened.push(f); });
  const file = await n.show('..\\..\\Lista: "compras"/hoje?', 'pão\nleite');
  assert.strictEqual(path.dirname(file), dir); assert.match(path.basename(file), /Lista compras hoje\.txt$/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'pão\r\nleite'); assert.deepStrictEqual(opened, [file]);
  fs.writeFileSync(path.join(dir, 'meu.txt'), 'x');
  for (let i = 0; i < KEEP + 3; i++) await n.show('', 'x');
  assert.strictEqual(fs.readdirSync(dir).length, KEEP + 1); assert.ok(fs.existsSync(path.join(dir, 'meu.txt'))); assert.ok(!fs.existsSync(file));
});
