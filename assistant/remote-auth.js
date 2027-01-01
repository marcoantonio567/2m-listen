// Quem é quem no acesso remoto: a chave do computador, a senha de acesso não assistido e a conferência entre os dois lados.
// Só contas, sem Electron (testadas em test/remote-auth.test.js).
//
// O WebRTC cifra tudo entre os dois computadores, mas quem leva os certificados de um ao outro é o servidor. Para não depender da palavra dele:
//   1. quem é controlado manda um compromisso (hash) do seu número sorteado; quem controla manda o dele; o primeiro é aberto e conferido.
//      Assim nenhum lado, nem alguém no meio, escolhe o número depois de ver o do outro.
//   2. dos dois números e dos dois certificados sai um código de 6 dígitos: se for o mesmo nas duas telas, não há ninguém no meio.
//   3. com senha, cada lado prova que a conhece com uma conta que também inclui os certificados. Ela nunca é enviada.
const crypto = require('crypto');

const sha = (...parts) => { const h = crypto.createHash('sha256'); for (const p of parts) { const b = Buffer.from(p); h.update(String(b.length) + ':').update(b); } return h.digest(); };
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
const b64 = (s, size) => { const b = typeof s === 'string' && s.length < 200 ? Buffer.from(s, 'base64') : Buffer.alloc(0); return b.length === size ? b : null; };

// ---- a chave do computador: é ela que segura o ID no servidor
function newKey() {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  return privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
}
// o que o servidor pede para entrar (server/server.js)
function login(key, nonce) {
  const k = crypto.createPrivateKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'pkcs8' });
  return { key: crypto.createPublicKey(k).export({ format: 'der', type: 'spki' }).toString('base64'), nonce, sig: crypto.sign(null, Buffer.from('2m-listen acesso remoto v1\nentrar\n' + nonce), k).toString('base64') };
}

// ---- senha de acesso não assistido: guardada só como resultado de uma conta lenta
const MIN_PASSWORD = 10;
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // sem as que se confundem (i, l, o, 0, 1)
const newPassword = () => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')).join('-');
const stretch = (password, salt) => new Promise((ok, fail) => crypto.scrypt(String(password).normalize('NFC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? fail(e) : ok(k))));
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString('base64'), key: (await stretch(password, salt)).toString('base64') };
}

// ---- erros de senha: a partir do quinto seguido, bloqueia 1, 2, 4… até 60 minutos. Fechar o app não zera (remote-store.js)
const FREE = 5, MAX_LOCK = 60;
function afterFail(fails, now) {
  const n = (fails?.n || 0) + 1;
  return { n, until: n < FREE ? 0 : now + Math.min(MAX_LOCK, 2 ** (n - FREE)) * 60000 };
}

// ---- a conferência
// O certificado deste lado e o do outro, como estão no SDP. Com mais de um diferente, ou de outro tipo, não serve.
function fingerprint(sdp) {
  const all = [...String(sdp).matchAll(/^a=fingerprint:(\S+) (\S+)\s*$/gim)].map(m => `${m[1].toLowerCase()} ${m[2].toUpperCase()}`);
  return all.length && all.every(f => f === all[0]) && /^sha-256 [0-9A-F]{2}(:[0-9A-F]{2}){31}$/.test(all[0]) ? all[0] : null;
}

// Um lado dela. role: 'host' (controlado) ou 'guest' (quem controla); call: o identificador da chamada; host e guest: os certificados
class Shake {
  constructor({ role, call, host, guest }) {
    if (!host || !guest) throw new Error('conexão sem certificado');
    this.role = role; this.mine = crypto.randomBytes(32); this.other = null; this.key = null;
    this.bind = sha('2m-listen acesso remoto v1', String(call), host, guest);
  }
  commit() { return sha('compromisso', this.bind, this.mine).toString('base64'); }
  get number() { return this.mine.toString('base64'); }
  // o número do outro lado; commit: o que ele tinha prometido (só quem controla recebe um)
  take(number, commit) {
    const n = b64(number, 32);
    if (!n || this.other) return false;
    if (this.role === 'guest' && !same(sha('compromisso', this.bind, n), b64(commit, 32) || Buffer.alloc(0))) return false;
    this.other = n;
    return true;
  }
  all(what) { const [h, g] = this.role === 'host' ? [this.mine, this.other] : [this.other, this.mine]; return sha(what, this.bind, h, g); }
  get code() { const n = String(this.all('codigo').readUIntBE(0, 6) % 1000000).padStart(6, '0'); return n.slice(0, 3) + ' ' + n.slice(3); }
  prove(key, role = this.role) { return crypto.createHmac('sha256', key).update(this.all('senha ' + role)).digest('base64'); }
  // a prova veio do outro lado?
  proves(key, mac) { const m = b64(mac, 32); return !!m && same(m, Buffer.from(this.prove(key, this.role === 'host' ? 'guest' : 'host'), 'base64')); }
}

// ---- o que se digita e o que se mostra
const parseId = (s) => { const d = String(s ?? '').replace(/[\s.-]/g, ''); return /^[1-9]\d{8}$/.test(d) ? d : null; };
const showId = (id) => String(id || '').replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
// O nome vem do outro computador: uma linha curta, sem caracteres de controle nem os que invertem o texto
const cleanName = (s) => String(s ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
// O código de ativação traz o endereço do servidor: https://acesso.exemplo.com/#CODIGO
function parseActivation(s) {
  let u; try { u = new URL(/^\w+:\/\//.test(String(s).trim()) ? String(s).trim() : 'https://' + String(s).trim()); } catch { return null; }
  const code = decodeURIComponent(u.hash.slice(1)), local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  return code.length >= 16 && code.length <= 200 && (u.protocol === 'https:' || (local && u.protocol === 'http:')) ? { url: u.origin, code } : null;
}

module.exports = { newKey, login, newPassword, hashPassword, stretch, afterFail, fingerprint, Shake, parseId, showId, cleanName, parseActivation, MIN_PASSWORD };
