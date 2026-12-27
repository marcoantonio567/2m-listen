// Decide o que precisa de confirmação do usuário. Funções puras (testadas em test/gate.test.js).
// Cada função devolve null (pode seguir) ou o pedido de confirmação:
//   { title, once }              ação de risco (excluir, pagar, comprar, enviar, instalar…): confirma sempre
//   { title, once, key, label }  pode ser liberada com “Permitir sempre”; key = o que fica liberado, label = isso em palavras
// once identifica a mesma ação dentro de uma tarefa (permissões pedidas de uma vez).
const path = require('path').win32;
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const anyOf = (list) => new RegExp('\\b(' + list.join('|') + ')\\b');
const RISKY = anyOf([
  'enviar', 'envie', 'send', 'responder', 'reply', 'encaminhar', 'forward', 'publicar', 'publish', 'postar', 'post', 'tweet', 'tweetar',
  'compartilhar', 'share', 'convidar', 'invite', 'comentar', 'comprar', 'compre', 'buy', 'purchase', 'checkout', 'finalizar', 'fechar pedido', 'place order',
  'pagar', 'pay', 'pagamento', 'transferir', 'transfer', 'pix', 'doar', 'donate', 'assinar', 'subscribe', 'inscrever-se', 'unsubscribe',
  'excluir', 'exclua', 'apagar', 'deletar', 'delete', 'remover', 'remove', 'descartar', 'discard', 'esvaziar', 'empty',
  'confirmar', 'confirm', 'aceitar', 'aceito', 'accept', 'concordo', 'agree', 'autorizar', 'authorize', 'permitir', 'allow', 'aprovar', 'approve',
  'instalar', 'install', 'desinstalar', 'uninstall', 'push', 'merge', 'deploy', 'implantar', 'submeter', 'submit', 'protocolar',
  'agendar', 'schedule', 'desligar', 'shut down', 'reiniciar', 'restart', 'call', 'upload',
]);
// também confirmam, mas dão para liberar por programa
const MILD = anyOf(['cadastrar', 'commit', 'formatar', 'format', 'ligar']);
const CLICKABLE = new Set(['Button', 'Hyperlink', 'MenuItem', 'SplitButton', 'ListItem', 'TabItem', 'CheckBox', 'Text', 'Image', 'Group', 'Custom', '']);
const TERMINAL = /^(windowsterminal|powershell|powershell_ise|pwsh|cmd|conhost|openconsole|mintty|putty|wezterm-gui|alacritty)$/;
const MESSENGER = /^(whatsapp.*|telegram|slack|teams|ms-teams|discord|signal|outlook|olk|hxoutlook|thunderbird)$/;
const BROWSER = /^(msedge|chrome|firefox|brave|opera|vivaldi|iexplore)$/;
const MESSAGE_BOX = /mensagem|message|comentario|comment|chat|responder|reply|resposta|prompt|digite aqui|escreva|write/;

const risky = (title, once = title) => ({ title, once });
const mild = (title, key, label, once = key) => ({ title, once, key, label });

const where = (el) => `${el.title || el.process || 'janela sem título'}`;

function forClick(el = {}) {
  // nome comprido é conteúdo (título de notícia, e-mail da lista), não rótulo de botão.
  // Sem nome (um ícone), vale o rótulo provável da lista (a11y.js) ou a dica do programa: um “Enviar” sem nome também confirma
  const short = (s) => (s && String(s).length <= 60 ? String(s) : '');
  const label = el.name ? short(el.name) : short(el.label) || short(el.help);
  if (!CLICKABLE.has(el.type || '')) return null;
  const name = plain(label), proc = plain(el.process), title = `Clicar em “${label}” em ${where(el)}`;
  if (RISKY.test(name)) return risky(title);
  if (!MILD.test(name)) return null;
  // “Ligar” num mensageiro é telefonar; “Formatar” no Explorador apaga um disco
  if (!proc || MESSENGER.test(proc) || proc === 'explorer') return risky(title);
  return mild(title, `clicar:${name}|${proc}`, `Clicar em “${label}” no programa ${el.process}${BROWSER.test(proc) ? ' (em qualquer site)' : ''}`);
}

