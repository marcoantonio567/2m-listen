// A página da janela (index.html + ui.js), sem abrir o Electron: o que o script procura existe, cada módulo é um painel acessível
// e todo controle tem nome para o leitor de tela. A janela de verdade é conferida por npm run telas.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { MODULES } = require('../assistant/settings');

const dir = path.join(__dirname, '..', 'assistant');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(dir, 'ui.js'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'ui.css'), 'utf8');
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
const tags = (name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'g'))].map(m => m[0]);
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

test('os ids não se repetem', () => {
  const all = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.deepStrictEqual(all.filter((x, i) => all.indexOf(x) !== i), []);
});

test('tudo o que o script procura por id existe na página', () => {
  const made = new Set(MODULES.flatMap(m => ['tab-' + m.id, 'view-' + m.id]).filter(x => x.startsWith('tab-'))); // as abas o script cria
  const used = [...js.matchAll(/\$\('([^']+)'\)/g)].map(m => m[1]).filter(x => !made.has(x));
  const missing = [...new Set(used)].filter(x => !ids.has(x));
  assert.deepStrictEqual(missing, []);
});

test('cada módulo tem o seu painel, ligado à aba, com um título', () => {
  for (const m of MODULES) {
    const tag = tags('section').find(t => attr(t, 'id') === 'view-' + m.id);
    assert.ok(tag, 'painel de ' + m.id);
    assert.strictEqual(attr(tag, 'role'), 'tabpanel', m.id);
    assert.strictEqual(attr(tag, 'aria-labelledby'), 'tab-' + m.id, m.id);
    const body = html.slice(html.indexOf(tag), html.indexOf('</section>', html.indexOf(tag)));
    assert.match(body, /<h2\b/, 'título em ' + m.id);
  }
  assert.match(html, /role="tablist"/);
});

test('os controles essenciais ficam fora dos módulos, sempre à vista', () => {
  const footer = html.slice(html.indexOf('<footer id="controls"'), html.indexOf('</footer>'));
  for (const id of ['btn-start', 'btn-mic', 'text', 'btn-int', 'btn-stop']) assert.match(footer, new RegExp(`id="${id}"`), id);
  const views = html.slice(html.indexOf('<div id="views">'), html.indexOf('<div id="savebar"'));
  assert.doesNotMatch(views, /id="(btn-start|btn-int|btn-stop)"/);
});

test('não há cartão de confirmação nem lista de permissões liberadas', () => {
  assert.doesNotMatch(html, /id="(approval|ap-yes|ap-no|ap-always|cfg-list|cfg-all)"|approve-keys\.js|Permitir sempre|Permitir uma vez/);
  assert.doesNotMatch(js, /showApproval|approveKey|act\('approve'|act\('permissions'|act\('revoke/);
  assert.doesNotMatch(css, /#approval|body\.card/);
});

test('todo campo tem rótulo e todo botão tem nome', () => {
  for (const tag of tags('input')) {
    const id = attr(tag, 'id');
    const labelled = attr(tag, 'aria-label') || (id && new RegExp(`<label[^>]*>\\s*<input[^>]*id="${id}"`).test(html));
    assert.ok(labelled, 'sem rótulo: ' + tag);
  }
  for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const text = m[2].replace(/<[^>]+>/g, '').trim();
    assert.ok(text || /aria-label="[^"]+"/.test(m[1]), 'botão sem nome: ' + m[0]);
    if (/^[^\p{L}\p{N}]+$/u.test(text)) assert.match(m[1], /aria-label="[^"]+"/, 'botão só com símbolo precisa de aria-label: ' + m[0]);
  }
  for (const f of tags('fieldset')) {
    const body = html.slice(html.indexOf(f), html.indexOf('</fieldset>', html.indexOf(f)));
    assert.match(body, /<legend\b/, 'grupo sem legenda: ' + f);
  }
});

test('o CSP continua sem script nem estilo de fora', () => {
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'/);
  assert.doesNotMatch(html, /<script>|\sstyle="|\son\w+="/, 'nada embutido que o CSP bloquearia');
  for (const m of html.matchAll(/<script src="([^"]+)"/g)) assert.ok(fs.existsSync(path.join(dir, m[1])), m[1]);
});

test('texto em rem (o tamanho escolhido vale para tudo) e respeito ao alto contraste e às animações do Windows', () => {
  assert.match(css, /html \{ font-size: calc\(13\.5px \* var\(--scale\)\); \}/);
  assert.doesNotMatch(css.replace(/^html \{ font-size:[^}]*\}$/m, ''), /font(?:-size)?:[^;]*\b\d+(?:\.\d+)?px/, 'tamanho de letra em px não acompanha a escala');
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@container \(max-width:/, 'janela estreita: os módulos vão para o alto');
});

test('nenhum recurso apresentado sem existir: cada ação que a página chama existe no app', () => {
  const index = fs.readFileSync(path.join(dir, 'index.js'), 'utf8');
  const block = index.slice(index.indexOf('const actions = {'), index.indexOf('\n};', index.indexOf('const actions = {')));
  const have = new Set([...block.matchAll(/^ {2}(\w+):/gm)].map(m => m[1]));
  const called = new Set([...js.matchAll(/act\('(\w+)'/g)].map(m => m[1]));
  assert.deepStrictEqual([...called].filter(a => !have.has(a)), []);
});

test('o cartão de confirmação oferece corrigir o pedido sem perder Recusar e Permitir', () => {
  const card = html.slice(html.indexOf('<div id="approval"'), html.indexOf('<div id="main">'));
  for (const id of ['ap-no', 'ap-always', 'ap-yes', 'ap-heard', 'ap-said', 'ap-fix', 'ap-fix-text', 'ap-fix-back', 'ap-fix-go']) assert.match(card, new RegExp(`id="${id}"`), id);
  assert.match(card, /<div id="ap-heard" hidden>/, 'só aparece quando há o que corrigir');
  assert.match(card, /<form id="ap-fixing" hidden>/, 'o campo abre só quando pedido');
  // enquanto corrige, Ctrl+Alt+O e Enter não permitem, e Permitir fica desligado
  assert.match(js, /ev\.type === 'allow'\) \{ if \(approval\?\.id === ev\.id && !fixing\(\)\)/);
  assert.match(js, /editing: active && fixing\(\)/);
  assert.match(js, /disabled = fixing\(\) \|\|/);
  assert.match(js, /act\('correct', approval\.id, text, focused\)/);
});

test('legenda e atalhos de voz: os controles existem, com nome, e a legenda segue a escolha e o alto contraste do Windows', () => {
  for (const id of ['cap-sizes', 'cap-times', 'cap-places', 'cap-contrast', 'cap-try', 'cap-preview', 'vsc-list', 'vsc-phrase', 'vsc-action', 'vsc-add', 'vsc-all']) assert.ok(ids.has(id), id);
  for (const tag of tags('select')) assert.ok(attr(tag, 'aria-label') || new RegExp(`<label[^>]*for="${attr(tag, 'id')}"`).test(html), 'lista sem rótulo: ' + tag);
  // o nome lido pelo leitor de tela contém o texto que se vê (WCAG 2.5.3)
  for (const id of ['vsc-phrase', 'vsc-action']) {
    const tag = [...tags('input'), ...tags('select')].find(t => attr(t, 'id') === id), seen = new RegExp(`<label[^>]*for="${id}"[^>]*>([^<]+)<`).exec(html)[1];
    assert.ok(attr(tag, 'aria-label').startsWith(seen), id);
  }
  const view = html.slice(html.indexOf('id="view-aparencia"'), html.indexOf('</section>', html.indexOf('id="view-aparencia"')));
  assert.match(view, /id="cap-title"/, 'a legenda fica em Aparência e acessibilidade');
  for (const f of ['messages.css', 'ask.css']) {
    const c = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.match(c, /var\(--cap\)/, f + ': o tamanho escolhido');
    assert.match(c, /\.contrast /, f + ': o alto contraste do app');
    assert.match(c, /@media \(forced-colors: active\)/, f + ': o do Windows');
    assert.doesNotMatch(c.replace(/font: calc\([^)]*var\(--cap\)\)[^;]*;/, ''), /font(?:-size)?:[^;]*\b\d+(?:\.\d+)?px/, f + ': letra em px não cresce');
  }
  assert.match(fs.readFileSync(path.join(dir, 'messages.css'), 'utf8'), /prefers-reduced-motion/);
});
