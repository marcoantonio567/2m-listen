const test = require('node:test');
const assert = require('node:assert');
const g = require('../assistant/gate');
const yes = (v) => assert.ok(v), no = (v) => assert.strictEqual(v, null);

test('cliques em botões consequentes pedem confirmação', () => {
  for (const name of ['Enviar', 'Send', 'Excluir conversa', 'Finalizar compra', 'Publicar', 'Aceito os termos', 'Transferir', 'Não permitir']) yes(g.forClick({ type: 'Button', name }));
  for (const name of ['Pesquisar', 'Voltar', 'Próxima página', 'Início', 'Posts']) no(g.forClick({ type: 'Button', name }));
  no(g.forClick({ type: 'Hyperlink', name: 'Como enviar um e-mail com anexos grandes sem estourar o limite do provedor' }));
  no(g.forClick({ type: 'Edit', name: 'Enviar para' }));
});
test('Enter pede confirmação em mensagens, terminais e botões', () => {
  yes(g.forKeys('enter', { process: 'WhatsApp.Root', type: 'Edit' }));
  yes(g.forKeys('Return', { process: 'WindowsTerminal' }));
  yes(g.forKeys('enter', { process: 'explorer', title: 'Executar' }));
  yes(g.forKeys('enter', { process: 'msedge', type: 'Edit', name: 'Digite uma mensagem' }));
  yes(g.forKeys('space', { process: 'msedge', type: 'Button', name: 'Comprar' }));
  yes(g.forKeys('Ctrl + Enter', { process: 'msedge' }));
  no(g.forKeys('enter', { process: 'msedge', type: 'Edit', name: 'Barra de endereços e de pesquisa' }));
});
test('Delete só passa direto dentro de um campo de texto', () => {
  yes(g.forKeys('shift+del', { process: 'explorer', type: 'List' }));
  no(g.forKeys('delete', { process: 'notepad', type: 'Edit' }));
});
test('quebra de linha digitada vale como Enter', () => {
  yes(g.forText('dir\n', { process: 'cmd' }));
  no(g.forText('dir', { process: 'cmd' }));
  no(g.forText('a\nb', { process: 'notepad', type: 'Edit' }));
});
test('ferramentas do Claude: leitura passa, o resto confirma', () => {
  no(g.forTool('Read', { file_path: 'C:\\x\\notas.txt' }));
  yes(g.forTool('Read', { file_path: 'C:\\Users\\a\\.ssh\\id_ed25519' }));
  yes(g.forTool('Grep', { path: 'C:\\proj', glob: '.env' }) || g.forTool('Read', { file_path: 'C:\\proj\\.env' }));
  yes(g.forTool('PowerShell', { command: 'dir' }));
  yes(g.forTool('Write', { file_path: 'a' }));
  no(g.forTool('mcp__claude_ai_Gmail__search_threads'));
  no(g.forTool('mcp__claude_ai_sistema_agropassos__buscar_clientes'));
  for (const t of ['mcp__claude_ai_Gmail__send_message', 'mcp__claude_ai_Gmail__reply', 'mcp__claude_ai_sistema_agropassos__criar_demanda', 'mcp__x__getaway', 'Nova']) yes(g.forTool(t));
});
test('abrir arquivos: documentos passam, programas confirmam', () => {
  no(g.forOpenFile('C:\\a.pdf'));
  for (const f of ['C:\\a.exe', 'C:\\a.bat', 'C:\\a.pdf.lnk', 'C:\\a.html', 'C:\\a.ps1']) yes(g.forOpenFile(f));
});
test('comandos de voz', () => {
  for (const t of ['Pare.', 'para', 'Não!', 'Pare agora', 'cancelar']) assert.strictEqual(g.voiceCommand(t), 'parar');
  assert.strictEqual(g.voiceCommand('Encerrar sessão.'), 'encerrar');
  for (const t of ['para o João escreva um e-mail', 'não gostei, volte', 'abra o navegador']) no(g.voiceCommand(t));
});

