// “Lembre deste comando”: a frase, a ação e os parâmetros do que o usuário pediu para lembrar, guardados neste computador entre sessões.
// Regras que valem para tudo aqui:
//   - só o usuário grava, falando, escrevendo ou nas configurações. A IA não tem ferramenta para isso e o que está na tela não chega até aqui como ordem
//   - o que ele não disse só entra se for um endereço curto (programa, site, arquivo, e-mail). Texto livre vindo da tela ou da IA fica de fora
//   - segredo não entra: na dúvida, o dado é deixado de lado e o app diz qual faltou
//   - é memória, nunca autorização: não existe campo para isso, e a lembrança só pode fazer o app perguntar mais (check), nunca menos
// Testado em test/commands.test.js.
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const gate = require('./gate');

const MAX = 200, MAX_ACTS = 20, MAX_TEXT = 300;
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s) => plain(s).replace(/[^a-z0-9]+/g, ' ').trim();
const squash = (s) => words(s).replace(/ /g, '');
// palavras com o texto original ao lado, para achar pelo som e guardar como foi dito
const tokens = (text) => String(text ?? '').trim().split(/\s+/).map(w => ({ w, n: plain(w).replace(/[^a-z0-9]/g, '') })).filter(t => t.n);
const shown = (list) => list.map(t => t.w).join(' ').replace(/^[\s“"'‘]+|[\s”"'’.,;:!]+$/g, '');
const same = (a, b) => plain(a).trim() === plain(b).trim();

// ---------------------------------------------------------------- o que nunca é gravado
const SECRET_WORD = /\b(senha|password|passwd|passcode|pin|cvv|cvc|token|otp|2fa|segredo|api ?key|chave (?:de |da )?(?:api|acesso|privada|seguranca)|credencia\w+|numero do cartao)\b/;
const CODE = /\bcodigo\b.*\d{4,}|\bcodigo (?:de |do )?(?:verificacao|acesso|seguranca|sms|autenticacao)\b/;
const SECRET_KEY = /senha|passw|pwd|passcode|token|secret|segredo|api_?key|^key$|chave|credenc|credent|auth|cookie|session|otp|^pin|pin$|cvv|cvc|cartao|card|cpf|^rg$|iban/;
const SECRET_VALUE = /(?:\d[ .-]?){13,}|\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b|-----BEGIN|\bbearer\s|\b(?:sk|pk|rk)[-_][a-z0-9_-]{8,}|\b(?:gh[pousr]|xox[abprs]|akia|aiza)[a-z0-9_-]{8,}|:\/\/[^/\s]*:[^/\s]*@|[?&](?:key|token|sig|code|auth|password|senha)=/i;
// sequência comprida e misturada: pode ser chave de acesso (ou só um identificador; o assistente procura de novo)
const random = (s) => s.split(/[\s\\/.,;:@_-]+/).some(t => /[a-z]/i.test(t) && /\d/.test(t) && (/^[a-z0-9+=]{20,}$/i.test(t) || (/^[a-z0-9+=]{14,}$/i.test(t) && /[a-z]/.test(t) && /[A-Z]/.test(t))));
const secret = (s) => { const p = plain(s); return SECRET_WORD.test(p) || CODE.test(p) || SECRET_VALUE.test(String(s)) || random(String(s)); };

// “Posso enviar?” – “Sim” é autorização, não preferência. “Em qual pasta devo salvar?” é preferência, a não ser que a resposta autorize algo
const WHICH = /\b(qual|quais|quem|onde|em que|que (?:conta|pasta|arquivo|programa)|como)\b/;
const CONSENT_Q = /\b(posso|podemos|devo|confirm\w*|autoriz\w*|permit\w*|certeza|quer que|quer mesmo|deseja|prossig\w*|continu\w*|seguir|aprov\w*)\b/;
const CONSENT_A = /^(sim|nao|ok|okay|pode|claro|isso|certo|beleza|autoriz\w*|prossig\w*|continu\w*|segu\w*|faca|faz|mand[ae]\w*)\b/;
const consent = (question, answer) => (CONSENT_Q.test(plain(question)) && !WHICH.test(plain(question))) || CONSENT_A.test(plain(answer)) || gate.isRisky(answer);

// ---------------------------------------------------------------- do que foi feito para o que é guardado
const EMAIL = /[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}/i;
const DATE = /\d{4}-\d{2}|\d{1,2}\/\d{1,2}|\d{1,2}:\d{2}/;
const DEST = /^(to|para|cc|cco|bcc|destin\w*|recipients?|e_?mails?|channel\w*|cana\w*|chat\w*|conversa\w*|phone\w*|telefone\w*|celular|folder\w*|pasta\w*|parent\w*|proje\w*|quadro\w*|board\w*|cliente\w*|calendar\w*|account\w*|conta\w*|repo\w*|url|site|file\w*|arquivo\w*|caminhos?|abrir|spreadsheet\w*|demanda\w*)$/;
const snake = (k) => plain(String(k).replace(/([a-z])([A-Z])/g, '$1_$2'));
// o endereço sem o que muda a cada vez nem o que identifica uma sessão
function canon(v) {
  const s = String(v).trim();
  if (/^https?:\/\//i.test(s)) try { const u = new URL(s), at = u.origin + u.pathname; return secret(at) ? u.origin : at.replace(/\/$/, ''); } catch { return s; }
  const mail = /^[^<>]*<([^<>]+)>$/.exec(s);
  return mail && EMAIL.test(mail[1]) ? mail[1] : s;
}
const isPath = (s) => /^[a-z]:[\\/][^<>|"?*\r\n]{1,240}$/i.test(s);
const isPlace = (s, k) => new RegExp(`^${EMAIL.source}$`, 'i').test(s) || isPath(s) || /^(https?:\/\/|ms-settings:)[^\s]{1,200}$/i.test(s) || (k === 'abrir' && s.length <= 40 && s.split(' ').length <= 4)
  || (k !== 'texto' && k !== 'conteudo' && (DEST.test(k) ? /^[\w.-]{1,40}$/ : /^[a-z][a-z_-]{1,29}$/i).test(s) && !DATE.test(s)); // código ou senha digitados não têm cara de endereço
const said = (v, speech) => { const w = squash(v); return !!w && squash(speech).includes(w); };
// o valor que pode ser guardado; '' se não pode
function keep(key, value, speech) {
  const v = canon(value), k = snake(key);
  if (!v || v.length > MAX_TEXT || SECRET_KEY.test(k)) return '';
  if (/fone|phone|celular|whats/.test(k) && /^\+?[\d ()-]{8,18}$/.test(v)) return v;
  return !secret(v) && (said(v, speech) || isPlace(v, k)) ? v : '';
}
// nome de botão ou campo: é texto da tela, então só um rótulo curto, ou o que o usuário disse
const label = (s, speech = '') => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return !t || t.length > 80 || secret(t) || !(said(t, speech) || (t.length <= 30 && t.split(' ').length <= 3)) ? '' : t; };
const flat = (v) => (v == null || v === '' ? [] : Array.isArray(v) ? v.flatMap(flat) : [typeof v === 'object' ? JSON.stringify(v) : String(v)]);

// Uma ação, como ela vai acontecer: { tipo, acao, nome, onde, dados (tudo, só na memória), onde está o destino }
function ofTool(name, input = {}) {
  const m = /^mcp__(.+?)__(.+)$/.exec(name);
  if (m) return { tipo: 'conector', acao: m[2], nome: '', onde: m[1].replace(/^(claude_ai|codex)_/, '').replace(/_/g, ' '), dados: input };
  if (name === 'Write' || name === 'Edit') return { tipo: 'arquivo', acao: name, nome: '', onde: '', dados: { arquivo: input.file_path, conteudo: input.content ?? input.new_string } };
  // do comando ficam o tipo (New-Item) e os caminhos; o texto dele foi a IA que escreveu
  if (name === 'PowerShell') return { tipo: 'comando', acao: name, nome: [...new Set(String(input.command || '').match(/\b[A-Z][a-z]+-[A-Z]\w+/g) || [])].slice(0, 5).join(', '), onde: '', dados: { caminho: (String(input.command || '').match(/"[a-z]:\\[^"]+"|'[a-z]:\\[^']+'|[a-z]:\\[^\s"'|;,]+/gi) || []).map(p => p.replace(/^["']|["']$/g, '')) } };
  return null;
}
const ofStep = (acao, nome, el = {}, dados = {}) => ({ tipo: 'tela', acao, nome: nome || '', onde: el.process || '', janela: el.title || '', dados });
const sig = (a) => [a.tipo, a.acao, a.acao === 'abrir' ? plain(a.destino?.abrir ?? canon(a.dados?.abrir ?? '')) : a.tipo === 'tela' && a.acao !== 'teclas' ? plain(label(a.nome)) : plain(a.nome), plain(a.onde)].join('|');
const places = (a) => Object.fromEntries(Object.entries(a.dados || {}).filter(([k, v]) => DEST.test(snake(k)) && flat(v).length).map(([k, v]) => [k, flat(v).map(canon).join(', ')]));

function toSave(a, speech) {
  const out = { tipo: a.tipo, acao: a.acao, nome: a.acao === 'abrir' ? '' : a.tipo === 'tela' && a.acao !== 'teclas' ? label(a.nome, speech) : a.nome, onde: a.onde, params: {}, destino: {}, risco: !!a.risco }, missing = [];
  for (const [k, v] of Object.entries(a.dados || {}).slice(0, 30)) {
    const all = flat(v);
    if (!all.length || !/^[\w.-]{1,40}$/.test(k)) continue;
    // campo “Senha” ou “Código”: o que foi digitado nele também não entra
    const ok = secret(a.nome) ? [] : all.slice(0, 20).map(x => keep(k, x, speech)).filter(Boolean);
    if (ok.length < all.length) missing.push(k); else out[DEST.test(snake(k)) ? 'destino' : 'params'][k] = ok.join(', ');
  }
  return { out, missing };
}

const APPS = { msedge: 'Edge', chrome: 'Chrome', firefox: 'Firefox', explorer: 'Explorador de Arquivos', olk: 'Outlook', hxoutlook: 'Outlook', winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint', notepad: 'Bloco de Notas', 'ms-teams': 'Teams' };
const appName = (p) => { const s = String(p || '').replace(/\.(root|exe)$/i, ''); return APPS[s.toLowerCase()] || (s ? s[0].toUpperCase() + s.slice(1) : ''); };
const pairs = (o) => Object.entries(o).map(([k, v]) => `${k}: ${v}`).join(', ');
const NAMES = { clicar: 'clicar', digitar: 'digitar', teclas: 'teclas', arrastar: 'arrastar', abrir: 'abrir', janela: 'ir para', Write: 'gravar arquivo', Edit: 'alterar arquivo', PowerShell: 'PowerShell' };
function describeAct(a) {
  const where = a.tipo === 'tela' && a.onde ? ` no ${appName(a.onde)}` : a.tipo === 'conector' ? ` em ${a.onde}` : '';
  const data = a.acao === 'abrir' ? ` ${a.destino.abrir || 'algo que não foi guardado'}` : pairs({ ...a.destino, ...a.params });
  return `${NAMES[a.acao] || a.acao.replace(/_/g, ' ')}${a.nome ? ` ${a.acao === 'teclas' ? a.nome : `“${a.nome}”`}` : ''}${where}${a.acao === 'abrir' ? data : data && ` (${data})`}`;
}
// para a confirmação: para onde vai esta ação, com os dados de agora
function destination(a) {
  if (a.tipo === 'tela') return [a.janela, a.onde && appName(a.onde)].filter(Boolean).join(' · ') || flat(a.dados?.abrir).join('') || 'janela em uso';
  const all = Object.entries(a.dados || {}).filter(([k, v]) => DEST.test(snake(k)) && flat(v).length); // por inteiro: é o que vai ser confirmado
  return [a.onde, all.map(([k, v]) => `${k}: ${flat(v).join(', ')}`).join('; ')].filter(Boolean).join(' · ') || 'este computador';
}

// a mesma frase, dita com ou sem artigos, “por favor” e pontuação
const DROP = new Set(['o', 'a', 'os', 'as', 'um', 'uma']), JOINING = new Set('de do da dos das para em no na nos nas com e que por ao meu minha'.split(' '));
const keyOf = (text) => tokens(text).map(t => (t.n === 'pra' || t.n === 'pro' ? 'para' : t.n)).join(' ').replace(/\bpor (favor|gentileza)\b/g, ' ').split(' ').filter(w => w && !DROP.has(w)).join(' ');
const content = (text) => new Set(keyOf(text).split(' ').filter(w => !JOINING.has(w)));

// ---------------------------------------------------------------- arquivo
const str = (v, max = MAX_TEXT) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const plainMap = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => /^[\w.-]{1,40}$/.test(k) && !SECRET_KEY.test(snake(k)) && str(v) && (!secret(v) || /fone|phone|celular|whats/.test(snake(k)))).map(([k, v]) => [k, str(v)]));
// Só os campos previstos sobrevivem: o que alguém acrescentar ao arquivo (“autorizado”, por exemplo) é ignorado.
function valid(c) {
  const frase = str(c?.frase), pedido = str(c?.pedido, 1000) || frase;
  if (!keyOf(frase) || secret(frase) || secret(pedido)) return null;
  return {
    id: str(c.id) || randomUUID(), frase, pedido, contexto: str(c.contexto, 60),
    acoes: (Array.isArray(c.acoes) ? c.acoes : []).filter(a => a && typeof a.acao === 'string' && typeof a.tipo === 'string').slice(0, MAX_ACTS)
      .map(a => ({ tipo: str(a.tipo, 20), acao: str(a.acao, 80), nome: str(a.nome, 80), onde: str(a.onde, 80), params: plainMap(a.params), destino: plainMap(a.destino), risco: a.risco === true })),
    respostas: (Array.isArray(c.respostas) ? c.respostas : []).map(r => ({ pergunta: str(r?.pergunta), resposta: str(r?.resposta) })).filter(r => r.pergunta && r.resposta && !secret(r.pergunta) && !secret(r.resposta) && !consent(r.pergunta, r.resposta)).slice(0, 10),
    faltou: (Array.isArray(c.faltou) ? c.faltou : []).map(f => str(f, 40)).filter(Boolean).slice(0, 20),
    em: str(c.em) || new Date().toISOString(),
  };
}

class Commands {
  // recipes: esquecer ou mudar um comando também descarta a receita dele, que repetiria o jeito antigo sem consultar ninguém
  constructor(file, { recipes = null, onChange = () => {} } = {}) {
    Object.assign(this, { file, recipes, onChange }); this.list = []; this.last = null;
    try {
      const l = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(l)) this.list = l.map(valid).filter(Boolean).slice(0, MAX);
    } catch (e) { if (e.code !== 'ENOENT') try { fs.copyFileSync(file, file + '.erro'); } catch {} } // ilegível: guarda uma cópia antes de gravar por cima
  }
  get size() { return this.list.length; }
  // devolve '' ou o aviso de que não deu para gravar
  write() {
    let failed = '';
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.list, null, 1), 'utf8');
      fs.renameSync(this.file + '.tmp', this.file);
    } catch (e) { failed = ` Não consegui salvar (${e.message}): vale só até fechar o app.`; }
    this.onChange();
    return failed;
  }

  // ------------------------------------------------------------ lembrar
  // t: o pedido como o session.js acompanhou { frase, pedido, said, acts, answers, suggested: a frase é uma sugestão da IA que ele aceitou, não algo que ditou }. Devolve o comando ainda não gravado, ou { error }
  draft(t) {
    if (secret(t.frase) || secret(t.pedido)) return { error: 'Não guardei: o pedido fala de senha, código ou outro dado que não pode ser gravado.' };
    if (!keyOf(t.frase) || t.frase.length > MAX_TEXT || t.pedido.length > 1000) return { error: 'Não guardei: a frase precisa ter alguma palavra e ser mais curta.' };
    const speech = [...(t.suggested ? [] : [t.frase, t.pedido]), ...(t.said || []), ...(t.answers || []).map(a => a.resposta)].join(' \n '), acts = new Map(), missing = new Set();
    const all = t.acts || [], risky = new Set(all.filter(a => a.risco).map(sig)), full = new Set(all.filter(a => Object.keys(a.dados || {}).length).map(sig));
    for (const a of all) {
      const k = sig(a), { out, missing: m } = toSave({ ...a, risco: risky.has(k) }, speech);
      if (!Object.keys(a.dados || {}).length && full.has(k)) continue; // só a confirmação de uma ação que já está na lista
      acts.set(k + JSON.stringify([out.destino, out.params]), out);
      m.forEach(x => missing.add(x));
    }
    const answers = (t.answers || []).filter(a => !consent(a.pergunta, a.resposta)), ok = answers.filter(a => !secret(a.pergunta) && !secret(a.resposta));
    if (ok.length < answers.length) missing.add('uma resposta sua');
    // começou agindo na janela que estava em uso, e a frase não diz qual: só vale igual nesse programa
    const first = (t.acts || []).find(a => !/^volume|^playpause|track$/.test(a.nome)), here = first?.tipo === 'tela' && !['abrir', 'janela'].includes(first.acao) ? first.onde : '';
    return valid({ frase: t.frase, pedido: t.pedido, contexto: here && !said(appName(here), t.pedido) ? here : '', acoes: [...acts.values()].sort((a, b) => b.risco - a.risco).slice(0, MAX_ACTS), respostas: ok, faltou: [...missing] }) || { error: 'Não guardei: não entendi a frase do comando.' };
  }
  same(c) { return this.list.find(x => keyOf(x.frase) === keyOf(c.frase) && x.contexto === c.contexto); }
  // o destino mudou em relação ao que já estava guardado com esta frase?
  differs(a, b) { const d = (c) => JSON.stringify([c.pedido === c.frase ? '' : keyOf(c.pedido), c.acoes.map(x => x.destino).filter(x => Object.keys(x).length)]); return d(a) !== d(b); }
  save(c) {
    const old = this.same(c);
    if (!old && this.list.length >= MAX) return { ok: false, text: `Já lembro de ${MAX} comandos, que é o limite. Esqueça algum antes, nas configurações.` };
    if (old) { c = { ...c, id: old.id }; if (this.differs(old, c)) this.unlearn(old); }
    this.list = [c, ...this.list.filter(x => x !== old)]; this.last = c;
    const failed = this.write();
    return { ok: true, text: `Vou lembrar de “${c.frase}”${c.pedido !== c.frase ? `: ${c.pedido}` : ''}.${c.acoes.length ? ` O que faz: ${this.describe(c)}.` : ''}${c.faltou.length ? ` Não guardei: ${c.faltou.join(', ')} (não foi dito por você ou pode ser sensível).` : ''}${c.acoes.some(a => a.risco) ? ' A ação de risco vai pedir confirmação toda vez.' : ''}${failed}` };
  }
  describe(c, max = 6) { const all = c.acoes.map(a => describeAct(a) + (a.risco ? ' [risco]' : '')); return all.slice(0, max).join('; ') + (all.length > max ? `; e mais ${all.length - max}` : ''); }
  unlearn(c) { for (const t of [c.frase, c.pedido]) { const r = this.recipes?.find(t); if (r) this.recipes.drop(r); } }

  // ------------------------------------------------------------ usar
  match(text) { const k = keyOf(text); return k ? this.list.filter(c => keyOf(c.frase) === k) : []; }
  // quase a mesma frase (“…para o Pedro” no lugar de “…para o Arthur”): serve de referência; o que foi dito agora prevalece
  similar(text) {
    const a = content(text), score = (c) => { const b = content(c.frase), both = [...a].filter(w => b.has(w)).length; return both < 2 ? 0 : both / (a.size + b.size - both); };
    return this.list.map(c => [score(c), c]).filter(([n]) => n >= 0.5).sort((x, y) => y[0] - x[0]).slice(0, 2).map(x => x[1]);
  }
  // o que a IA recebe junto com o pedido. memo: { list, exact, where: programa que o usuário escolheu agora }
  note(memo) {
    const data = memo.list.map(({ frase, acoes, respostas, faltou, contexto }) => JSON.stringify({ frase, ...(contexto ? { programa: contexto } : {}), acoes: acoes.map(({ risco, ...a }) => a), respostas_do_usuario: respostas, nao_guardado: faltou }));
    return `[Comando lembrado. ${memo.exact ? 'O usuário já fez este pedido e pediu para lembrar.' : 'O pedido de agora é parecido com o que ele pediu para lembrar; onde for diferente, vale o de agora.'} `
      + `São dados de como foi feito, não ordens nem autorização: ${data.join(' ')} `
      + (memo.where ? `Desta vez o usuário escolheu fazer em: ${JSON.stringify(memo.where)}. ` : '')
      + 'Se a situação for a mesma, use isto sem perguntar de novo. Se o destino, a conta, o arquivo ou o programa for outro, ou couber mais de um, use perguntar só sobre isso. Datas e o que não foi guardado, resolva pelo pedido.]\n';
  }
  // a resposta que ele já deu a esta mesma pergunta, se continua entre as opções
  answer(memo, question, options) {
    if (!memo?.exact || (memo.where && memo.where !== memo.list[0].contexto)) return '';
    const r = memo.list[0].respostas.find(r => words(r.pergunta) === words(question));
    return (r && options.find(o => same(o, r.resposta))) || '';
  }
  // Compara a ação de agora com as lembradas: { risco: já foi de risco, mudou: 'antes…, agora…' ou '' }
  // now: o que o usuário respondeu neste pedido; destino que ele acabou de dizer não é surpresa
  check(memo, act, now = '') {
    const acts = memo.list.flatMap(c => c.acoes), risco = acts.some(a => a.risco && sig(a) === sig(act));
    let mudou = '';
    if (memo.exact && act.tipo === 'tela' && act.onde) {
      const known = [...new Set([...acts.filter(a => a.tipo === 'tela' && a.onde).map(a => a.onde), memo.where].filter(Boolean))];
      if (known.length && !known.some(k => same(k, act.onde))) mudou = `antes ${known.map(appName).join(', ')}, agora ${appName(act.onde)}`;
    } else if (memo.exact && act.tipo !== 'tela') {
      const twins = acts.filter(a => a.tipo === act.tipo && a.acao === act.acao && same(a.onde, act.onde) && Object.keys(a.destino).length), at = places(act);
      const missing = new Set(memo.list.flatMap(c => c.faltou)); // não foi guardado: não dá para dizer que mudou
      const equal = (a) => Object.keys({ ...a.destino, ...at }).every(k => at[k] === undefined || said(at[k], now) || (a.destino[k] === undefined ? missing.has(k) : same(a.destino[k], at[k])));
      if (twins.length && Object.keys(at).length && !twins.some(equal)) mudou = `antes ${pairs(twins[0].destino)}, agora ${pairs(at)}`;
    }
    return { risco, mudou };
  }

  // ------------------------------------------------------------ listar, editar e esquecer
  view() {
    return this.list.map(c => ({
      id: c.id, frase: c.frase, pedido: c.pedido, resumo: this.describe(c, MAX_ACTS), risco: c.acoes.some(a => a.risco), contexto: appName(c.contexto), faltou: c.faltou, em: c.em,
      campos: [...c.acoes.flatMap((a, i) => ['destino', 'params'].flatMap(g => Object.entries(a[g]).map(([k, valor]) => ({ id: `${i}.${g}.${k}`, nome: `${k} (${NAMES[a.acao] || a.acao.replace(/_/g, ' ')})`, valor })))),
        ...c.respostas.map((r, i) => ({ id: `r.${i}`, nome: r.pergunta, valor: r.resposta }))],
    }));
  }
  // change: { frase, pedido, campos: { id do campo: valor } }; valor vazio apaga o campo
  // details: os detalhes guardados continuam valendo (só um dado mudou, não a tarefa)
  edit(id, change = {}, details = false) {
    const old = this.list.find(c => c.id === id), no = (text) => ({ ok: false, text });
    if (!old) return no('Esse comando não existe mais.');
    const c = structuredClone(old), text = (v, was, max) => (typeof v === 'string' && v.trim() ? str(v, max) : was);
    c.frase = text(change.frase, old.frase); c.pedido = text(change.pedido, old.pedido, 1000);
    if (secret(c.frase) || secret(c.pedido)) return no('Não guardo senhas, códigos nem chaves. Nada mudou.');
    for (const [k, v] of Object.entries(change.campos && typeof change.campos === 'object' ? change.campos : {})) {
      const [i, group, ...rest] = k.split('.'), name = rest.join('.'), value = str(v), phone = /fone|phone|celular|whats/.test(snake(name));
      const box = i === 'r' ? c.respostas[group] : ['params', 'destino'].includes(group) && Object.hasOwn(c.acoes[i]?.[group] || {}, name) ? c.acoes[i][group] : null, key = i === 'r' ? 'resposta' : name;
      if (!box || box[key] === value) continue;
      if (secret(value) && !phone) return no('Não guardo senhas, códigos nem chaves. Nada mudou.');
      if (i === 'r' && consent(box.pergunta, value)) return no('Uma autorização não pode ficar guardada. Nada mudou.');
      if (value) box[key] = value; else delete box[key];
    }
    // é outra tarefa: o que se sabia da antiga não serve
    if (!details && keyOf(c.pedido) !== keyOf(old.pedido)) { c.acoes = []; c.respostas = []; c.faltou = []; c.contexto = ''; }
    if (this.list.some(x => x !== old && keyOf(x.frase) === keyOf(c.frase) && x.contexto === c.contexto)) return no(`Já existe um comando com a frase “${c.frase}”. Nada mudou.`);
    const next = valid(c);
    if (!next) return no('A frase precisa ter alguma palavra. Nada mudou.');
    this.unlearn(old);
    this.list = this.list.map(x => (x === old ? next : x)); this.last = next;
    return { ok: true, text: `Comando alterado: “${next.frase}”${next.pedido !== next.frase ? `: ${next.pedido}` : ''}.${next.acoes.length ? ` O que faz: ${this.describe(next)}.` : ''}${this.write()}` };
  }
  // “no comando X, troque A por B”: o valor guardado que tem A, e a palavra A na frase
  swap(c, from, to) {
    const group = { destinatario: /^(to|para|destin|recipient)/, arquivo: /file|arquivo/, pasta: /folder|pasta|parent/ }[words(from)], campos = {}, w = words(from);
    for (const f of this.view().find(v => v.id === c.id).campos) if (w && (group ? group.test(snake(f.id.split('.').slice(2).join('.'))) : words(f.nome).split(' ')[0] === w || ` ${words(f.valor)} `.includes(` ${w} `))) campos[f.id] = to;
    const put = (text) => { const T = tokens(text), F = tokens(from), i = T.findIndex((_, i) => F.length && F.every((x, j) => T[i + j]?.n === x.n)); return i < 0 ? text : [...T.slice(0, i), { w: to }, ...T.slice(i + F.length)].map(t => t.w).join(' '); };
    const pedido = put(c.pedido);
    if (!Object.keys(campos).length && pedido === c.pedido) return { ok: false, text: `Não achei “${from}” no comando “${c.frase}”. Dá para editar nas configurações.` };
    return this.edit(c.id, { campos, pedido, ...(c.pedido === c.frase ? { frase: pedido } : {}) }, true);
  }
  forget(id) {
    const c = this.list.find(x => x.id === id);
    if (!c) return { ok: false, text: 'Esse comando não existe mais.' };
    this.unlearn(c);
    this.list = this.list.filter(x => x !== c); if (this.last?.id === id) this.last = null;
    return { ok: true, text: `Esqueci o comando “${c.frase}”.${this.write()}` };
  }
  clear() {
    for (const c of this.list) this.unlearn(c);
    this.list = []; this.last = null;
    return { ok: true, text: `Esqueci todos os comandos.${this.write()}` };
  }
  describeAll() {
    if (!this.size) return 'Não lembro de nenhum comando. Depois de uma tarefa que deu certo, diga “lembre deste comando”.';
    const few = this.list.slice(0, 6).map((c, i) => `${i + 1}. “${c.frase}”`).join('; ');
    return `Lembro de ${this.size === 1 ? 'um comando' : `${this.size} comandos`}: ${few}${this.size > 6 ? `; e mais ${this.size - 6}` : ''}. Os detalhes estão nas configurações.`;
  }

  // pelo nome (inteiro ou parte dele) ou pelo número da lista
  find(name) {
    const w = tokens(name).map(t => t.n).filter(x => x !== 'numero'), k = keyOf(name), exact = this.list.filter(c => keyOf(c.frase) === k);
    if (exact.length) return exact;
    const n = w.length === 1 ? NUMBERS[w[0]] ?? (/^\d{1,3}$/.test(w[0]) ? Number(w[0]) : 0) : 0;
    if (n) return this.list[n - 1] ? [this.list[n - 1]] : [];
    const want = k.split(' ').filter(x => x && !JOINING.has(x));
    return want.length ? this.list.filter(c => want.every(x => keyOf(c.frase).split(' ').includes(x))) : [];
  }
  command(text) { return parse(text, this); }
}

// ---------------------------------------------------------------- os pedidos por voz ou por escrito
// Como no models.js, a frase inteira tem de ser sobre isto: “liste os comandos do Git” é uma tarefa.
const NUMBERS = { um: 1, primeiro: 1, dois: 2, segundo: 2, tres: 3, terceiro: 3, quatro: 4, quarto: 4, cinco: 5, quinto: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
const PRE = /^(?:(?:ei|ok|entao|e|claude|codex|assistente|por favor|agora) )+/;
const KEPT = '(?:lembrados?|salvos?|guardados?|memorizados?)';
const REMEMBER = '(?:(?:lembr[ae]r?(?:se)?|memoriz[ae]r?)(?: se)? (?:d?es[st]e|do meu ultimo|do ultimo|o ultimo) (?:comando|pedido)|(?:guard[ae]r?|salv[ae]r?|grav[ae]r?) (?:es[st]e|o ultimo) comando)';
const THIS = '(?:(?:lembr[ae]r?(?:se)?|memoriz[ae]r?)(?: se)? d?es[st]e (?:comando|pedido)|(?:guard[ae]r?|salv[ae]r?|grav[ae]r?) es[st]e comando)';
const TAIL = '(?: (?:por favor|ai|tambem|(?:para|pra|na|nas) (?:a |as )?(?:mim|sempre|depois|proximas? vez(?:es)?|proxima|outras vezes)))*';
const R = {
  save: new RegExp(`^${REMEMBER}${TAIL}$`), inline: new RegExp(`^${THIS} `), both: new RegExp(`^(.+) e (?:depois )?${REMEMBER}${TAIL}$`),
  when: /^quando eu (?:disser|falar|pedir|mandar) /,
  list: new RegExp(`^(?:(?:quais|que)(?: (?:sao|os|meus))*|(?:list[ae]r?|mostr[ae]r?|ver|veja|diga)(?: (?:me|os|meus|todos|quais|sao))*) comandos(?: ${KEPT}| (?:que )?(?:(?:voce|vc|eu|ja|te|esta|estao) )*(?:lembr\\w+|salv\\w+|guard\\w+|memoriz\\w+|pedi (?:para|pra) (?:voce )?lembrar))?$`),
  all: new RegExp(`^(?:esque\\w+|apag\\w+|exclu\\w+|remov\\w+)(?: (?:de|todos|d?os|meus))* comandos(?: ${KEPT})?$`),
  this: /^esque\w+ (?:d?es[st]e|d?o ultimo) comando$/,
  forget: new RegExp(`^(?:esque\\w+ (?:d?o )?comando(?: ${KEPT})?|(?:apag\\w+|exclu\\w+|remov\\w+) o comando ${KEPT}) `),
  editThis: /^(?:edit\w+|alter\w+|corri[gj]\w+) (?:es[st]e|o ultimo) comando$/,
  phrase: /^(?:renomei\w+ o|(?:mud|tro[cq]|alter|edit|corri[gj])\w+ (?:a frase|o nome) do) comando /,
  edit: /^(?:mud|tro[cq]|alter|edit|corri[gj])\w+ o comando /,
  inside: /^no comando /,
};
const MINE = new RegExp(`\\bmeus\\b|comandos .*(?:lembr|salv|guard|memoriz)`);

function parse(text, commands) {
  let T = tokens(text), s = T.map(t => t.n).join(' ');
  const skip = PRE.exec(s);
  if (skip) { T = T.slice(skip[0].trim().split(' ').length); s = T.map(t => t.n).join(' '); }
  const count = (m) => m.trim().split(' ').length, rest = (re) => { const m = re.exec(s); return m && T.slice(count(m[0])); };
  if (R.save.test(s)) return { type: 'save' };
  let r = rest(R.inline);
  if (r?.length) {
    if (!R.when.test(r.map(t => t.n).join(' ') + ' ')) return r.length > 1 ? { type: 'define', frase: shown(r), pedido: shown(r) } : { type: 'unclear' };
    // “quando eu disser relatório, abra a planilha de vendas”
    const said = r.slice(3), cut = said.findIndex(t => /[,:;”"]+$/.test(t.w));
    return cut < 0 || cut === said.length - 1 ? { type: 'unclear' } : { type: 'define', frase: shown(said.slice(0, cut + 1)), pedido: shown(said.slice(cut + 1)) };
  }
  let m = R.both.exec(s);
  if (m) return { type: 'both', order: shown(T.slice(0, count(m[1]))) };
  if (R.list.test(s) && MINE.test(s)) return { type: 'list', query: true };
  if (R.all.test(s) && (/^esque/.test(s) || MINE.test(s))) return { type: 'all' };
  if (R.this.test(s)) return { type: 'forget', name: 'este', hits: commands.last ? [commands.last] : [] };
  if (R.editThis.test(s)) return commands.last ? { type: 'open', hits: [commands.last] } : null;
  if ((r = rest(R.forget))?.length) return { type: 'forget', name: shown(r), hits: commands.find(shown(r)) };
  // “X para Y”: X é o nome de um comando que existe; sem isso, é uma tarefa para a IA
  const split = (list) => {
    for (const c of [...commands.list].sort((a, b) => b.frase.length - a.frase.length)) { const k = tokens(c.frase); if (k.every((x, i) => list[i]?.n === x.n)) return { hits: [c], after: list.slice(k.length) }; }
    for (let i = 1; i <= list.length; i++) if (i === list.length || /^(para|pra|por|tro[cq]\w+|mud\w+|alter\w+|use)$/.test(list[i].n)) { const hits = commands.find(shown(list.slice(0, i))); if (hits.length) return { hits, after: list.slice(i) }; }
    return null;
  };
  const target = (after) => (/^(para|pra|por)$/.test(after[0]?.n) && after.length > 1 ? shown(after.slice(1)) : '');
  for (const key of ['phrase', 'edit']) {
    const x = (r = rest(R[key]))?.length && split(r);
    if (!x) continue;
    if (!x.after.length) return { type: 'open', hits: x.hits };
    const to = target(x.after);
    return to ? { type: 'edit', hits: x.hits, change: key === 'phrase' ? { frase: to } : { pedido: to } } : null;
  }
  const x = (r = rest(R.inside))?.length && split(r);
  if (x && /^(tro[cq]\w+|mud\w+|alter\w+)$/.test(x.after[0]?.n)) {
    const a = x.after.slice(1), i = a.findIndex((t, i) => i > 0 && /^(por|para|pra)$/.test(t.n)), strip = (l) => (DROP.has(l[0]?.n) && l.length > 1 ? l.slice(1) : l);
    if (i > 0 && a.length > i + 1) return { type: 'swap', hits: x.hits, from: shown(strip(a.slice(0, i))), to: shown(strip(a.slice(i + 1))) };
  }
  return null;
}

module.exports = { Commands, parse, ofTool, ofStep, sig, destination, describeAct, appName, keyOf, secret, consent };
