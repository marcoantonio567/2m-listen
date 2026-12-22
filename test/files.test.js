const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Files } = require('../assistant/files');

const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), '2m-files-'))), f = new Files({ cwd: dir, env: process.env }), at = (n) => path.join(dir, n);
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('cria, lê e altera; não substitui sem ter lido', async () => {
  await f.run('Write', { file_path: at('a.txt'), content: 'um\ndois\ntrês' });
  assert.strictEqual(await f.run('Read', { file_path: at('a.txt'), offset: 2, limit: 1 }), 'dois');
  await f.run('Edit', { file_path: at('a.txt'), old_string: 'três', new_string: 'quatro $&' });
  assert.strictEqual(fs.readFileSync(at('a.txt'), 'utf8'), 'um\ndois\nquatro $&');
  fs.writeFileSync(at('b.txt'), 'meu');
  await assert.rejects(f.run('Write', { file_path: at('b.txt'), content: 'x' }), /já existe/);
  await f.run('Read', { file_path: at('b.txt') }); await f.run('Write', { file_path: at('b.txt'), content: 'x' });
  assert.strictEqual(fs.readFileSync(at('b.txt'), 'utf8'), 'x');
});
test('Edit: trecho repetido, quebras de linha do Windows e arquivo em outra codificação', async () => {
  fs.writeFileSync(at('c.txt'), 'a\r\nb\r\na\r\n');
  await assert.rejects(f.run('Edit', { file_path: at('c.txt'), old_string: 'a', new_string: 'z' }), /2 vezes/);
  await f.run('Edit', { file_path: at('c.txt'), old_string: 'a\nb', new_string: 'a\nc' });
  assert.strictEqual(fs.readFileSync(at('c.txt'), 'utf8'), 'a\r\nc\r\na\r\n');
  fs.writeFileSync(at('d.txt'), Buffer.from([0x61, 0xe7, 0xe3, 0x6f]));
  await assert.rejects(f.run('Edit', { file_path: at('d.txt'), old_string: 'a', new_string: 'b' }), /UTF-8/);
});
test('caminho de rede é recusado', () => assert.rejects(f.run('Read', { file_path: '\\\\servidor\\x\\a.txt' }), /deste computador/));
test('PowerShell: acentos, erro e interrupção', async () => {
  assert.strictEqual(await f.run('PowerShell', { command: "'ação'; (Get-Location).Path" }), 'ação\r\n' + dir);
  assert.strictEqual(await f.run('PowerShell', { command: 'Write-Output "a \\"\nWrite-Output \'b "c" %PATH% ^&\\\'' }), 'a \\\r\nb "c" %PATH% ^&\\');
  await assert.rejects(f.run('PowerShell', { command: "Write-Output 'x'; exit 3" }), /saída 3\.\nx/);
  await assert.rejects(f.run('PowerShell', { command: 'Get-Item nao-existe -ErrorAction Stop' }), (e) => /nao-existe/.test(e.message) && !/CLIXML/.test(e.message));
  const c = new AbortController(), t = Date.now(), p = f.run('PowerShell', { command: 'Start-Sleep 20' }, c.signal);
  setTimeout(() => c.abort(), 300);
  await assert.rejects(p, /Interrompido/); assert.ok(Date.now() - t < 5000);
});
