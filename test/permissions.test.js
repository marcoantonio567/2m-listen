// Uma confirmação só para várias ações, “Permitir sempre” e o que nunca pode ser liberado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Session } = require('../assistant/session');
const { Permissions } = require('../assistant/permissions');

const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
function make(els = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '2m-perm-')), file = path.join(dir, 'p.json');
  const sent = [], clicks = [], permissions = new Permissions(file);
  const s = new Session({ permissions, workDir: 'C:\\trabalho', overlay: { hwnd: () => 99, passThrough() {}, owns: () => false, userAt: () => '' },
    cursor: { move: async () => {}, drag() {}, effect() {} }, emit() {} });
  s.run = {}; s.state = 'trabalhando'; s.sent = 1; s.els = els;
  s.proc = { exitCode: 0, stdin: { write: l => sent.push(JSON.parse(l)) } };
  const about = { hwnd: 7, process: 'app', title: 'Loja' };
  s.desk = { close() {}, call: async (op, a) => {
    if (op === 'probe') return { ...about, ...els.find(e => e.name === a.name), match: true };
    if (op === 'list') return { ...about, els, complete: true };
    if (op === 'click') clicks.push(els.find(e => e.y === a.y).name);
    return op === 'still' ? { changed: true } : { ...about, w: 1, h: 1 };
  } };
  // uma resposta do Claude com várias ferramentas; o CLI pede uma de cada vez, a primeira antes de a resposta acabar
  const respond = (...uses) => {
    s.onMessage({ type: 'stream_event', event: { type: 'message_start' } });
    uses.forEach(([name, input], i) => s.onMessage({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'u' + i, name, input }] } }));
  };
  const stop = () => s.onMessage({ type: 'stream_event', event: { type: 'message_stop' } });
  const ask = (i, name, input) => { s.onControl('r' + i, { subtype: 'can_use_tool', tool_name: name, input, tool_use_id: 'u' + i }); };
  const got = (i) => sent.find(x => x.response?.request_id === 'r' + i)?.response.response.behavior;
  const end = () => { s.stop(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { s, sent, clicks, permissions, file, respond, stop, ask, got, end };
}
const cmd = (command) => ['PowerShell', { command }];
const write = (file_path) => ['Write', { file_path, content: 'x' }];

test('várias ações na mesma resposta: uma confirmação com todas, e um clique libera todas', async () => {
  const m = make(), uses = [cmd('New-Item a'), write('C:\\Docs\\a.txt'), cmd('Remove-Item b')];
  m.respond(...uses); m.ask(0, ...uses[0]); await tick();
  assert.strictEqual(m.s.card, null); // espera a resposta terminar para mostrar tudo
  m.stop(); await tick();
  assert.deepStrictEqual(m.s.card.items.map(i => [i.detail.split('\n')[0], !!i.always]), [['Remove-Item b', false], ['New-Item a', true], ['{', true]]);
  m.s.answer(m.s.card.id, 'uma'); await tick();
  m.ask(1, ...uses[1]); m.ask(2, ...uses[2]); await tick();
  assert.deepStrictEqual([m.got(0), m.got(1), m.got(2)], ['allow', 'allow', 'allow']);
  assert.strictEqual(m.permissions.size, 0);
  m.end();
});
test('a lista chega ao painel e sai dele de uma vez, sem mostrar pedaços', async () => {
  const m = make(), seen = [], uses = [cmd('New-Item a'), cmd('New-Item b'), cmd('New-Item c')];
  m.s.d.emit = e => { if (e.type === 'status') seen.push(e.approval ? e.approval.items.length : 0); };
  m.respond(...uses); m.stop(); m.ask(0, ...uses[0]); await tick();
  m.s.answer(m.s.card.id, 'uma'); await tick();
  assert.deepStrictEqual(seen, [3, 0]);
  m.end();
});
test('se o que vai rodar não é o que foi mostrado, pergunta de novo', async () => {
  const m = make();
  m.respond(cmd('New-Item a'), cmd('New-Item b')); m.stop(); m.ask(0, ...cmd('New-Item a')); await tick();
  m.s.answer(m.s.card.id, 'uma'); await tick();
  m.ask(1, ...cmd('New-Item OUTRO')); await tick();
  assert.strictEqual(m.got(1), undefined);
  assert.strictEqual(m.s.card.items[0].detail, 'New-Item OUTRO');
  m.end();
});
test('recusar vale para todas', async () => {
  const m = make(), uses = [cmd('New-Item a'), cmd('New-Item b')];
  m.respond(...uses); m.stop(); m.ask(0, ...uses[0]); await tick();
  m.s.answer(m.s.card.id, 'nao'); await tick(); m.ask(1, ...uses[1]); await tick();
  assert.deepStrictEqual([m.got(0), m.got(1)], ['deny', 'deny']);
  m.end();
});
test('um clique não vale para uma lista que mudou, nem para uma escolha desconhecida', async () => {
  const m = make();
  m.ask(0, ...cmd('New-Item a')); await tick();
  const old = m.s.card.id;
  m.ask(1, ...cmd('New-Item b')); await tick();
  assert.strictEqual(m.s.card.items.length, 2);
  m.s.answer(old, 'uma'); await tick();
  assert.strictEqual(m.got(0), undefined);
  m.s.answer(m.s.card.id, true); await tick();
  assert.deepStrictEqual([m.got(0), m.got(1)], ['deny', 'deny']);
  m.end();
});
test('permitir sempre: salva, não pergunta mais, e revogar volta a perguntar; risco continua perguntando', async () => {
  const m = make();
  m.respond(write('C:\\Docs\\a.txt'), cmd('Remove-Item b')); m.stop();
  m.ask(0, ...write('C:\\Docs\\a.txt')); await tick();
  m.s.answer(m.s.card.id, 'sempre'); await tick();
  assert.deepStrictEqual(new Permissions(m.file).list.map(p => p.key), ['pasta:c:\\docs']);
  m.s.forget();
  m.ask(3, ...write('C:\\Docs\\outro.txt')); await tick();
  assert.strictEqual(m.got(3), 'allow');
  m.ask(4, ...cmd('Remove-Item b')); await tick();
  assert.strictEqual(m.got(4), undefined); // foi permitido só daquela vez
  m.s.answer(m.s.card.id, 'nao');
  m.permissions.revoke('pasta:c:\\docs');
  assert.strictEqual(new Permissions(m.file).size, 0);
  m.ask(5, ...write('C:\\Docs\\outro.txt')); await tick();
  assert.strictEqual(m.got(5), undefined);
  m.end();
});
test('mexer no arquivo de permissões não libera ação de risco', async () => {
  const m = make();
  m.permissions.list = [{ key: 'powershell:Remove-Item b', label: 'x' }, { key: 'conector:mcp__x__send_message', label: 'x' }, { key: undefined, label: 'x' }];
  m.ask(0, ...cmd('Remove-Item b')); m.ask(1, 'mcp__x__send_message', {}); await tick();
  assert.strictEqual(m.s.card.items.length, 2);
  m.end();
});
test('permissões da tarefa pedidas antes: vale o que foi listado, só neste pedido; risco fica para a hora', async () => {
  const m = make();
  const p = m.s.runTool('pedir_permissoes', { itens: [
    { ferramenta: 'PowerShell', comando: 'New-Item a', descricao: 'Criar a pasta' }, { ferramenta: 'Write', arquivo: 'C:\\Docs\\a.txt', descricao: 'Criar a lista' },
    { ferramenta: 'mcp__x__send_message', descricao: 'Enviar ao Arthur' }, { ferramenta: 'Read', arquivo: 'C:\\Docs\\b.txt', descricao: 'Ler' }] });
  await tick();
  assert.strictEqual(m.s.card.items.length, 2);
  assert.deepStrictEqual(m.s.card.later, ['Enviar ao Arthur']);
  m.s.answer(m.s.card.id, 'uma');
  assert.match((await p).content[0].text, /Pode seguir.*na hora: Enviar ao Arthur/);
  m.ask(0, ...cmd('New-Item a')); m.ask(1, ...write('C:\\Docs\\a.txt')); await tick();
  assert.deepStrictEqual([m.got(0), m.got(1)], ['allow', 'allow']);
  m.ask(2, 'mcp__x__send_message', {}); m.ask(3, ...cmd('New-Item b')); m.ask(4, 'PowerShell', { command: 'New-Item a', dangerouslyDisableSandbox: true }); await tick();
  assert.deepStrictEqual([m.got(2), m.got(3), m.got(4)], [undefined, undefined, undefined]);
  m.s.answer(m.s.card.id, 'nao');
  m.s.forget(); // outro pedido
  m.ask(5, ...cmd('New-Item a')); await tick();
  assert.strictEqual(m.got(5), undefined);
  m.end();
});
const btn = (name, i) => ({ hwnd: 7, name, type: 'Button', x: 10, y: 10 * i, w: 8, h: 8 });
test('sequência na tela com vários passos de risco: uma confirmação lista todos', async () => {
  const m = make([btn('Excluir', 1), btn('Voltar', 2), btn('Enviar', 3)]);
  const p = m.s.runTool('agir', { passos: [{ acao: 'clicar', alvo: 1 }, { acao: 'clicar', alvo: 2 }, { acao: 'clicar', alvo: 3 }] });
  await tick(100);
  assert.deepStrictEqual(m.s.card.items.map(i => [i.title, i.always]), [['Clicar em “Excluir” em Loja', ''], ['Clicar em “Enviar” em Loja', '']]);
  assert.deepStrictEqual(m.clicks, []);
  m.s.answer(m.s.card.id, 'uma');
  assert.ok(!(await p).isError);
  assert.deepStrictEqual(m.clicks, ['Excluir', 'Voltar', 'Enviar']);
  // a confirmação valeu para aquela sequência, não para a próxima
  m.s.runTool('agir', { passos: [{ acao: 'clicar', alvo: 1 }] }); await tick(100);
  assert.strictEqual(m.s.card.items.length, 1);
  m.end();
});
test('passo já confirmado que virou outra coisa na tela pergunta de novo', async () => {
  const els = [btn('Excluir', 1), btn('Enviar', 2)], m = make(els), call = m.s.desk.call;
  let title = 'Loja';
  m.s.desk.call = async (op, a) => { const r = await call(op, a); if (op === 'click') title = 'Banco'; return { ...r, title }; };
  m.s.runTool('agir', { passos: [{ acao: 'clicar', alvo: 1 }, { acao: 'clicar', alvo: 2 }] });
  await tick(100); m.s.answer(m.s.card.id, 'uma'); await tick(400);
  assert.deepStrictEqual(m.s.card.items.map(i => i.title), ['Clicar em “Enviar” em Banco']);
  assert.deepStrictEqual(m.clicks, ['Excluir']);
  m.end();
});
test('arquivo de permissões quebrado não impede o app nem libera nada', () => {
  const m = make();
  fs.writeFileSync(m.file, '[{"key":1},null,{"key":"a"}]'); assert.strictEqual(new Permissions(m.file).size, 0);
  fs.writeFileSync(m.file, '{'); assert.strictEqual(new Permissions(m.file).size, 0);
  m.end();
});
