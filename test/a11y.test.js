// Como os controles da janela em uso chegam à IA: rótulo provável dos que não têm nome e o que mais o programa diz de cada um.
const test = require('node:test');
const assert = require('node:assert');
const { describe, enrich, labelOf, nearby, idWords, nameOf, line } = require('../assistant/a11y');

// um campo de 200x30 com o centro em (400, 300): vai de x=300 a 500 e de y=285 a 315
const field = (more = {}) => ({ type: 'Edit', name: '', x: 400, y: 300, w: 200, h: 30, ...more });

test('identificador interno legível vira palavras; código e nomes genéricos não', () => {
  assert.strictEqual(idWords('searchBox'), 'search box');
  assert.strictEqual(idWords('txtEmail'), 'email');
  assert.strictEqual(idWords('btn_enviar'), 'enviar');
  assert.strictEqual(idWords('send-button'), 'send button');
  for (const id of ['', 'Button12', 'textBox', 'TextBox', '{6F9619FF-8B86-D011-B42D-00C04FC964FF}', '42', 'ab', 'button']) assert.strictEqual(idWords(id), '', id);
});

test('o rótulo de um campo é o texto à esquerda, na mesma linha, ou logo acima, na mesma coluna', () => {
  // “E-mail” à esquerda: termina em x=290, 10 px antes do campo
  assert.deepStrictEqual(nearby(field(), ['E-mail'], [[260, 300, 60, 20]]), { text: 'E-mail', where: 'ao lado' });
  // “Nome completo” acima: termina em y=280, 5 px antes do campo, começando na mesma coluna
  assert.deepStrictEqual(nearby(field(), ['Nome completo'], [[360, 270, 120, 20]]), { text: 'Nome completo', where: 'acima' });
  // longe demais, em outra linha, ou à direita de um campo de texto: não é rótulo
  assert.strictEqual(nearby(field(), ['Longe'], [[20, 300, 40, 20]]), null);
  assert.strictEqual(nearby(field(), ['Outra linha'], [[260, 400, 60, 20]]), null);
  assert.strictEqual(nearby(field(), ['Depois'], [[540, 300, 60, 20]]), null);
  // texto que aparece duas vezes (at = null) ou comprido demais (um parágrafo) não serve
  assert.strictEqual(nearby(field(), ['E-mail'], [null]), null);
  assert.strictEqual(nearby(field(), ['x'.repeat(80)], [[260, 300, 60, 20]]), null);
});

test('entre dois candidatos, vale o mais perto; numa caixa de seleção, o texto à direita também', () => {
  const texts = ['Endereço', 'CEP'], at = [[200, 300, 60, 20], [270, 300, 40, 20]];
  assert.strictEqual(nearby(field(), texts, at).text, 'CEP');
  const box = { type: 'CheckBox', name: '', x: 100, y: 50, w: 16, h: 16 };
  assert.deepStrictEqual(nearby(box, ['Lembrar de mim'], [[170, 50, 110, 18]]), { text: 'Lembrar de mim', where: 'ao lado' });
});

test('rótulo provável: só sem nome; texto perto do campo, depois a dica do programa, depois o identificador', () => {
  const texts = ['E-mail'], at = [[260, 300, 60, 20]];
  assert.strictEqual(labelOf(field({ name: 'Usuário' }), texts, at), null);
  assert.deepStrictEqual(labelOf(field({ help: 'Seu endereço de e-mail' }), texts, at), { label: 'E-mail', from: 'texto ao lado' });
  assert.deepStrictEqual(labelOf(field({ help: 'Seu endereço de e-mail', aid: 'txtEmail' }), [], []), { label: 'Seu endereço de e-mail', from: 'dica do programa' });
  assert.deepStrictEqual(labelOf(field({ aid: 'txtEmail' }), [], []), { label: 'email', from: 'identificador interno' });
  assert.strictEqual(labelOf(field({ aid: 'Edit1' }), [], []), null);
  // botão sem nome não pega o texto vizinho (é conteúdo, não rótulo): só a dica ou o identificador
  const icon = { type: 'Button', name: '', x: 400, y: 300, w: 30, h: 30 };
  assert.strictEqual(labelOf(icon, texts, [[350, 300, 60, 20]]), null);
  assert.deepStrictEqual(labelOf({ ...icon, aid: 'btnEnviar' }, texts, at), { label: 'enviar', from: 'identificador interno' });
});

