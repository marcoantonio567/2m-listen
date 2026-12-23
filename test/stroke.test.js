const test = require('node:test');
const assert = require('node:assert');
const { thin, curve, bounds, closed, sample } = require('../assistant/stroke');
const ring = (n, part = 1) => Array.from({ length: n }, (_, i) => ({ x: 200 + 80 * Math.cos(i / n * 2 * Math.PI * part), y: 200 + 50 * Math.sin(i / n * 2 * Math.PI * part) }));

test('a curva começa, passa e termina nos pontos, sem laços fora deles', () => {
  const p = [{ x: 10, y: 10 }, { x: 60, y: 40 }, { x: 62, y: 44 }, { x: 200, y: 20 }], d = curve(p);
  assert.ok(d.startsWith('M10 10C') && d.endsWith(' 200 20')); for (const q of p) assert.ok(d.includes(`${q.x} ${q.y}`)); assert.ok(!/NaN|Infinity/.test(d));
  const n = d.match(/-?\d+(\.\d+)?/g).map(Number); for (let i = 0; i < n.length; i += 2) assert.ok(n[i] >= 0 && n[i] <= 210 && n[i + 1] >= -10 && n[i + 1] <= 60, d);
});
test('volta fechada: a emenda não faz quina', () => {
  const p = ring(12); p.push({ ...p[0] }); const n = curve(p).match(/-?\d+(\.\d+)?/g).map(Number), out = [n[2] - n[0], n[3] - n[1]], into = [n.at(-2) - n.at(-4), n.at(-1) - n.at(-3)];
  const cos = (out[0] * into[0] + out[1] * into[1]) / Math.hypot(...out) / Math.hypot(...into); assert.ok(cos > .99, 'cos ' + cos);
});
test('um toque vira um pingo; dois pontos, uma reta; nenhum, nada; repetidos não quebram', () => {
  assert.strictEqual(curve([{ x: 5, y: 6 }]), 'M5 6h0.1'); assert.strictEqual(curve([{ x: 5, y: 6 }, { x: 50, y: 6 }]), 'M5 6L50 6'); assert.strictEqual(curve([]), '');
  assert.strictEqual(curve(Array(50).fill({ x: 5, y: 6 })), 'M5 6h0.1');
});
test('o tremor da mão sai, as pontas ficam', () => {
  const p = Array.from({ length: 400 }, (_, i) => ({ x: i / 4, y: 0 })), t = thin(p);
  assert.ok(t.length < 45); assert.deepStrictEqual([t[0], t.at(-1)], [p[0], p.at(-1)]);
  const s = sample(p, 8); assert.strictEqual(s.length, 8); assert.deepStrictEqual([s[0], s.at(-1)], [p[0], p.at(-1)]);
});
test('reconhece a volta em torno de algo, mesmo com um vão; linha e arco não são volta', () => {
  assert.ok(closed(ring(40))); assert.ok(closed(ring(40, .92))); assert.ok(!closed(ring(40, .5)));
  assert.ok(!closed([{ x: 0, y: 0 }, { x: 100, y: 2 }])); assert.ok(!closed(Array.from({ length: 30 }, (_, i) => ({ x: i * 10, y: i % 2 }))));
  const b = bounds(ring(40)); assert.ok(Math.abs(b.x - 120) < 1 && Math.abs(b.y2 - 250) < 1);
});
