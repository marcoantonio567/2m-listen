// Acesso remoto: ver e controlar outro computador, ou deixar que controlem este. Vem desligado; só o painel liga (index.js).
// Aqui fica a regra de tudo: quem entra, quando a tela começa a sair e o que encerra. As janelas ficam em remote-windows.js, o WebRTC nas páginas
// (remote-host-ui.js e remote-view-ui.js), a conferência em remote-auth.js. Sem Electron: testado em test/remote.test.js.
//
// Uma chamada por vez, nos dois sentidos. O caminho dela:
//   quem controla liga pelo servidor → os dois computadores se conectam, só com um canal de texto → conferem o código (remote-auth.js) →
//   a pessoa aceita, ou a senha confere → só então a tela sai e o mouse e o teclado valem.
const { Shake, fingerprint, stretch, parseId, showId, cleanName } = require('./remote-auth');
const { toHelper } = require('./remote-input');

const CONNECT_MS = 25000, SHAKE_MS = 15000, ASK_MS = 30000, LOST_MS = 15000;
const NAG = 3, NAG_MS = 10 * 60000; // recusas do mesmo ID antes de parar de mostrar os pedidos dele
const MAX_TEXT = 16 * 1024;

// por que acabou, como quem está deste lado lê
const WHY = {
  indisponivel: 'Esse computador não está disponível. Confira o ID e se o acesso remoto está ligado lá.',
  ocupado: 'O outro computador está ocupado: já há uma conexão, ou o assistente de voz está em uso.',
  recusada: 'A pessoa recusou a conexão.', 'sem resposta': 'Ninguém respondeu ao pedido.', senha: 'Senha incorreta.',
  'sem senha': 'Esse computador não aceita entrar com senha. Deixe a senha vazia para pedir permissão.',
  bloqueada: 'A entrada com senha está bloqueada por um tempo, depois de muitas senhas erradas.',
  conexao: 'Não consegui ligar os dois computadores.', perdida: 'A conexão com o outro computador caiu.', outro: 'O outro lado encerrou a conexão.',
  aqui: 'Conexão encerrada.', conferencia: 'A conferência de segurança falhou, e a conexão foi encerrada.', tela: 'Não foi possível mostrar a tela do outro computador.',
  servidor: 'Sem ligação com o servidor do acesso remoto.', desligado: 'O acesso remoto foi desligado.',
};
const SAID = new Set(['ocupado', 'recusada', 'sem resposta', 'senha', 'sem senha', 'bloqueada', 'indisponivel', 'tela', 'outro']); // os que o outro lado pode dizer

// d: { settings, log, makeLink(server, key, handlers), windows: { host, view, bar }, startInput(onExit) → { call, close }, area(n), screens(),
//      busy(): há uma sessão de voz, endVoice(), change(), tell(kind, text), awake(on), pid, times }
class Remote {
  constructor(d) {
    this.d = d; this.settings = d.settings; this.link = null; this.state = 'desligado'; this.note = ''; this.call = null; this.nags = new Map();
    this.t = { connect: CONNECT_MS, shake: SHAKE_MS, ask: ASK_MS, lost: LOST_MS, ...d.times };
  }
  get controlled() { return this.call?.role === 'host' && this.call.phase === 'ativo'; }
  get asking() { return this.call?.role === 'host' && this.call.phase === 'perguntando'; }
  get active() { return !!this.call; }

  // ------------------------------------------------------------ ligar e desligar
  start() { if (this.d.settings.on) this.connect(); }
  connect() {
    this.link?.stop();
    const s = this.d.settings;
    if (!s.key) s.save();
    this.state = 'ligando'; this.note = '';
    const mine = this.link = this.d.makeLink(s.server, s.key, {
      onEvent: (ev) => { if (this.link === mine) this.onServer(ev); },
      onState: (state, detail) => {
        if (this.link !== mine) return;
        this.state = state; this.note = state === 'recusado' ? detail : '';
        if (state === 'pronto' && detail !== s.id) { s.id = detail; s.save(); }
        this.d.change();
      },
    });
    mine.start(); this.d.change();
  }
  setOn(on) {
    const s = this.d.settings;
    if (on && !s.server) return { ok: false, text: 'Cole primeiro o código de ativação.' };
    s.on = !!on; s.save();
    if (on) { this.connect(); return { ok: true, text: 'Acesso remoto ligado.' }; }
    this.end('desligado'); this.link?.stop(); this.link = null; this.state = 'desligado'; this.note = ''; this.d.change();
    return { ok: true, text: 'Acesso remoto desligado. Ninguém consegue chamar este computador.' };
  }
  setAllow(on) {
    const s = this.d.settings;
    s.allow = !!on; s.save();
    if (!on && this.call?.role === 'host') this.end('desligado');
    this.d.change();
  }
  activate(text) {
    if (!this.d.settings.activate(text)) return { ok: false, text: 'Código de ativação inválido. Ele começa com https:// e tem um # no meio.' };
    if (this.d.settings.on) this.connect();
    this.d.change();
    return { ok: true, text: this.d.settings.on ? 'Código de ativação guardado.' : 'Código guardado. Agora marque “Ligar o acesso remoto”.' };
  }

