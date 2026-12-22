// 2M Listen: o assistente de voz do 2M Prompt como programa independente.
const { app } = require('electron');
const { execFileSync } = require('child_process');
const assistant = require('./assistant');

// name: claude ou codex
function findBin(name) {
  try {
    const out = execFileSync('where.exe', [name], { encoding: 'utf8', windowsHide: true });
    const lines = out.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    return lines.find(l => l.toLowerCase().endsWith('.exe')) || lines.find(l => l.toLowerCase().endsWith('.cmd')) || lines[0] || null;
  } catch { return null; }
}

// não herda o ambiente de uma sessão do Claude Code, caso o app seja aberto de dentro de uma
function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^CLAUDE_CODE_/.test(k) || ['CLAUDECODE', 'CLAUDE_PID', 'ELECTRON_RUN_AS_NODE', 'ELECTRON_NO_ATTACH_CONSOLE'].includes(k)) delete env[k];
  }
  return env;
}

app.setAppUserModelId('br.local.2mlisten');
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.whenReady().then(() => assistant.init({
    cleanEnv, findBin,
    showMain: () => {}, hasMain: () => false, closeMain: () => {}, isMain: () => false, // não há janela principal
  }));
  app.on('second-instance', () => { if (app.isReady()) assistant.reveal(); });
  app.on('will-quit', () => assistant.dispose());
  app.on('window-all-closed', () => app.quit());
}
