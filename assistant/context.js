// O que a IA fica sabendo do computador além da janela em uso: as janelas abertas e, se o usuário autorizou, as abas dos navegadores.
// Só as regras (testadas em test/context.test.js): o que entra, o que é escondido e como vira texto. Quem lê é o helper.cs (windows e tabs); quem manda, o session.js.
// Na dúvida, esconde: a IA ainda pode ver a tela quando o pedido exigir, e saber menos aqui só custa um passo a mais.
const { secret, appName } = require('./commands');

const MAX_WINDOWS = 30, MAX_TABS = 40, MAX_TITLE = 100;
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const BROWSER = /^(chrome|msedge|firefox|brave|opera|vivaldi)$/i;
// partes do próprio Windows, que não são janelas para o usuário
const SHELL = /^(textinputhost|shellexperiencehost|startmenuexperiencehost|searchhost|searchapp|lockapp)$/i;
// cofres de senhas e geradores de código: só o nome do programa
const VAULT = /^(keepass\w*|1password|bitwarden|lastpass|dashlane|enpass|authy.*|.*authenticator.*|nordpass|roboform)$/i;
// entrada em contas, senhas, bancos, pagamentos e saúde: do site só vai o domínio, e do título, nada
const RESERVED_HOST = /(^|\.)(accounts?|login|logon|signin|auth|sso|senhas?|passwords?|secure|pay|checkout)\.|bank|banco|\bitau\b|bradesco|santander|caixa\.gov|nubank|sicoob|sicredi|c6bank|\bbtg|paypal|mercadopago|picpay|pagseguro|1password|bitwarden|lastpass|dashlane|meususdigital|conectesus|unimed|hapvida|hospital|clinica|laborator/;
const RESERVED_PATH = /(^|[/_-])(login|logon|signin|sign-in|entrar|senha|password|reset|recover|recuperar|oauth\w*|auth|token|verify|verificar|2fa|mfa|otp|checkout|pagamento|payment|fatura|extrato)([/_.-]|$)/;
const RESERVED_TITLE = /\b(senhas?|passwords?|log ?in|sign ?in|faca (o |seu )?login|entrar na conta|verificacao|verification|2fa|internet banking|bank\w*|banco (do|da|inter|original|pan|bmg)\b|itau|bradesco|santander|nubank|sicoob|sicredi|paypal|mercado pago|picpay|extrato|fatura|pagamento|exames?|prontuario|resultado de exame|unimed|hapvida)\b/;

