// O mouse e o teclado que chegam de quem controla, já conferidos, no formato do helper.cs (ops “rmouse” e “rkey”). Só contas: testado em
// test/remote-input.test.js. As teclas vão pela posição no teclado (código de varredura), e não pela letra: acentos e cedilha saem certos quando
// os dois teclados são do mesmo tipo.

// KeyboardEvent.code → código de varredura; + 0xE000 nas estendidas
const SCAN = {
  Escape: 0x01, Minus: 0x0C, Equal: 0x0D, Backspace: 0x0E, Tab: 0x0F, BracketLeft: 0x1A, BracketRight: 0x1B, Enter: 0x1C, ControlLeft: 0x1D, Semicolon: 0x27, Quote: 0x28,
  Backquote: 0x29, ShiftLeft: 0x2A, Backslash: 0x2B, Comma: 0x33, Period: 0x34, Slash: 0x35, ShiftRight: 0x36, NumpadMultiply: 0x37, AltLeft: 0x38, Space: 0x39, CapsLock: 0x3A,
  NumLock: 0xE045, ScrollLock: 0x46, Numpad7: 0x47, Numpad8: 0x48, Numpad9: 0x49, NumpadSubtract: 0x4A, Numpad4: 0x4B, Numpad5: 0x4C, Numpad6: 0x4D, NumpadAdd: 0x4E, Numpad1: 0x4F,
  Numpad2: 0x50, Numpad3: 0x51, Numpad0: 0x52, NumpadDecimal: 0x53, IntlBackslash: 0x56, F11: 0x57, F12: 0x58, IntlRo: 0x73, NumpadComma: 0x7E,
  NumpadEnter: 0xE01C, ControlRight: 0xE01D, NumpadDivide: 0xE035, PrintScreen: 0xE037, AltRight: 0xE038, Home: 0xE047, ArrowUp: 0xE048, PageUp: 0xE049, ArrowLeft: 0xE04B,
  ArrowRight: 0xE04D, End: 0xE04F, ArrowDown: 0xE050, PageDown: 0xE051, Insert: 0xE052, Delete: 0xE053, MetaLeft: 0xE05B, MetaRight: 0xE05C, ContextMenu: 0xE05D,
  AudioVolumeMute: 0xE020, AudioVolumeDown: 0xE02E, AudioVolumeUp: 0xE030,
};
'1234567890'.split('').forEach((c, i) => { SCAN['Digit' + c] = 0x02 + i; });
for (const [row, at] of [['QWERTYUIOP', 0x10], ['ASDFGHJKL', 0x1E], ['ZXCVBNM', 0x2C]]) row.split('').forEach((c, i) => { SCAN['Key' + c] = at + i; });
for (let i = 1; i <= 10; i++) SCAN['F' + i] = 0x3A + i;

const num = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : null);

// m: { t: 'move' | 'down' | 'up' | 'wheel' | 'key', … }; x e y de 0 a 1, na tela mostrada; area: essa tela, em pixels reais.
// null: não é um comando de mouse ou teclado que valha
function toHelper(m, area) {
  if (m.t === 'key') {
    const scan = typeof m.code === 'string' && Object.hasOwn(SCAN, m.code) ? SCAN[m.code] : null;
    return scan === null ? null : { op: 'rkey', scan: scan & 0xFF, ext: scan > 0xFF ? 1 : 0, down: m.down === true ? 1 : 0 };
  }
  if (!['move', 'down', 'up', 'wheel'].includes(m.t)) return null;
  const x = num(m.x, 0, 1), y = num(m.y, 0, 1);
  if (x === null || y === null) return null;
  const at = { op: 'rmouse', act: m.t, x: area.x + Math.round(x * (area.width - 1)), y: area.y + Math.round(y * (area.height - 1)) };
  if (m.t === 'move') return at;
  if (m.t === 'wheel') {
    const dx = num(m.dx, -1200, 1200), dy = num(m.dy, -1200, 1200);
    return dx === null || dy === null ? null : { ...at, dx: Math.round(dx), dy: Math.round(dy) };
  }
  return Number.isInteger(m.b) && m.b >= 0 && m.b <= 4 ? { ...at, button: m.b } : null; // como no navegador: 0 esquerdo, 1 meio, 2 direito, 3 e 4 laterais
}

module.exports = { toHelper, SCAN };