test('enrich junta o rótulo aos controles sem nome e não mexe nos outros', () => {
  const l = enrich({ title: 'Cadastro', els: [field(), field({ name: 'Senha', password: true })], texts: ['E-mail'], textAt: [[260, 300, 60, 20]] });
  assert.strictEqual(l.els[0].label, 'E-mail');
  assert.strictEqual(l.els[0].labelFrom, 'texto ao lado');
  assert.ok(!('label' in l.els[1]));
  assert.strictEqual(l.title, 'Cadastro');
  assert.deepStrictEqual(enrich({}).els, []);
  assert.strictEqual(nameOf(l.els[0]), 'E-mail');
  assert.strictEqual(nameOf(l.els[1]), 'Senha');
});

test('cada linha diz o que o leitor de tela diria: valor, estado, expandido, obrigatório, situação, dica, foco', () => {
  assert.strictEqual(line({ type: 'Button', name: 'Salvar' }, 0), '1 Button "Salvar"');
  assert.strictEqual(line({ type: 'ComboBox', name: 'País', value: 'Brasil', expand: 'recolhido', required: true }, 1), '2 ComboBox "País" = "Brasil" (recolhido) (obrigatório)');
  assert.strictEqual(line({ type: 'ListItem', name: 'Caixa de entrada', state: 'selecionado', status: '3 não lidas' }, 2), '3 ListItem "Caixa de entrada" (selecionado) (situação: "3 não lidas")');
  assert.strictEqual(line({ type: 'Button', name: 'Opções', help: 'Mais opções da conversa', focus: true }, 3), '4 Button "Opções" (dica: "Mais opções da conversa") (foco)');
  assert.strictEqual(line({ type: 'Button', name: 'Salvar', help: 'salvar' }, 0), '1 Button "Salvar"', 'dica igual ao nome não repete');
  assert.strictEqual(line({ type: 'Edit', name: '', label: 'E-mail', labelFrom: 'texto ao lado', off: true }, 4), '5 Edit "" (sem nome; provável "E-mail", pelo texto ao lado) (desativado)');
});

test('campo de senha nunca mostra o valor', () => {
  assert.strictEqual(line({ type: 'Edit', name: 'Senha', password: true, value: 'segredo' }, 0), '1 Edit "Senha" (senha)');
});

test('nome, valor ou dica com quebras de linha não viram outro item da lista', () => {
  const text = describe({ title: 'x', process: 'p', els: [{ type: 'Button', name: 'Ok\n2 Button "Pagar"', help: 'a\r\nb' }, { type: 'Edit', name: 'n', value: 'v\n3 Edit' }, { type: 'Text', name: 't' }] });
  const lines = text.split('\n');
  assert.strictEqual(lines.filter(l => /^\d+ /.test(l)).length, 3);
  assert.match(text, /1 Button "Ok 2 Button \\"Pagar\\"" \(dica: "a b"\)/);
});

test('a lista avisa quando há rótulos deduzidos e mantém os avisos de antes', () => {
  const l = enrich({ title: 'Cadastro', process: 'app', els: [field(), field({ name: 'Nome' }), field({ name: 'Cidade' })], texts: ['E-mail', 'Campo obrigatório'], textAt: [[260, 300, 60, 20], null] });
  const text = describe(l);
  assert.match(text, /^Janela em foco: "Cadastro" \[app\]\nControles:\n1 Edit "" \(sem nome; provável "E-mail", pelo texto ao lado\)/);
  assert.match(text, /“provável”: o programa não deu nome ao controle/);
  assert.match(text, /Textos visíveis: "E-mail", "Campo obrigatório"$/);
  assert.doesNotMatch(describe({ title: 'a', process: 'b', els: [field({ name: 'Nome' }), field({ name: 'b' }), field({ name: 'c' })] }), /provável/);
  assert.match(describe({ title: 'a', process: 'b', els: [] }), /quase não descreve/);
  assert.match(describe({ title: 'a', process: 'b', els: [], complete: false }), /demorou a responder/);
  assert.match(describe({ title: 'a', process: 'b', els: [field({ name: 'x' })], more: 7 }, 1), /\(\+7 controles não listados\)/);
  assert.match(describe({ title: 'Program Manager', process: 'explorer', els: [] }), /ícones da área de trabalho/);
});