  // ------------------------------------------------------------ chamadas
  async dial(text, password = '') {
    const to = parseId(text), s = this.d.settings;
    if (!to) return { ok: false, text: 'O ID tem 9 números, como 123 456 789.' };
    if (to === s.id) return { ok: false, text: 'Esse é o ID deste computador.' };
    if (!s.on || this.state !== 'pronto') return { ok: false, text: s.on ? this.note || WHY.servidor : 'Ligue primeiro o acesso remoto.' };
    if (this.call) return { ok: false, text: 'Já há uma conexão. Encerre-a antes de começar outra.' };
    if (this.d.busy()) return { ok: false, text: 'Encerre a sessão de voz antes de conectar.' };
    const c = this.open({ role: 'guest', peer: to, name: '', mode: password ? 'senha' : 'aceite', password });
    this.show('chamando');
    let r; try { r = await this.link.call(to); } catch (e) { if (this.call === c) this.end(e.code === 'unavailable' ? 'indisponivel' : 'servidor'); return { ok: true, text: '' }; } // a janela já mostra
    if (this.call !== c) { this.link?.send(r.call, 'end', { why: 'outro' }).catch(() => {}); return { ok: true, text: '' }; }
    c.call = r.call;
    c.page.send({ type: 'start', ice: servers(r.ice) });
    return { ok: true, text: '' };
  }
  onServer(ev) {
    const c = this.call;
    if (ev.type === 'call') return this.ring(ev);
    if (!c?.call || ev.call !== c.call) return;
    if (ev.type === 'end') return this.end(SAID.has(ev.data?.why) ? ev.data.why : 'outro', true);
    if (ev.type === 'sdp' && typeof ev.data?.sdp === 'string' && !c.theirs) { c.theirs = fingerprint(ev.data.sdp); c.page.send({ type: 'signal', sdp: { type: c.role === 'host' ? 'offer' : 'answer', sdp: ev.data.sdp } }); }
    if (ev.type === 'ice' && typeof ev.data?.candidate === 'string') c.page.send({ type: 'signal', candidate: { candidate: ev.data.candidate, sdpMid: ev.data.sdpMid ?? null, sdpMLineIndex: ev.data.sdpMLineIndex ?? null } });
  }
  ring({ call, from, ice }) {
    const no = (why) => this.link?.send(call, 'end', { why }).catch(() => {});
    if (typeof call !== 'string' || !parseId(from)) return;
    if (!this.d.settings.allow) return no('indisponivel');
    if (this.call) return no('ocupado');
    const c = this.open({ role: 'host', peer: from, name: '', call });
    c.page.send({ type: 'start', ice: servers(ice) });
  }
  open(c) {
    this.call = c; c.phase = 'ligando'; c.seq = -1; c.began = Date.now();
    const on = { do: (name, ...args) => (this.call === c ? this.onPage(c, name, args) : null), gone: () => { if (this.call === c) this.end(c.role === 'host' ? 'tela' : 'aqui'); } };
    c.page = c.role === 'host' ? this.d.windows.host(on) : this.d.windows.view(on);
    this.wait(c, this.t.connect, 'conexao');
    this.d.change();
    return c;
  }
  wait(c, ms, why) { clearTimeout(c.timer); c.timer = ms ? setTimeout(() => { if (this.call === c) this.end(why); }, ms) : null; }
  say(c, m) { c.page.send({ type: 'message', text: JSON.stringify(m) }); }
  // o que a janela de quem controla mostra
  show(phase, more = {}) { const c = this.call; if (c?.role === 'guest') c.page.send({ type: 'phase', phase, peer: showId(c.peer), name: c.name, code: c.code || '', mode: c.mode, ...more }); }

