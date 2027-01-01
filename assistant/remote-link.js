// A ligação com o servidor de encontro (server/server.js): mantém o computador “ligado” nele, faz chamadas e leva recados do WebRTC.
// Só existe com o acesso remoto ligado. Se cair, tenta de novo sozinha; uma conexão já aberta entre dois computadores não depende dela.
const { login } = require('./remote-auth');

const SILENCE_MS = 70000; // o servidor dá sinal a cada 25 s
const REASONS = { code: 'O servidor não aceitou o código de ativação.', full: 'O servidor chegou ao limite de computadores.' };

// onEvent: { type: 'call' | 'sdp' | 'ice' | 'end', … }; onState(state, detalhe): 'ligando', 'pronto' (detalhe = ID), 'fora' ou 'recusado'
class Link {
  constructor({ url, code, key, onEvent, onState = () => {}, fetch = globalThis.fetch, first = 1000 }) {
    Object.assign(this, { url, code, key, onEvent, onState, fetch, first });
    this.token = ''; this.id = ''; this.stopped = false; this.abort = null; this.wake = null;
  }
  async post(path, body, auth = true) {
    const r = await this.fetch(this.url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: 'Bearer ' + this.token } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'servidor: ' + r.status), { status: r.status, code: data.error });
    return data;
  }
  async run() {
    for (let wait = this.first; !this.stopped;) {
      this.onState('ligando');
      try {
        const { nonce } = await this.post('/v1/challenge', {}, false);
        const { id, token } = await this.post('/v1/enter', { ...login(this.key, nonce), code: this.code }, false);
        if (this.stopped) return;
        this.id = id; this.token = token;
        await this.listen(() => { wait = this.first; this.onState('pronto', id); });
      } catch (e) {
        if (this.stopped) return;
        if (e.status === 403 || e.code === 'full') { this.stopped = true; this.onState('recusado', REASONS[e.code] || REASONS.code); return; } // insistir não adianta
      }
      this.token = '';
      if (this.stopped) return;
      this.onState('fora');
      await new Promise((r) => { this.wake = r; setTimeout(r, wait * (.75 + Math.random() / 2)); });
      wait = Math.min(30000, wait * 2);
    }
  }
  async listen(ready) {
    const stop = this.abort = new AbortController();
    let timer = null;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), SILENCE_MS); };
    alive();
    try {
      const r = await this.fetch(this.url + '/v1/events', { headers: { authorization: 'Bearer ' + this.token }, signal: stop.signal });
      if (!r.ok) throw new Error('servidor: ' + r.status);
      ready();
      const text = new TextDecoder(); let buf = '';
      for await (const part of r.body) {
        alive(); buf += text.decode(part, { stream: true });
        for (let i; (i = buf.indexOf('\n')) >= 0;) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.startsWith('data: ')) continue;
          let ev; try { ev = JSON.parse(line.slice(6)); } catch { continue; }
          if (!this.stopped) this.onEvent(ev);
        }
      }
    } finally { clearTimeout(timer); stop.abort(); }
  }
  start() { this.run().catch(e => { console.error('acesso remoto:', e.message); this.onState('fora'); }); return this; }
  call(to) { return this.post('/v1/call', { to }); }
  send(call, type, data) { return this.post('/v1/send', { call, type, data }); }
  stop() { this.stopped = true; this.abort?.abort(); this.wake?.(); }
}

module.exports = { Link };
