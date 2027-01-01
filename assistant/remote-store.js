// As escolhas do acesso remoto e o registro das conexões. A chave do computador, o código de ativação e a senha ficam cifrados pelo Windows
// (safeStorage do Electron: só o mesmo usuário deste computador abre). Testado em test/remote-store.test.js.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { append } = require('./timings');
const { newKey, hashPassword, stretch, afterFail, parseActivation, cleanName, MIN_PASSWORD } = require('./remote-auth');

const MAX_BYTES = 1024 * 1024;

// seal e open: cifram e decifram um texto (index.js passa o safeStorage)
class Settings {
  constructor(file, { seal, open, name = '' }) {
    Object.assign(this, { file, seal, open });
    let c = {}, s = {};
    try { c = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
    try { if (c.segredos) s = JSON.parse(open(c.segredos)); } catch { c = { nome: c.nome }; } // de outro usuário ou computador: começa de novo, desligado
    this.on = c.ligado === true; this.allow = c.permitir === true; this.id = typeof c.id === 'string' ? c.id : ''; // nada ligado que o dono não tenha ligado
    this.name = cleanName(c.nome) || cleanName(name) || 'Computador'; this.fails = c.erros && Number.isFinite(c.erros.n) ? { n: c.erros.n, until: Number(c.erros.ate) || 0 } : null;
    this.key = s.chave || ''; this.server = s.servidor || null; this.password = s.senha?.key && s.senha?.salt ? s.senha : null;
    if (!this.server) this.on = false;
  }
  save() {
    if (!this.key) this.key = newKey();
    const secrets = this.seal(JSON.stringify({ chave: this.key, servidor: this.server, senha: this.password }));
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify({ ligado: this.on, permitir: this.allow, nome: this.name, id: this.id, erros: this.fails && { n: this.fails.n, ate: this.fails.until }, segredos: secrets }, null, 1), 'utf8');
    fs.renameSync(this.file + '.tmp', this.file);
  }
  activate(text) {
    const server = parseActivation(text);
    if (!server) return false;
    if (server.url !== this.server?.url) this.id = ''; // outro servidor dá outro ID
    this.server = server; this.save();
    return true;
  }
  async setPassword(text) {
    if (String(text).length < MIN_PASSWORD) return false;
    this.password = await hashPassword(text); this.fails = null; this.save();
    return true;
  }
  removePassword() { this.password = null; this.fails = null; this.save(); }
  locked(now = Date.now()) { return (this.fails?.until || 0) > now; }
  failed(now = Date.now()) { this.fails = afterFail(this.fails, now); this.save(); }
  passed() { if (this.fails) { this.fails = null; this.save(); } }
}

// Uma linha no começo e outra no fim: se o app fechar no meio, o começo está lá. Sem nada do que apareceu na tela ou foi digitado.
class Log {
  constructor(file) { this.file = file; }
  // c: { call, role, peer, name, mode }; more: { inicio } ou { fim, motivo, duracao_ms, rota }
  write(c, more) {
    const row = { em: new Date().toISOString(), chamada: c.call || (c.call = crypto.randomUUID()), sentido: c.role === 'host' ? 'recebida' : 'feita', id: c.peer, nome: c.name || '', entrada: c.mode || '', ...more };
    try { append(this.file, row, MAX_BYTES); } catch (e) { console.error('registro do acesso remoto:', e.message); }
  }
  // da mais nova para a mais antiga, uma por chamada
  list(max = 50) {
    let text = ''; try { text = fs.readFileSync(this.file, 'utf8'); } catch { return []; }
    const calls = new Map();
    for (const line of text.split('\n')) {
      let r; try { r = JSON.parse(line); } catch { continue; } // linha cortada no meio
      if (!r || typeof r.chamada !== 'string') continue;
      const was = calls.get(r.chamada);
      calls.delete(r.chamada); calls.set(r.chamada, { ...was, ...r, em: was?.em || r.em });
    }
    return [...calls.values()].reverse().slice(0, max);
  }
  clear() { fs.rmSync(this.file, { force: true }); }
}

module.exports = { Settings, Log, stretch };