  // o que vem das páginas: recados do WebRTC e o texto do canal
  onPage(c, name, [a]) {
    if (name === 'signal') {
      if (typeof a?.sdp === 'string') { c.ours = fingerprint(a.sdp); this.link?.send(c.call, 'sdp', { sdp: a.sdp }).catch(() => {}); }
      else if (typeof a?.candidate === 'string') this.link?.send(c.call, 'ice', { candidate: a.candidate, sdpMid: a.sdpMid, sdpMLineIndex: a.sdpMLineIndex }).catch(() => {});
    } else if (name === 'open') this.greet(c);
    else if (name === 'text') { if (typeof a === 'string' && a.length <= MAX_TEXT) { let m; try { m = JSON.parse(a); } catch { return; } if (m && typeof m === 'object') return this.onText(c, m); } }
    else if (name === 'lost') { c.input?.free(); if (c.phase === 'ativo') { this.wait(c, this.t.lost, 'perdida'); this.show('ativo', { lost: true }); } }
    else if (name === 'back') { if (c.phase === 'ativo') { this.wait(c, 0); this.show('ativo', { lost: false }); } }
    else if (name === 'failed') this.end(c.phase === 'ativo' ? 'perdida' : 'conexao');
    else if (name === 'route') c.route = a === 'repassada' ? a : 'direta';
    else if (name === 'broken') { if (c.role === 'host') this.say(c, { t: 'no', why: 'tela' }); this.end('tela'); }
    else if (name === 'hangup') this.end('aqui');
    return null;
  }
  greet(c) {
    if (c.shake) return;
    try { c.shake = new Shake({ role: c.role, call: c.call, host: c.role === 'host' ? c.ours : c.theirs, guest: c.role === 'host' ? c.theirs : c.ours }); } catch { return this.end('conferencia'); }
    c.phase = 'conferindo'; this.wait(c, this.t.shake, 'conferencia');
    if (c.role === 'host') this.say(c, { t: 'hello', commit: c.shake.commit() });
  }
  async onText(c, m) {
    if (!c.shake) return;
    if (c.phase === 'ativo') return c.role === 'host' ? this.onCommand(c, m) : this.onNews(c, m);
    return c.role === 'host' ? this.judge(c, m) : this.follow(c, m);
  }