// combo normalizado: minúsculas, sem espaços
const normKeys = (k) => plain(k).replace(/\s+/g, '').replace(/control/g, 'ctrl').replace(/return/g, 'enter').replace(/escape/g, 'esc')
  .replace(/windows|super|meta/g, 'win').replace(/\bdel\b/g, 'delete').replace(/espaco/g, 'space');

function forEnter(el = {}) {
  const proc = plain(el.process);
  if (TERMINAL.test(proc)) return risky(`Executar o comando digitado em ${where(el)}`);
  if (proc === 'explorer' && /^(executar|run)$/.test(plain(el.title))) return risky('Executar o comando na janela Executar do Windows');
  if (MESSENGER.test(proc)) return risky(`Apertar Enter em ${where(el)} (pode enviar uma mensagem)`);
  if (MESSAGE_BOX.test(plain(`${el.name} ${el.help} ${el.label || ''}`))) return risky(`Apertar Enter em “${el.name || el.label || 'campo de mensagem'}” em ${where(el)} (pode enviar)`);
  return forClick(el); // foco num botão: Enter equivale a clicar
}

function forKeys(keys, el = {}) {
  const k = normKeys(keys);
  const parts = k.split('+');
  const key = parts[parts.length - 1];
  if (key === 'enter') return parts.includes('ctrl') || parts.includes('alt') ? risky(`Apertar ${keys} em ${where(el)} (costuma enviar)`) : forEnter(el);
  if (key === 'space' && parts.length === 1) return forClick(el);
  if (key === 'delete' && el.type !== 'Edit' && el.type !== 'Document') return risky(`Apertar ${keys} em ${where(el)} (pode excluir itens)`);
  if (k === 'ctrl+d' && plain(el.process) === 'explorer') return risky('Excluir os itens selecionados no Explorador');
  return null;
}

const forText = (text, el = {}) => (/[\r\n]/.test(text) ? forEnter(el) : null);

const SAFE_DOC = /\.(txt|md|pdf|docx?|xlsx?|pptx?|csv|png|jpe?g|gif|webp|bmp|mp3|wav|mp4|mkv|kml|kmz|json|log)$/i;
// de onde chegam arquivos de fora: o mesmo nome pode ser outro programa amanhã
const UNTRUSTED = /[\\/](downloads|temp|tmp|inetcache)[\\/]/i;
function forOpenFile(file) {
  if (SAFE_DOC.test(file)) return null;
  const title = `Abrir o arquivo ${file} (pode executar um programa)`;
  if (UNTRUSTED.test(file) || /\.(msi|msix|appx|reg)$/i.test(file) || RISKY.test(plain(path.basename(file))) || /setup|install/i.test(path.basename(file))) return risky(title);
  return mild(title, 'abrir:' + path.normalize(file).toLowerCase(), `Abrir ${file}`);
}

// ---- ferramentas do Claude que não são as do desktop (arquivos, PowerShell e conectores)
const SENSITIVE = /[\\/]\.(ssh|aws|gnupg|azure|kube|claude|codex)([\\/]|$)|[\\/]\.env(\.|$)|\.(pem|key|pfx|p12|kdbx|ppk)$|id_(rsa|ed25519|ecdsa)|credential|senha|password|login data|cookies|2m-prompt-data/i;
const READ_VERB = /^(get|list|search|read|find|buscar|listar|detalhes|consultar|ver|resumo|agenda|pendencias|quadros|tarefas|minhas|historico|banco)(_|$)/;

