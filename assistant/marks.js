// O que o assistente desenha na tela para mostrar do que está falando: círculo, grifo, sublinhado, retângulo, seta e traço à mão livre.
// Só as contas (testadas em test/marks.test.js): recebe retângulos na tela, como o Electron conta, e devolve os traços. Quem acha o elemento é o
// session.js (locate); quem escolhe o monitor e mostra as janelas, o draw.js.
const { covered, over, grow } = require('./place');
const { norm } = require('./phrase');
const { curve } = require('./stroke');

const SHAPES = [['circulo', /circ|circul|elipse/], ['grifo', /grif|destac|destaq|marca texto/], ['sublinhado', /sublinh/], ['retangulo', /retang|quadrad|moldura|contorn/], ['seta', /seta|flech/], ['traco', /\btraco|mao livre|rabisc|\brisc/]];
// “círculo”, “com uma seta” → o nome da forma; '' se não é nenhuma: aí o elemento é só apontado pela legenda
const shapeOf = (word) => (SHAPES.find(([, re]) => re.test(norm(word))) || [''])[0];

const PAD = 5, INK = 4;              // folga em volta do elemento; até onde o contorno escuro passa do traço
const ARROW = 74, LEAN = 30, TIP = 5; // comprimento da seta, quanto ela inclina e a distância da ponta ao elemento
const MIN_MS = 8000, MAX_MS = 30000;
// tempo na tela: o de ler a mensagem, sem piscar nem ficar para sempre com uma pergunta (ms = 0)
const lifetime = (ms) => (ms ? Math.max(MIN_MS, Math.min(ms, MAX_MS)) : MAX_MS);

