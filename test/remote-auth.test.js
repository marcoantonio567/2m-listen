const test = require('node:test');
const assert = require('node:assert');
const { Shake, hashPassword, stretch, newPassword, afterFail, fingerprint, parseId, showId, cleanName, parseActivation, MIN_PASSWORD } = require('../assistant/remote-auth');

const fp = (c) => 'sha-256 ' + Array(32).fill(c).join(':'), H = fp('AA'), G = fp('BB'), X = fp('CC');
// as duas pontas de uma conferência; os certificados que cada uma vê
function pair(h = [H, G], g = [H, G], calls = ['c1', 'c1']) {
  const host = new Shake({ role: 'host', call: calls[0], host: h[0], guest: h[1] }), guest = new Shake({ role: 'guest', call: calls[1], host: g[0], guest: g[1] });
  return { host, guest, run: () => { const commit = host.commit(); return host.take(guest.number) && guest.take(host.number, commit); } };
}

test('os dois lados chegam ao mesmo código, que muda a cada chamada', () => {
  const a = pair(), b = pair(); assert.ok(a.run()); assert.ok(b.run());
  assert.match(a.host.code, /^\d{3} \d{3}$/); assert.strictEqual(a.host.code, a.guest.code);
  assert.notStrictEqual(a.host.all('codigo').toString('hex'), b.host.all('codigo').toString('hex'));
});
test('alguém no meio, com outro certificado, é percebido', () => {
  const p = pair([H, X], [X, G]); // cada lado vê o certificado de quem está no meio
  assert.ok(!p.run(), 'o compromisso não confere');
  const q = pair([H, G], [H, G], ['c1', 'c2']); assert.ok(!q.run(), 'nem o de outra chamada');
});
test('o número só vale se for o prometido, tiver o tamanho certo e vier uma vez', () => {
  const p = pair(), commit = p.host.commit();
  assert.ok(!p.guest.take(pair().host.number, commit)); assert.ok(!p.guest.take('curto', commit)); assert.ok(!p.guest.take(p.host.number, 'x')); assert.ok(!p.guest.take(undefined, undefined));
  assert.ok(p.guest.take(p.host.number, commit)); assert.ok(!p.guest.take(p.host.number, commit));
});
test('senha: cada lado prova que a conhece, e a prova não serve para o outro lado nem para outra chamada', async () => {
  const saved = await hashPassword('uma-senha-boa'), key = Buffer.from(saved.key, 'base64'), typed = await stretch('uma-senha-boa', Buffer.from(saved.salt, 'base64')), wrong = await stretch('outra-senha-x', Buffer.from(saved.salt, 'base64'));
  assert.ok(!JSON.stringify(saved).includes('uma-senha'));
  const p = pair(); p.run();
  assert.ok(p.host.proves(key, p.guest.prove(typed))); assert.ok(p.guest.proves(typed, p.host.prove(key)));
  assert.ok(!p.host.proves(key, p.guest.prove(wrong))); assert.ok(!p.host.proves(key, p.host.prove(key)), 'devolver a própria prova não vale');
  for (const bad of ['', null, undefined, 5, 'x'.repeat(5000)]) assert.ok(!p.host.proves(key, bad));
  const q = pair(); q.run(); assert.ok(!q.host.proves(key, p.guest.prove(typed)));
});
test('senha gerada: comprida o bastante e sem letras que se confundem', () => {
  const all = new Set(Array.from({ length: 50 }, newPassword)); assert.strictEqual(all.size, 50);
  for (const p of all) { assert.ok(p.length >= MIN_PASSWORD); assert.match(p, /^([a-hjkmnp-z2-9]{4}-){3}[a-hjkmnp-z2-9]{4}$/); }
});
test('senhas erradas: quatro passam; da quinta em diante bloqueia cada vez mais, até uma hora', () => {
  let f = null; const waits = [];
  for (let i = 0; i < 14; i++) { f = afterFail(f, 1000); waits.push(f.until ? (f.until - 1000) / 60000 : 0); }
  assert.deepStrictEqual(waits, [0, 0, 0, 0, 1, 2, 4, 8, 16, 32, 60, 60, 60, 60]);
});
test('certificado do SDP: um só, sha-256', () => {
  const line = (f) => `a=fingerprint:${f}\r\n`;
  assert.strictEqual(fingerprint('v=0\r\n' + line(H) + 'm=video\r\n' + line(H.toLowerCase())), H);
  assert.strictEqual(fingerprint(line(H) + line(X)), null); assert.strictEqual(fingerprint('v=0'), null); assert.strictEqual(fingerprint(line('sha-1 AA:BB')), null);
});
test('ID, nome e código de ativação', () => {
  assert.strictEqual(parseId(' 123 456-789 '), '123456789'); for (const bad of ['', '12345678', '1234567890', '023456789', '12345678a', null]) assert.strictEqual(parseId(bad), null);
  assert.strictEqual(showId('123456789'), '123 456 789');
  assert.strictEqual(cleanName('  Ana\n\u202Eoãoj\u0000  PC '), 'Ana oãoj PC'); assert.strictEqual(cleanName('a'.repeat(99)).length, 40); assert.strictEqual(cleanName(null), '');
  const code = 'abcdefghijklmnop1234';
  assert.deepStrictEqual(parseActivation(` https://acesso.exemplo.com/#${code} `), { url: 'https://acesso.exemplo.com', code });
  assert.strictEqual(parseActivation('acesso.exemplo.com#' + code).url, 'https://acesso.exemplo.com'); assert.ok(parseActivation('http://127.0.0.1:8090/#' + code));
  for (const bad of ['', 'https://acesso.exemplo.com', 'https://acesso.exemplo.com/#curto', 'http://acesso.exemplo.com/#' + code, 'javascript:alert(1)#' + code, null]) assert.strictEqual(parseActivation(bad), null, String(bad));
});
