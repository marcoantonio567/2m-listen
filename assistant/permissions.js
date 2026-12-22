// O que o usuário liberou com “Permitir sempre”. Só o painel grava aqui (index.js); a IA não tem como.
// Ação de risco nunca chega a ter key (gate.js): nem editando o arquivo ela passa sem confirmação.
const fs = require('fs');
const path = require('path');

class Permissions {
  constructor(file) {
    this.file = file; this.list = [];
    try {
      const l = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(l)) this.list = l.filter(p => p && typeof p.key === 'string' && typeof p.label === 'string');
    } catch {}
  }
  get size() { return this.list.length; }
  has(key) { return !!key && this.list.some(p => p.key === key); }
  allow({ key, label }) {
    if (!key || this.has(key)) return;
    this.list.push({ key, label, em: new Date().toISOString() });
    this.write();
  }
  revoke(key) { this.list = this.list.filter(p => p.key !== key); this.write(); }
  clear() { this.list = []; this.write(); }
  write() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.list, null, 1), 'utf8');
    fs.renameSync(this.file + '.tmp', this.file);
  }
}

module.exports = { Permissions };