// ---- o que pode ser liberado com “Permitir sempre”
const always = (v) => { assert.ok(v && v.key && v.label, JSON.stringify(v)); return v.key; };
const never = (v, why) => { assert.ok(v, why); assert.strictEqual(v.key, undefined, why); };
const ps = (command) => g.forTool('PowerShell', { command });
test('risco nunca pode ser liberado para sempre: telas e teclas', () => {
  for (const name of ['Enviar', 'Excluir', 'Comprar', 'Pagar agora', 'Finalizar compra', 'Transferir', 'Publicar', 'Instalar', 'Confirmar', 'Aceito', 'Cadastrar e enviar']) never(g.forClick({ type: 'Button', name, process: 'msedge' }), name);
  never(g.forClick({ type: 'Button', name: 'Ligar', process: 'WhatsApp' })); never(g.forClick({ type: 'MenuItem', name: 'Formatar...', process: 'explorer' }));
  never(g.forKeys('enter', { process: 'cmd' })); never(g.forKeys('enter', { process: 'WhatsApp' })); never(g.forKeys('delete', { process: 'explorer' })); never(g.forKeys('ctrl+enter', {}));
  assert.notStrictEqual(always(g.forClick({ type: 'Button', name: 'Cadastrar', process: 'a' })), always(g.forClick({ type: 'Button', name: 'Cadastrar', process: 'b' })));
});
test('PowerShell: consultas têm uma liberação só; o resto, só o comando exato; risco, nunca', () => {
  for (const c of ['Get-Date', 'Get-ChildItem C:\\proj | Sort-Object Length | Select-Object -First 5', "Get-Process | Where-Object CPU -gt 10; Get-Date"]) assert.strictEqual(always(ps(c)), 'powershell?', c);
  // disfarçados de consulta
  for (const c of ['Get-Date; Remove-Item a', 'Get-ChildItem | Remove-Item', 'Get-ChildItem | % { $_.Delete() }', 'Get-Date $(Remove-Item a)', 'Get-Content (rm a)', 'Get-Date\nrm a', 'Get-Date & del a', 'Get-Content \\\\servidor\\x', 'Get-Content env:TOKEN', 'Get-Content a > b'])
    assert.notStrictEqual(ps(c).key, 'powershell?', c);
  assert.notStrictEqual(always(ps('New-Item -ItemType Directory a')), always(ps('New-Item -ItemType Directory b')));
  for (const c of ['Remove-Item a', 'rm a', 'del a', 'Get-ChildItem | Remove-Item', 'iex $x', 'Invoke-WebRequest x', 'curl x', 'powershell -enc AAAA', '.\\x.ps1', 'python a.py', '[IO.File]::Delete("a")', 'git push', 'Stop-Computer', 'winget install x',
    'Send-MailMessage', 'Get-Content C:\\Users\\a\\.ssh\\id_rsa', '& $x', '']) never(ps(c), c);
  never(g.forTool('PowerShell', { command: 'Get-Date', dangerouslyDisableSandbox: true }));
});
test('arquivos: libera por pasta, sem subpastas, e nunca o que executa ou é do sistema', () => {
  const w = (file_path) => g.forTool('Write', { file_path }, 'C:\\trabalho');
  assert.strictEqual(always(w('C:\\Docs\\a.txt')), always(w('c:\\docs\\x\\..\\b.TXT')));
  assert.notStrictEqual(always(w('C:\\Docs\\a.txt')), always(w('C:\\Docs\\sub\\a.txt')));
  assert.strictEqual(always(w('nota.txt')), 'pasta:c:\\trabalho');
  for (const f of ['C:\\Docs\\a.bat', 'C:\\Docs\\a.exe.', 'C:\\Docs\\a.txt:x.txt', 'C:\\Docs\\a', '\\\\srv\\c\\a.txt', 'C:\\Users\\m\\AppData\\Roaming\\2M Listen\\assistente-permissoes.json', 'C:\\Windows\\x.txt', 'C:\\Docs\\..\\Windows\\x.txt', 'C:\\p\\.env', '']) never(w(f), f);
});
test('conectores: libera por ferramenta; enviar, excluir e afins, nunca', () => {
  assert.notStrictEqual(always(g.forTool('mcp__crm__criar_demanda')), always(g.forTool('mcp__crm__editar_demanda')));
  always(g.forTool('mcp__claude_ai_Gmail__create_draft'));
  for (const t of ['send_message', 'reply', 'forward', 'trash_thread', 'delete_label', 'excluir_compromisso', 'remover_ausencia', 'enviar_mensagem', 'share_file', 'sendMessage', 'batch_clear_values', 'execute_sql', 'pay']) never(g.forTool('mcp__x__' + t), t);
  never(g.forTool('FerramentaNova'));
});
test('abrir programas: libera o caminho exato, menos instaladores e downloads', () => {
  always(g.forOpenFile('C:\\Apps\\editor.exe'));
  for (const f of ['C:\\Users\\a\\Downloads\\x.exe', 'C:\\Apps\\setup.exe', 'C:\\Apps\\x.msi', 'C:\\Apps\\Desinstalar.exe']) never(g.forOpenFile(f), f);
});
test('“para” com variações, e “para” seguido de outro pedido', () => {
  for (const t of ['Para!', 'Para, para, para.', 'Não, para!', 'Ei, para aí', 'Pode parar', 'Chega.', 'Para com isso', 'Interrompe']) assert.strictEqual(g.voiceCommand(t), 'parar', t);
  assert.strictEqual(g.stopThen('Para, não é esse arquivo'), 'não é esse arquivo'); assert.strictEqual(g.stopThen('Não, pare. Abra o outro.'), 'Abra o outro.');
  for (const t of ['Para o Arthur, escreva um e-mail', 'Parabéns, Ana', 'Abra o Gmail']) assert.strictEqual(g.stopThen(t), null, t);
});

test('botão sem nome (só um ícone) confirma pelo rótulo provável ou pela dica; os com nome seguem como antes', () => {
  yes(g.forClick({ type: 'Button', name: '', label: 'enviar', process: 'msedge' }));
  yes(g.forClick({ type: 'Button', name: '', help: 'Excluir conversa' }));
  yes(g.forClick({ type: 'Button', name: '', help: 'Send send-button' })); // a sonda junta a dica e o identificador
  assert.match(g.forClick({ type: 'Button', name: '', label: 'enviar' }).title, /Clicar em “enviar”/);
  no(g.forClick({ type: 'Button', name: '', label: 'pesquisar' }));
  no(g.forClick({ type: 'Button', name: '' }));
  // o nome do programa vale mais que a dica: “Pesquisar” com uma dica sobre enviar não vira risco, e nada que confirmava deixa de confirmar
  no(g.forClick({ type: 'Button', name: 'Pesquisar', help: 'Enviar a pesquisa' }));
  yes(g.forClick({ type: 'Button', name: 'Enviar', help: 'Pesquisar', label: 'x' }));
  // dica comprida é texto de ajuda, não rótulo
  no(g.forClick({ type: 'Button', name: '', help: 'Clique aqui para ver mais detalhes sobre como enviar seus documentos para a análise' }));
});
test('Enter num campo sem nome cujo rótulo provável é de mensagem pede confirmação', () => {
  yes(g.forKeys('enter', { process: 'msedge', type: 'Edit', name: '', label: 'Escreva uma mensagem' }));
  no(g.forKeys('enter', { process: 'msedge', type: 'Edit', name: '', label: 'Cidade' }));
});
