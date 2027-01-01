// Onde a imagem do outro computador fica dentro da janela (inteira, centrada, com faixas se a proporção for outra) e que ponto dela está sob o mouse.
// box: { x, y, width, height } da área; w e h: o tamanho da imagem
function fit(box, w, h) {
  const k = Math.min(box.width / w, box.height / h);
  return { x: box.x + (box.width - w * k) / 2, y: box.y + (box.height - h * k) / 2, width: w * k, height: h * k };
}
// de 0 a 1 na imagem; fora dela, a borda mais próxima (out: true)
function pointIn(box, w, h, x, y) {
  if (!(w > 0 && h > 0 && box.width > 0 && box.height > 0)) return null;
  const r = fit(box, w, h), u = (x - r.x) / r.width, v = (y - r.y) / r.height, in01 = (n) => Math.max(0, Math.min(1, n));
  return { x: in01(u), y: in01(v), out: u < 0 || u > 1 || v < 0 || v > 1 };
}

if (typeof module !== 'undefined') module.exports = { fit, pointIn };