  // ------------------------------------------------------------ do lado controlado
  async judge(c, m) {
    const s = this.d.settings;
    if (m.t === 'nonce' && c.phase === 'conferindo') {
      if (!c.shake.take(m.n)) return this.end('conferencia');
      c.name = cleanName(m.name) || 'Sem nome'; c.mode = m.mode === 'senha' ? 'senha' : 'aceite'; c.code = c.shake.code;
      this.say(c, { t: 'open', n: c.shake.number, name: s.name, ...(c.mode === 'senha' && s.password ? { salt: s.password.salt } : {}) });
      if (c.mode === 'senha') {
        if (!s.password) return this.deny(c, 'sem senha');
        if (s.locked()) return this.deny(c, 'bloqueada');
        c.phase = 'senha'; return this.wait(c, this.t.shake, 'conferencia');
      }
      if (this.d.busy()) { this.d.tell('aviso', `${c.name} (${showId(c.peer)}) tentou controlar este computador durante a sessão de voz.`); return this.deny(c, 'ocupado'); } // a IA está mexendo no mouse: o cartão não aparece ao alcance dela
      if (this.nagging(c.peer)) return this.deny(c, 'recusada');
      c.phase = 'perguntando';
      c.bar = this.d.windows.bar({ do: (name) => { if (this.call === c) this.onBar(c, name); }, gone: () => { if (this.call === c) this.end('aqui'); } });
      c.bar.ask({ name: c.name, peer: showId(c.peer), code: c.code, ms: this.t.ask });
      clearTimeout(c.timer); c.timer = setTimeout(() => { if (this.call === c) { this.nag(c.peer); this.deny(c, 'sem resposta'); } }, this.t.ask);
      return this.d.change();
    }
    if (m.t === 'proof' && c.phase === 'senha') {
      c.phase = 'provando'; // uma tentativa por chamada
      if (!s.password || !c.shake.proves(Buffer.from(s.password.key, 'base64'), m.mac)) { s.failed(); return this.deny(c, 'senha'); }
      s.passed();
      return this.grant(c, c.shake.prove(Buffer.from(s.password.key, 'base64')));
    }
    if (m.t === 'bye') this.end('outro');
  }
  onBar(c, name) {
    if (c.phase === 'perguntando' && name === 'accept') return this.grant(c);
    if (c.phase === 'perguntando' && name === 'refuse') { this.nag(c.peer); return this.deny(c, 'recusada'); }
    if (name === 'end') this.end('aqui');
  }
  nagging(peer) { const n = this.nags.get(peer); return !!n && n.n >= NAG && n.until > Date.now(); }
  nag(peer) { const n = this.nags.get(peer); this.nags.set(peer, { n: n && n.until > Date.now() ? n.n + 1 : 1, until: Date.now() + NAG_MS }); }
  deny(c, why) { this.say(c, { t: 'no', why }); this.end(why); }
  // daqui em diante a tela sai e os comandos valem
  async grant(c, mac) {
    c.phase = 'preparando'; this.wait(c, this.t.connect, 'tela'); this.nags.delete(c.peer);
    if (this.d.busy()) this.d.endVoice(); // a senha conferiu e não há quem encerre a sessão por ele
    let input; try { input = await this.d.startInput(() => { if (this.call === c) this.end('tela'); }); } catch (e) { this.d.tell('erro', 'Acesso remoto: ' + e.message); if (this.call === c) this.deny(c, 'tela'); return; }
    if (this.call !== c) return input.close();
    c.input = this.hands(c, input); c.phase = 'ativo'; c.since = Date.now(); this.wait(c, 0);
    c.bar = c.bar || this.d.windows.bar({ do: (name) => { if (this.call === c) this.onBar(c, name); }, gone: () => { if (this.call === c) this.end('aqui'); } });
    c.screen = 0;
    c.bar.on({ name: c.name, peer: showId(c.peer), code: c.code, screen: 0 }); // o aviso vem antes da imagem
    this.d.log.write(c, { inicio: new Date().toISOString() });
    this.d.awake(true);
    this.say(c, { t: 'go', screens: this.d.screens(), screen: 0, ...(mac ? { mac } : {}) });
    c.page.capture(0);
    this.d.change();
  }
  // Um comando por vez no helper.cs. Movimentos que se acumulam viram um só, o último: o mouse não fica correndo atrás do atraso.
  hands(c, desk) {
    let busy = 0, last = null, told = 0;
    const news = (t) => { if (Date.now() - told > 3000) { told = Date.now(); this.say(c, { t }); } };
    const run = (cmd) => {
      busy++;
      desk.call(cmd.op, { ...cmd, own: this.d.pid }).then((r) => { if (r?.own) news('own'); }, () => { if (this.call === c) news('blocked'); })
        .finally(() => { busy--; if (last && busy < 2) { const m = last; last = null; run(m); } });
    };
    return {
      put: (cmd) => { if (cmd.act === 'move' && busy >= 2) { last = cmd; return; } last = null; run(cmd); },
      free: () => { last = null; desk.call('rfree').catch(() => {}); },
      close: () => { last = null; desk.close(); }, // o helper.cs solta tudo ao sair
    };
  }
  onCommand(c, m) {
    if (m.t === 'bye') return this.end('outro');
    if (m.t === 'free') return c.input.free();
    if (m.t === 'screen') {
      if (!Number.isInteger(m.n) || !this.d.screens()[m.n]) return;
      c.input.free(); c.screen = m.n; c.bar.on({ name: c.name, peer: showId(c.peer), code: c.code, screen: m.n, since: c.since });
      return c.page.capture(m.n);
    }
    if (m.t === 'look') return c.page.send({ type: 'look', motion: m.motion === true });
    // o canal dos movimentos não garante a ordem: o que chegou atrasado não vale
    if (m.t === 'move' && !(Number.isInteger(m.i) && m.i > c.seq)) return;
    if (Number.isInteger(m.i) && m.i > c.seq) c.seq = m.i;
    const area = this.d.area(c.screen), cmd = area && toHelper(m, area);
    if (cmd) c.input.put(cmd);
  }
  // o Windows foi bloqueado ou desbloqueado, ou os monitores mudaram: quem controla precisa saber por que a imagem parou
  locked(on) { if (this.controlled) { if (on) this.call.input.free(); this.say(this.call, { t: on ? 'locked' : 'unlocked' }); } }
  screensChanged() {
    const c = this.call;
    if (!this.controlled) return;
    const list = this.d.screens();
    if (!list[c.screen]) c.screen = 0;
    this.say(c, { t: 'screens', screens: list, screen: c.screen }); this.onCommand(c, { t: 'screen', n: c.screen });
  }

