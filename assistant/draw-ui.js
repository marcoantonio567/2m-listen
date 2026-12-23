// Um desenho (draw.js): box, o pedaço da tela que esta janela cobre; paths, os traços, nas mesmas coordenadas.
const svg = document.getElementById('all');
function path(cls, d) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  el.setAttribute('class', cls); el.setAttribute('d', d);
  if (cls !== 'fill') el.setAttribute('pathLength', '1');
  return el;
}
window.assistant.onEvent(({ box, paths, fade }) => {
  if (fade) return document.body.classList.remove('on');
  if (box) svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.width} ${box.height}`);
  svg.replaceChildren(...paths.flatMap(p => (p.fill ? [path('fill', p.d)] : [path('under', p.d), path('line', p.d)])));
  document.body.classList.toggle('on', paths.length > 0);
});