// Comando que só lê: todos os trechos são consultas conhecidas, sem nada que esconda outra coisa (variáveis, blocos, subexpressões).
// Na dúvida, não é consulta.
const QUERIES = new Set(['get-childitem', 'gci', 'dir', 'ls', 'get-item', 'get-itemproperty', 'get-content', 'gc', 'cat', 'type', 'test-path', 'resolve-path', 'get-filehash',
  'get-location', 'pwd', 'get-date', 'get-process', 'gps', 'ps', 'get-service', 'get-computerinfo', 'get-volume', 'get-disk', 'get-psdrive', 'get-hotfix', 'get-culture', 'get-timezone',
  'get-netipaddress', 'get-netadapter', 'get-printer', 'get-ciminstance', 'select-object', 'select', 'select-string', 'sort-object', 'sort', 'where-object', 'where', 'measure-object', 'measure',
  'group-object', 'group', 'format-table', 'ft', 'format-list', 'fl', 'format-wide', 'fw', 'out-string', 'convertto-json', 'convertto-csv']);
function onlyReads(command) {
  if (/[`$&{}()[\]<>@\r\n]|\\\\|\/\/|\benv:|-(computername|cimsession|credential|asjob)\b/i.test(command)) return false;
  return command.split(/[|;]/).every(part => QUERIES.has(part.trim().split(/\s+/)[0].toLowerCase()));
}
// apaga, envia, instala, encerra, ou roda algo cujo conteúdo o comando não mostra
const RISKY_COMMAND = new RegExp([
  '\\b(remove|clear|stop|restart|uninstall|install|send|invoke|start|suspend|disable|enable|unregister|register|reset|publish|mount|dismount|initialize)-\\w', '\\bformat-volume\\b', '\\bset-(executionpolicy|acl|service|mppreference)\\b',
  '\\b(del|erase|rd|rmdir|rm|ri|kill|spps|saps|iex|icm|iwr|irm|curl|wget|ftp|scp|ssh|shutdown|logoff|reg|sc|net|netsh|schtasks|winget|choco|scoop|msiexec|diskpart|cipher|robocopy|bcdedit|icacls|takeown|runas)\\b',
  '\\b(cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|regsvr32|wsl|bash|python|py|node|npm|npx|pip|docker)\\b', '\\.(exe|com|bat|cmd|ps1|psm1|vbs|js|msi|dll)\\b',
  '\\bgit\\s+(push|reset|clean|rm|checkout|restore)\\b', '-(enc|encodedcommand)\\b', '::', '\\[char\\]', 'comobject', '&'].join('|'), 'i');

// pastas do sistema e dos programas (inclusive a deste app) e arquivos que rodam ao abrir: uma alteração ali pode virar execução
const SYSTEM_PATH = /[\\/](appdata|programdata|windows|program files( \(x86\))?|\.git|\.vscode|node_modules)([\\/]|$)/i;
const RUNS = /\.(exe|com|scr|msi|dll|cpl|bat|cmd|ps1|psm1|psd1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|url|reg|jar|py|pyw|inf)$/i;

// conectores: palavras do nome da ferramenta que indicam risco
const RISKY_TOOL = new Set(('send enviar envia reply responder forward encaminhar post publish publicar tweet comment comentar delete excluir apagar remove remover trash clear limpar purge drop destroy wipe ' +
  'pay pagar pagamento payment charge buy comprar purchase order checkout transfer transferir pix share compartilhar invite convidar permission permissions access cancel cancelar ' +
  'merge push deploy run rodar exec execute executar eval command comando shell script javascript sql batch install instalar subscribe assinar sign call ligar click type computer navigate').split(' '));

function forTool(name, input = {}, cwd = 'C:\\') {
  if (name === 'WebSearch' || name === 'ToolSearch') return null;
  if (['Read', 'Glob', 'Grep'].includes(name)) {
    const target = [input.file_path, input.path, input.pattern, input.glob].filter(Boolean).join(' ');
    return SENSITIVE.test(target) ? risky(`Ler um arquivo que pode ter senhas ou chaves: ${target}`) : null;
  }
  if (name === 'PowerShell') {
    const command = String(input.command || '').trim(), once = 'powershell:' + command;
    // rodar em segundo plano ou fora da proteção muda o que o comando faz: não cabe numa liberação
    if (!command || SENSITIVE.test(command) || input.run_in_background || input.dangerouslyDisableSandbox) return risky('Executar um comando no PowerShell', once);
    if (onlyReads(command)) return mild('Consultar o computador pelo PowerShell', 'powershell?', 'Consultas no PowerShell que só leem (listar arquivos, ver data, processos…)', once);
    if (RISKY_COMMAND.test(command) || SYSTEM_PATH.test(command) || RISKY.test(plain(command))) return risky('Executar um comando no PowerShell', once);
    return mild('Executar um comando no PowerShell', once, `Executar exatamente este comando no PowerShell: ${command}`);
  }
  if (name === 'Write' || name === 'Edit') {
    const file = path.resolve(cwd, String(input.file_path || '')), title = `Alterar o arquivo ${file}`, once = 'arquivo:' + file.toLowerCase();
    const base = path.basename(file);
    // sem extensão, com ponto ou espaço no fim ou com “:” no nome: o Windows gravaria em outro arquivo ou de outro tipo
    if (!input.file_path || /^\\\\/.test(file) || file.indexOf(':', 2) >= 0 || !/\.\w+$/.test(base) || RUNS.test(base) || SYSTEM_PATH.test(file) || SENSITIVE.test(file)) return risky(title, once);
    const dir = path.dirname(file);
    return mild(title, 'pasta:' + dir.toLowerCase(), `Criar e alterar arquivos na pasta ${dir} (sem as subpastas)`, once);
  }
  const m = /^mcp__(.+?)__(.+)$/.exec(name);
  if (m) {
    const verb = plain(m[2].replace(/([a-z])([A-Z])/g, '$1_$2'));
    if (READ_VERB.test(verb)) return null;
    const title = `Usar “${m[2]}” em ${m[1].replace(/^(claude_ai|codex)_/, '').replace(/_/g, ' ')}`;
    return verb.split(/[^a-z0-9]+/).some(w => RISKY_TOOL.has(w)) ? risky(title, name) : mild(title, 'conector:' + name, title, name);
  }
  return risky(`Usar a ferramenta ${name}`);
}

// ---- comandos de voz tratados pelo próprio app, sem passar pela IA
// “Pare” dito sozinho é curto demais e às vezes é entendido como outra palavra parecida.
// Só vale quando é a fala inteira: parar à toa não faz mal, deixar de parar faz.
const STOP_SOUND = /^(par|pari|parii|pary|party|parti|padre|padi|body|paras|parash|parai|no|non|nam)$/;
function voiceCommand(text) {
  const t = plain(text).replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  if (/^(encerrar|encerre|terminar|finalizar|fechar) (a )?(sessao|secao)$/.test(t)) return 'encerrar';
  if (/^((ei|opa|ok|nao|claude|codex|assistente) )*(pare|para|parar|pode parar|cancela|cancelar|cancele|stop|nao|espera|chega|interrompe|interromper|interrompa)( (tudo|agora|ai|ja|isso|com isso|por favor|pare|para))*$/.test(t)) return 'parar';
  if (STOP_SOUND.test(t)) return 'parar';
  return null;
}

// “Para, não é esse arquivo”: para na hora e o resto vira o pedido. Sem a pontuação é só a preposição (“para o Arthur…”).
function stopThen(text) {
  const m = /^\s*(?:n[ãa]o,?\s+)?(?:pare|para|parar|cancela|espera)(?:\s+(?:a[íi]|tudo))?\s*[,.;!]+\s*(\S.*)$/is.exec(text);
  return m ? m[1] : null;
}

// a palavra fala de uma ação de risco? (commands.js: uma resposta assim é autorização, não preferência)
const isRisky = (text) => RISKY.test(plain(text));

module.exports = { isRisky, stopThen, forClick, forKeys, forText, forOpenFile, forTool, voiceCommand, normKeys };