const n = (v) => Math.round(v * 10) / 10;
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const union = (list) => {
  const x = Math.min(...list.map(r => r.x)), y = Math.min(...list.map(r => r.y));
  return { x, y, width: Math.max(...list.map(r => r.x + r.width)) - x, height: Math.max(...list.map(r => r.y + r.height)) - y };
};
// a parte de r que está dentro de area, ou null
function clip(r, area) {
  const x = Math.max(r.x, area.x), y = Math.max(r.y, area.y), width = Math.min(r.x + r.width, area.x + area.width) - x, height = Math.min(r.y + r.height, area.y + area.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}
// um negrito no meio parte a linha em pedaços: junta os que estão lado a lado
function lines(parts) {
  const rows = [];
  for (const p of [...parts].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find(r => Math.abs(r.y + r.height / 2 - p.y - p.height / 2) < Math.min(r.height, p.height) / 2 && p.x <= r.x + r.width + p.height && r.x <= p.x + p.width + p.height);
    if (row) Object.assign(row, union([row, p])); else rows.push({ ...p });
  }
  return rows;
}

const ellipse = (cx, cy, rx, ry) => `M${n(cx - rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 1 ${n(cx + rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 1 ${n(cx - rx)} ${n(cy)}Z`;
function box(r, c) {
  c = Math.min(c, r.width / 2, r.height / 2);
  const x2 = r.x + r.width, y2 = r.y + r.height, a = (x, y) => `A${n(c)} ${n(c)} 0 0 1 ${n(x)} ${n(y)}`;
  return `M${n(r.x + c)} ${n(r.y)}H${n(x2 - c)}${a(x2, r.y + c)}V${n(y2 - c)}${a(x2 - c, y2)}H${n(r.x + c)}${a(r.x, y2 - c)}V${n(r.y + c)}${a(r.x + c, r.y)}Z`;
}
// Passa por fora dos quatro cantos do elemento. O lado comprido ganha só uma folga: um círculo de verdade em volta de uma linha de texto cobriria as outras.
function circle(r) {
  const long = Math.max(r.width, r.height), short = Math.max(1, Math.min(r.width, r.height));
  let a, b;
  if (long / short < 1.6) { a = long * .708 + PAD; b = short * .708 + PAD; }
  else { a = long / 2 + clamp(long * .06 + 10, 12, 30); b = Math.max(short / 2 / Math.sqrt(1 - (long / 2 / a) ** 2), short / 2 + PAD); }
  return r.width >= r.height ? { rx: a, ry: b } : { rx: b, ry: a };
}

// A seta vem do lado em que cabe inteira, sem passar por cima de outro elemento marcado, e onde tapa menos coisa (map: o mesmo do place.js).
function arrow(r, area, { others = [], map } = {}) {
  const cx = clamp(r.x + r.width / 2, area.x, area.x + area.width), cy = clamp(r.y + r.height / 2, area.y, area.y + area.height), right = r.x + r.width + TIP, bottom = r.y + r.height + TIP;
  const sides = [[r.x - TIP, cy, -ARROW, LEAN], [cx, bottom, LEAN, ARROW], [cx, r.y - TIP, LEAN, -ARROW], [right, cy, ARROW, LEAN], [r.x - TIP, cy, -ARROW, -LEAN], [cx, bottom, -LEAN, ARROW], [cx, r.y - TIP, -LEAN, -ARROW], [right, cy, ARROW, -LEAN]];
  let best = null;
  for (const [i, [x, y, dx, dy]] of sides.entries()) {
    const len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len; // da ponta para a cauda
    const wing = (s) => [x + ux * 17 - s * uy * 10, y + uy * 17 + s * ux * 10], [p, q] = [wing(1), wing(-1)];
    const at = grow(union([[x, y], [x + dx, y + dy], p, q].map(([x, y]) => ({ x, y, width: 0, height: 0 }))), INK), seen = clip(at, area);
    const out = seen ? 1 - (seen.width * seen.height) / (at.width * at.height) : 1;
    const score = i + 60 * covered(at, map) + 1000 * out + (others.some(o => over(at, o)) ? 200 : 0);
    if (!best || score < best.score) best = { score, d: `M${n(x + dx)} ${n(y + dy)}L${n(x)} ${n(y)}M${n(p[0])} ${n(p[1])}L${n(x)} ${n(y)}L${n(q[0])} ${n(q[1])}`, at };
  }
  // elemento do tamanho da tela: não há de onde vir; a ponta fica no meio dele
  return seenAll(best.at, area) || r.width * r.height < area.width * area.height / 4 ? best : arrow({ x: cx, y: cy, width: 1, height: 1 }, area, { others, map });
}
const seenAll = (r, area) => { const c = clip(r, area); return !!c && c.width * c.height > r.width * r.height * .9; };

// parts: os retângulos do elemento (mais de um se é um texto em várias linhas); area: o monitor.
// o.strokes: no traço à mão livre, os pontos de cada risco; parts é o que eles ocupam.
// → { paths: [{ fill: preenchido?, d }], bounds: o que o desenho ocupa, dentro do monitor }, ou null se nada fica à vista
function draw(shape, parts, area, o = {}) {
  parts = parts.map(p => clip(p, area)).filter(Boolean);
  if (!parts.length) return null;
  const all = union(parts), rows = lines(parts), edge = grow(area, -INK);
  let paths, reach;
  if (shape === 'traco') {
    const strokes = (o.strokes || []).map(s => s.map(p => ({ x: clamp(p.x, edge.x, edge.x + edge.width), y: clamp(p.y, edge.y, edge.y + edge.height) }))).filter(s => s.length);
    if (!strokes.length) return null;
    reach = [grow(all, 2)]; paths = strokes.map(s => ({ fill: false, d: curve(s) }));
  } else if (shape === 'grifo') { reach = rows.map(r => grow(r, 2)); paths = reach.map(r => ({ fill: true, d: box(r, 3) })); }
  else if (shape === 'sublinhado') {
    reach = rows.map(r => ({ x: r.x, y: Math.min(r.y + r.height + 2, edge.y + edge.height), width: r.width, height: 0 }));
    paths = reach.map(r => ({ fill: false, d: `M${n(r.x)} ${n(r.y)}H${n(r.x + r.width)}` }));
  } else if (shape === 'seta') { const a = arrow(all, area, o); reach = [a.at]; paths = [{ fill: false, d: a.d }]; }
  else if (shape === 'circulo') {
    const { rx, ry } = circle(all), cx = all.x + all.width / 2, cy = all.y + all.height / 2;
    reach = [{ x: cx - rx, y: cy - ry, width: 2 * rx, height: 2 * ry }]; paths = [{ fill: false, d: ellipse(cx, cy, rx, ry) }];
  } else { reach = [clip(grow(all, PAD), edge) || all]; paths = [{ fill: false, d: box(reach[0], 6) }]; } // os quatro lados sempre à vista
  const bounds = clip(grow(union(reach), INK), area);
  return bounds && { paths, bounds };
}

module.exports = { shapeOf, draw, lines, union, lifetime };