  // ------------------------------------------------------------ do lado de quem controla
  async follow(c, m) {
    if (m.t === 'no') return this.end(SAID.has(m.why) ? m.why : 'outro');
    if (m.t === 'hello' && c.phase === 'conferindo' && !c.commit) { c.commit = String(m.commit); return this.say(c, { t: 'nonce', n: c.shake.number, mode: c.mode, name: this.d.settings.name }); }
    if (m.t === 'open' && c.commit && !c.code) {
      if (!c.shake.take(m.n, c.commit)) return this.end('conferencia');
      c.code = c.shake.code; c.name = cleanName(m.name);
      if (c.mode !== 'senha') { c.phase = 'esperando'; this.wait(c, this.t.ask + this.t.connect, 'sem resposta'); return this.show('esperando'); }
      this.show('senha'); this.wait(c, this.t.shake + this.t.connect, 'sem resposta');
      const salt = typeof m.salt === 'string' ? Buffer.from(m.salt, 'base64') : null;
      if (salt?.length !== 16) return; // sem senha configurada lá: o “no” vem logo depois
      const key = await stretch(c.password, salt);
      c.password = '';
      if (this.call !== c) return;
      c.key = key; c.phase = 'esperando';
      return this.say(c, { t: 'proof', mac: c.shake.prove(key) });
    }
    if (m.t === 'go' && c.phase === 'esperando') {
      if (c.mode === 'senha' && !c.shake.proves(c.key, m.mac)) return this.end('conferencia'); // o outro lado também tem de conhecer a senha
      c.key = null; c.phase = 'ativo'; c.since = Date.now(); this.wait(c, 0);
      this.d.log.write(c, { inicio: new Date().toISOString() });
      this.show('ativo', { go: true, screens: screenList(m.screens), screen: 0 });
      this.d.change();
    }
  }
  onNews(c, m) {
    if (m.t === 'bye') return this.end('outro');
    if (m.t === 'no') return this.end(SAID.has(m.why) ? m.why : 'outro');
    if (m.t === 'screens') return this.show('ativo', { screens: screenList(m.screens), screen: Number.isInteger(m.screen) ? m.screen : 0 });
    const note = { own: 'As janelas e os atalhos do 2M Listen só podem ser usados por quem está no outro computador.', blocked: 'O Windows bloqueou o comando: janela de administrador ou tela protegida.', locked: 'O outro computador foi bloqueado. Ele só volta quando alguém o desbloquear lá.', unlocked: 'O outro computador foi desbloqueado.' }[m.t];
    if (note) this.show('ativo', { note });
  }

  // ------------------------------------------------------------ fim
  // Vale na hora, sem esperar a rede: primeiro o mouse e o teclado param, depois a imagem. told: foi o outro lado que avisou
  end(why, told = false) {
    const c = this.call;
    if (!c) return;
    this.call = null; clearTimeout(c.timer);
    c.input?.close();
    const was = c.phase;
    if (c.role === 'host') { c.page.close(); c.bar?.close(); if (c.since) this.d.awake(false); }
    else { c.password = ''; c.key = null; c.page.send({ type: 'over', text: WHY[why] || WHY.outro, clean: why === 'aqui' || (why === 'outro' && !!c.since) }); if (why === 'aqui') c.page.close(); }
    if (!told && c.call) this.link?.send(c.call, 'end', { why: SAID.has(why) ? why : 'outro' }).catch(() => {});
    // as que nem chegaram a se apresentar não são conexões; as recusadas e as de senha errada, sim
    if (c.since || c.code || c.role === 'guest') this.d.log.write(c, { fim: new Date().toISOString(), motivo: why, duracao_ms: c.since ? Date.now() - c.since : 0, ...(c.route ? { rota: c.route } : {}) });
    if (c.role === 'host' && c.since) this.d.tell('aviso', `Acesso remoto encerrado: ${c.name} (${showId(c.peer)}) não controla mais este computador.`);
    else if (c.role === 'host' && why === 'senha') this.d.tell('aviso', `Acesso remoto: ${c.name} (${showId(c.peer)}) tentou entrar com a senha errada.`);
    this.d.change(was);
  }
  dispose() { this.end('aqui'); this.link?.stop(); this.link = null; }
}

// só endereços de STUN e TURN chegam ao WebRTC
function servers(list) {
  const ok = (u) => typeof u === 'string' && /^(stun|turns?):[\w.:[\]-]+(\?transport=(udp|tcp))?$/.test(u);
  return (Array.isArray(list) ? list : []).slice(0, 4).map((s) => ({ urls: [].concat(s?.urls || []).filter(ok).slice(0, 6), ...(typeof s?.username === 'string' && typeof s.credential === 'string' ? { username: s.username, credential: s.credential } : {}) })).filter(s => s.urls.length);
}
const screenList = (l) => (Array.isArray(l) ? l : []).slice(0, 8).map((s) => cleanName(s));

module.exports = { Remote, WHY, servers };
