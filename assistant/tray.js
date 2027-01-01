// O ícone perto do relógio: mostra o estado por um ponto colorido, abre as configurações com um clique e o menu com o botão direito.
// Pelo teclado: Win+B, setas e Enter.
const { Tray, nativeImage } = require('electron');
const path = require('path');

const SIZE = 32;
const LOOK = { // cor do ponto (R, G, B) e o que o ícone diz com o mouse em cima
  parada: [null, 'parado'], iniciando: [[154, 161, 171], 'iniciando…'], mudo: [[154, 161, 171], 'sessão ativa, microfone desligado'],
  pronta: [[87, 184, 132], 'ouvindo: pode falar'], trabalhando: [[227, 179, 80], 'controlando o computador'], espera: [[224, 99, 99], 'esperando a sua resposta'],
  remoto: [[255, 59, 59], 'alguém está controlando este computador pelo acesso remoto'],
};
// s: { state, mic, approval }; asking: há uma pergunta na tela; controlled: alguém está no acesso remoto
const lookOf = (s, asking, controlled) => (controlled ? 'remoto' : s.approval || asking ? 'espera' : s.state === 'pronta' && !s.mic ? 'mudo' : s.state);

function image(look) {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'icon.ico')).resize({ width: SIZE, height: SIZE, quality: 'best' }), color = LOOK[look][0];
  if (!color) return icon;
  const px = icon.toBitmap(), [r, g, b] = color, c = SIZE - 9.5; // BGRA
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const d = Math.hypot(x - c, y - c), i = (y * SIZE + x) * 4;
    if (d <= 7) px.set([b, g, r, 255], i); else if (d <= 9) px.set([24, 27, 32, 255], i); // o contorno separa o ponto do desenho
  }
  return nativeImage.createFromBitmap(px, { width: SIZE, height: SIZE });
}

function createTray({ onClick, menu }) {
  let look = 'parada';
  const cache = {}, get = (l) => (cache[l] = cache[l] || image(l)), tray = new Tray(get(look));
  tray.setToolTip('2M Listen: parado');
  tray.on('click', onClick);
  tray.on('right-click', () => tray.popUpContextMenu(menu()));
  return {
    show(status, asking, controlled) {
      const next = lookOf(status, asking, controlled);
      if (next === look || tray.isDestroyed()) return;
      look = next; tray.setImage(get(look)); tray.setToolTip('2M Listen: ' + LOOK[look][1]);
    },
    get look() { return look; },
    destroy: () => { if (!tray.isDestroyed()) tray.destroy(); },
  };
}

module.exports = { createTray, lookOf, LOOK };