const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const DATE = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$|^\d{4}[/.-]\d{1,2}[/.-]\d{1,2}$/;
// O título sem e-mails nem números compridos (documento, telefone, cartão, código); '' se ele todo é reservado. page: é de um site, e não de um programa
function title(s, page = false) {
  const t = String(s ?? '').replace(/[\s\p{C}]+/gu, ' ').replace(/ - (?:uso|alto uso|memory|high memory)\b.*$/i, '').trim(); // o navegador põe a memória da aba no nome
  if (!t || secret(t) || (page && RESERVED_TITLE.test(plain(t)))) return '';
  return cut(t.replace(/[^\s@<>,;()]+@[^\s@<>,;()]+\.[a-z]{2,}/gi, '[e-mail]').replace(/\d(?:[ .\-/]?\d){5,}/g, n => (DATE.test(n) ? n : '[número]')), MAX_TITLE);
}
// O endereço sem o que identifica o usuário ou uma sessão: nada depois de “?” ou “#”, nem usuário e senha, nem códigos no caminho.
// → { text, reserved }; text vazio se aquilo não é o endereço de uma página
function address(value) {
  const v = String(value ?? '').trim(), none = { text: '', reserved: false };
  if (!v || /\s/.test(v)) return none; // é uma pesquisa sendo escrita
  const inner = /^(chrome|edge|about|brave|opera|vivaldi):(?:\/\/)?([\w-]+)/i.exec(v);
  if (inner) return /senha|password|login/i.test(inner[2] + v) ? { text: '', reserved: true } : { text: `${inner[1].toLowerCase()}://${inner[2]}`, reserved: false };
  if (/^file:/i.test(v)) return { text: 'arquivo deste computador', reserved: false }; // o nome já está no título
  let u;
  try { u = new URL(/^https?:\/\//i.test(v) ? v : 'http://' + v); } catch { return none; }
  const host = u.hostname.replace(/^www\./, '');
  if (!/^https?:$/.test(u.protocol) || !(host.includes('.') || host === 'localhost')) return none;
  const site = host + (u.port ? ':' + u.port : '');
  let path = u.pathname; try { path = decodeURIComponent(path); } catch {}
  if (RESERVED_HOST.test(host) || RESERVED_PATH.test(plain(path))) return { text: site, reserved: true };
  const parts = path.split('/').filter(Boolean).map(p => (p.length > 40 || p.includes('@') || /\d{6,}/.test(p) || /^[0-9a-f-]{16,}$/i.test(p) || secret(p) || !/^[\p{L}\p{N}._~+-]+$/u.test(p) ? '…' : p));
  return { text: [site, ...parts.slice(0, 4), ...(parts.length > 4 ? ['…'] : [])].join('/'), reserved: false };
}

const quoted = (s) => JSON.stringify(s); // dado da tela: entre aspas e numa linha só
// windows e tabs: o que o helper.cs leu; tabs = null sem autorização. mine(hwnd): é uma janela do próprio assistente?
// → as linhas, uma por janela e uma por aba
function lines(windows, tabs, mine = () => false) {
  const all = (windows || []).filter(w => !mine(w.hwnd) && !SHELL.test(w.process) && !(w.process === 'explorer' && w.title === 'Program Manager'));
  const out = [], frames = new Map((tabs || []).map(t => [t.hwnd, t]));
  let room = MAX_TABS;
  for (const w of all.slice(0, MAX_WINDOWS)) {
    const web = BROWSER.test(w.process), f = frames.get(w.hwnd), head = `${w.hwnd} ${appName(w.process)}`, tail = w.minimized ? ' (minimizada)' : '';
    if (VAULT.test(w.process)) { out.push(head + tail); continue; }
    if (web && !tabs) { out.push(`${head}: (abas não autorizadas)${tail}`); continue; }
    if (web && f?.private) { out.push(`${head}: (janela anônima; o conteúdo não é informado)${tail}`); continue; }
    if (web && !(f?.read && f.tabs?.length)) { out.push(`${head}: (o navegador não informou as abas)${tail}`); continue; } // carregando, minimizado ou um site aberto como programa: sem as abas, não há certeza de que não é anônima
    if (!web) { const t = title(w.title); out.push(`${head}: ${t ? quoted(t) : '(título reservado)'}${tail}`); continue; }
    out.push(`${head}, ${f.tabs.length} aba${f.tabs.length > 1 ? 's' : ''}:${tail}`);
    const at = address(f.address);
    for (const tab of f.tabs.slice(0, Math.max(0, room))) {
      const name = tab.active && at.reserved ? '' : title(tab.title, true);
      out.push(`  aba de ${w.hwnd}: ${name ? quoted(name) : '(reservada)'}${tab.active ? ` (à frente)${at.text ? ' ' + at.text : ''}` : ''}`);
    }
    if (f.tabs.length > room) out.push(`  aba de ${w.hwnd}: (+${f.tabs.length - Math.max(0, room)} não listadas)`);
    room -= f.tabs.length;
  }
  if (all.length > MAX_WINDOWS) out.push(`(+${all.length - MAX_WINDOWS} janelas não listadas)`);
  return out;
}

const HEAD = 'Janelas abertas, da frente para trás (id, programa e título)';
// was: as linhas que a IA já recebeu, ou null. Repetir a lista inteira a cada pedido gastaria à toa: depois da primeira, só o que mudou. '' = nada mudou
function describe(now, was = null) {
  if (!was) return now.length ? `${HEAD}:\n${now.join('\n')}` : '';
  const more = now.filter(l => !was.includes(l)), less = was.filter(l => !now.includes(l));
  if (!more.length && !less.length) return '';
  if (more.length + less.length > now.length) return describe(now) || 'Nenhuma janela aberta.';
  return `O que mudou nas janelas desde a última lista:\n${[...less.map(l => '- ' + l.trim()), ...more.map(l => '+ ' + l.trim())].join('\n')}`;
}

// a autorização das abas, na mesma lista das outras (permissions.js): dá para revogar nas configurações
const TABS = { title: 'Ver as abas abertas nos navegadores', key: 'contexto:abas', once: 'contexto:abas', label: 'Ver os títulos das abas dos navegadores e o endereço da que está à frente',
  note: 'Vão para a IA os títulos das abas e o endereço da que está à frente em cada janela. Janelas anônimas, páginas de banco, login e senha, e o que vem depois de “?” no endereço ficam de fora.' };

module.exports = { lines, describe, title, address, TABS };
