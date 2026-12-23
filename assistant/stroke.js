// Um traço à mão livre: os pontos por onde ele passa viram uma curva. Usado pelo app (marks.js, session.js) e pela página em que o usuário desenha (sketch-ui.js).
// Só as contas (testadas em test/stroke.test.js).
const NEAR = 2.5; // pontos mais juntos que isto são tremor da mão

// tira os repetidos e os muito juntos, sem perder o primeiro nem o último
function thin(points, near = NEAR) {
  const out = [];
  for (const p of points) if (!out.length || Math.hypot(p.x - out[out.length - 1].x, p.y - out[out.length - 1].y) >= near) out.push(p);
  const end = points[points.length - 1];
  if (out.length > 1 && (out[out.length - 1].x !== end.x || out[out.length - 1].y !== end.y)) out[out.length - 1] = end;
  return out;
}
// o caminho em SVG: passa por todos os pontos, sem quinas (Catmull-Rom em curvas de Bézier). Um ponto só vira um pingo
function curve(points, near = NEAR) {
  const n = (v) => Math.round(v * 10) / 10, at = (p) => `${n(p.x)} ${n(p.y)}`, p = thin(points, near);
  if (!p.length) return '';
  if (p.length === 1) return `M${at(p[0])}h0.1`;
  if (p.length === 2) return `M${at(p[0])}L${at(p[1])}`;
  const last = p.length - 1, loop = last > 2 && Math.hypot(p[last].x - p[0].x, p[last].y - p[0].y) < 2 * near; // as pontas se encontram: a emenda também não faz quina
  let d = `M${at(p[0])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] || (loop ? p[last - 1] : p[i]), b = p[i], c = p[i + 1], e = p[i + 2] || (loop ? p[1] : c);
    // a alça não passa de um terço do trecho: pontos muito desiguais fariam laços
    const hand = (from, to, s) => { const x = (to.x - from.x) / 6, y = (to.y - from.y) / 6, k = Math.min(1, Math.hypot(c.x - b.x, c.y - b.y) / 3 / (Math.hypot(x, y) || 1)); return { x: s * x * k, y: s * y * k }; };
    const h1 = hand(a, c, 1), h2 = hand(b, e, -1);
    d += `C${at({ x: b.x + h1.x, y: b.y + h1.y })} ${at({ x: c.x + h2.x, y: c.y + h2.y })} ${at(c)}`;
  }
  return d;
}
function bounds(points) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y), min = (l) => l.reduce((a, b) => Math.min(a, b)), max = (l) => l.reduce((a, b) => Math.max(a, b));
  return { x: min(xs), y: min(ys), x2: max(xs), y2: max(ys) };
}
// deu a volta em alguma coisa? As pontas não precisam se tocar: quem circula com pressa deixa um vão
function closed(points) {
  if (points.length < 6) return false;
  const b = bounds(points), size = Math.hypot(b.x2 - b.x, b.y2 - b.y), a = points[0], z = points[points.length - 1];
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return Math.min(b.x2 - b.x, b.y2 - b.y) > 8 && Math.hypot(z.x - a.x, z.y - a.y) < size * .35 && length > size * 1.6;
}
// poucos pontos, espalhados pelo caminho, para descrever o traço em texto
function sample(points, max) {
  const p = thin(points);
  return p.length <= max ? p : Array.from({ length: max }, (_, i) => p[Math.round(i * (p.length - 1) / (max - 1))]);
}

if (typeof module !== 'undefined') module.exports = { thin, curve, bounds, closed, sample };
