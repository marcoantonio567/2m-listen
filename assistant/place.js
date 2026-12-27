// Onde cada janela do assistente aparece: ao lado do elemento de que a mensagem fala ou, sem um, onde ela tapa menos coisa.
// Só as contas (testadas em test/place.test.js); quem olha a tela e move as janelas é o index.js.
// Um lugar é guardado como relação (com a tela ou com um retângulo), e não como x e y: assim a janela muda de tamanho sem sair dele.
//   { fx, fy }: fração da área livre (0 = esquerda ou topo, 1 = direita ou embaixo)    { side, align, to }: encostado no retângulo to
const EDGE = 28, GAP = 8, NEAR = 12; // até a borda da tela, entre as janelas, e até o elemento apontado
const BIG = .35;                     // elemento que ocupa mais que isto da tela (um documento): não há “ao lado” dele

const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const grow = (r, n) => ({ x: r.x - n, y: r.y - n, width: r.width + 2 * n, height: r.height + 2 * n });
const over = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const has = (r, p) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
const middle = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const big = (r, area) => r.width * r.height > BIG * area.width * area.height;

// o retângulo de um lugar, sempre inteiro dentro da área
function fit(place, size, area) {
  const width = Math.min(size.width, area.width), height = Math.min(size.height, area.height), { to } = place;
  let x, y;
  if (to) {
    const along = (start, length, own) => start + place.align * (length - own);
    x = place.side === 'direita' ? to.x + to.width + NEAR : place.side === 'esquerda' ? to.x - NEAR - width : along(to.x, to.width, width);
    y = place.side === 'baixo' ? to.y + to.height + NEAR : place.side === 'cima' ? to.y - NEAR - height : along(to.y, to.height, height);
  } else {
    const spread = (start, total, own, f) => { const m = Math.min(EDGE, (total - own) / 2); return start + m + f * (total - own - 2 * m); };
    x = spread(area.x, area.width, width, place.fx); y = spread(area.y, area.height, height, place.fy);
  }
  return { x: Math.round(clamp(x, area.x, area.x + area.width - width)), y: Math.round(clamp(y, area.y, area.y + area.height - height)), width: Math.round(width), height: Math.round(height) };
}

// Quanto conteúdo há debaixo de r, de 0 (liso) a 1. map: { cols, rows, cells: '0'–'9' por quadradinho, bounds: o monitor }
function covered(r, map) {
  if (!map) return 0;
  const { cols, rows, cells, bounds: b } = map, cw = b.width / cols, ch = b.height / rows;
  let sum = 0, n = 0;
  for (let j = Math.max(0, Math.floor((r.y - b.y) / ch)); j < rows && b.y + j * ch < r.y + r.height; j++)
    for (let i = Math.max(0, Math.floor((r.x - b.x) / cw)); i < cols && b.x + i * cw < r.x + r.width; i++) { sum += +cells[j * cols + i]; n++; }
  return n ? sum / n / 9 : 0;
}

// lugares na tela, cada um com o custo de fugir do costume (embaixo, no centro); o meio da tela é o último recurso
const FREE = [];
for (const [fy, v] of [[1, 0], [0, 5], [.75, 10], [.25, 12], [.5, 14]]) for (const [fx, h] of [[.5, 0], [1, 3], [0, 4]]) FREE.push([{ fx, fy }, v + h + (fx === .5 && fy > 0 && fy < 1 ? 20 : 0)]);
const beside = (to) => [['direita', 0], ['baixo', 2], ['cima', 4], ['esquerda', 4]].flatMap(([side, cost]) => [[.5, 0], [0, 2], [1, 3]].map(([align, more]) => [{ side, align, to }, cost + more]));

// Escolhe o lugar. o: { target: o elemento apontado, attention: onde o assistente acabou de agir, mouse, map, others: janelas nossas já na tela,
// row: 'baixo' ou 'cima' (a pessoa escolheu a legenda sempre ali, settings.js): só essa faixa, sem ir ao lado do elemento; tomada pelas outras janelas, vale o de sempre }
// Devolve { place, rect }, ou null se não há onde pôr. rect só fica mais baixo que o pedido se nada maior couber.
function choose(size, area, o = {}) {
  if (o.row === 'baixo' || o.row === 'cima') {
    const fy = o.row === 'cima' ? 0 : 1, only = FREE.filter(([p]) => p.fy === fy);
    const r = choose(size, area, { ...o, row: '', target: null, list: only });
    if (r) return r;
    return choose(size, area, { ...o, row: '' });
  }
  const { others = [], attention, mouse, map } = o, target = o.target && !big(o.target, area) ? o.target : null;
  const diagonal = Math.hypot(area.width, area.height);
  const best = (list, s, free) => {
    let top = null;
    for (const [place, cost] of list) {
      const rect = fit(place, s, area);
      if (others.some(b => over(rect, grow(b, GAP - 1))) || (target && over(rect, grow(target, 2)))) continue;
      let score = cost + 100 * covered(rect, map);
      if (attention && over(rect, grow(attention, GAP))) score += 60;
      if (mouse && has(grow(rect, 20), mouse)) score += 40;
      if (free && attention) { const a = middle(rect), b = middle(attention); score += 12 * Math.hypot(a.x - b.x, a.y - b.y) / diagonal; } // perto do assunto, se der na mesma
      if (!top || score < top.score) top = { place, rect, score };
    }
    return top && { place: top.place, rect: top.rect };
  };
  for (let height = size.height, least = Math.min(40, size.height); height >= least; height -= 10) {
    const s = { width: size.width, height };
    const r = o.list ? best(o.list, s, true) : (target && best(beside(target), s)) || best([...FREE, ...others.flatMap(b => beside(b).map(([p, c]) => [p, c + 15]))], s, true);
    if (r) return r;
  }
  return null;
}
// o lugar em que ela já está ainda serve, com o tamanho novo? Devolve o retângulo, ou null
function stay(place, size, area, others = []) {
  const r = fit(place, size, area);
  return size.height > area.height || others.some(b => over(r, grow(b, GAP - 1))) || (place.to && over(r, place.to)) ? null : r;
}

module.exports = { choose, stay, fit, covered, over, has, grow, big };
