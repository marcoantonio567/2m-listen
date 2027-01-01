// Instala (ou remove) o 2M Listen que roda direto desta pasta: os atalhos no Menu Iniciar e na Área de Trabalho e o item na lista de
// programas do Windows (Painel de Controle e Configurações → Aplicativos).
//   npm run instalar      npm run desinstalar
// Os atalhos abrem o app direto desta pasta, sem terminal. Assim, para valer uma mudança no código,
// basta fechar e abrir o app: não existe uma segunda cópia para manter atualizada.
// Remover nunca apaga esta pasta nem os dados do app. Com --painel (é o que o Windows chama), pergunta antes e fecha o app.
const { app, dialog, shell } = require('electron');
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const APP_ID = 'br.local.2mlisten'; // o mesmo do main.js: junta a janela ao atalho na barra de tarefas
const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\2m-listen-pasta'; // o instalador tem a dele e apaga esta (build/instalador.nsh)
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; // “Abrir com o Windows” (index.js)
const remove = process.argv.includes('--remover'), panel = process.argv.includes('--painel');
const links = [
  path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', '2M Listen.lnk'),
  path.join(app.getPath('desktop'), '2M Listen.lnk'),
];
const reg = (...args) => execFileSync(path.join(process.env.SystemRoot, 'System32', 'reg.exe'), args, { windowsHide: true, stdio: 'pipe' });
const starts = () => { try { return reg('query', RUN, '/v', APP_ID).toString().includes(ROOT); } catch { return false; } }; // só a desta pasta: o app instalado usa o mesmo nome
const listed = () => { try { reg('query', KEY); return true; } catch { return false; } };

const errors = [];
function attempt(what, fn) {
  try { fn(); console.log(`${remove ? 'Removido' : 'Criado'}: ${what}`); }
  catch (e) { errors.push(`${what}: ${e.message}`); console.error(`Erro em ${what}: ${e.message}`); }
}

function install() {
  for (const link of links) attempt(link, () => {
    const ok = shell.writeShortcutLink(link, 'create', {
      target: process.execPath,
      args: `"${ROOT}"`,
      cwd: ROOT,
      icon: path.join(ROOT, 'icon.ico'),
      iconIndex: 0,
      appUserModelId: APP_ID,
      description: 'Assistente de voz que controla o computador',
    });
    if (!ok) throw new Error('o Windows recusou a criação do atalho');
  });
  attempt('item na lista de programas do Windows', () => {
    // sem a versão: ela muda a cada atualização da pasta, e o número aqui ficaria velho
    const values = {
      DisplayName: '2M Listen (pasta do projeto)', Publisher: '2M Software', Comments: 'Assistente de voz que controla o computador',
      DisplayIcon: path.join(ROOT, 'icon.ico'), InstallLocation: ROOT,
      UninstallString: `"${process.execPath}" "${__filename}" --remover --painel`,
      QuietUninstallString: `"${process.execPath}" "${__filename}" --remover`,
    };
    for (const [name, value] of Object.entries(values)) reg('add', KEY, '/v', name, '/t', 'REG_SZ', '/d', value, '/f');
    for (const name of ['NoModify', 'NoRepair']) reg('add', KEY, '/v', name, '/t', 'REG_DWORD', '/d', '1', '/f');
  });
}

async function uninstall() {
  if (panel) {
    const { response } = await dialog.showMessageBox({
      type: 'question', title: '2M Listen', message: 'Desinstalar o 2M Listen?', buttons: ['Desinstalar', 'Cancelar'], defaultId: 0, cancelId: 1, noLink: true,
      detail: `O app será fechado, e os atalhos e o item na lista de programas serão removidos.\n\nA pasta do projeto (${ROOT}) e as suas configurações continuam no computador.`,
    });
    if (response !== 0) return;
    attempt('app aberto', () => execFileSync(process.execPath, [ROOT, '--fechar'], { windowsHide: true, stdio: 'ignore', timeout: 15000 }));
  }
  for (const link of links) attempt(link, () => fs.rmSync(link, { force: true }));
  attempt('item na lista de programas do Windows', () => { if (listed()) reg('delete', KEY, '/f'); });
  attempt('abertura junto com o Windows', () => { if (starts()) reg('delete', RUN, '/v', APP_ID, '/f'); });
}

app.whenReady().then(async () => {
  await (remove ? uninstall() : install());
  if (panel && errors.length) dialog.showErrorBox('2M Listen', 'Nem tudo foi removido:\n\n' + errors.join('\n'));
  app.exit(errors.length ? 1 : 0);
});
app.on('window-all-closed', () => {});
