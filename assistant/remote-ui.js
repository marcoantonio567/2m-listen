// O módulo “Acesso remoto” da janela. Usa o que o ui.js já tem ($, act, el, when, tell, sure). Age na hora, sem o rascunho de Salvar. Quem confere tudo é o app (index.js, remoteSet).
const STATE = { desligado: '', ligando: 'Ligando ao servidor…', pronto: 'Pronto para conectar.', fora: 'Sem ligação com o servidor. Tentando de novo…', recusado: '' };
const WAY = { aceite: 'com aceite', senha: 'com senha' };
const END = { aqui: 'encerrada por você', outro: 'encerrada pelo outro lado', recusada: 'recusada', 'sem resposta': 'sem resposta', senha: 'senha incorreta', 'sem senha': 'sem senha configurada', bloqueada: 'bloqueada por senhas erradas',
  ocupado: 'estava ocupado', indisponivel: 'não disponível', conexao: 'não conseguiu conectar', perdida: 'a conexão caiu', conferencia: 'falhou na conferência de segurança', tela: 'não foi possível mostrar a tela', servidor: 'sem servidor', desligado: 'acesso desligado' };
const lasted = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`; };

let ready = false; // já tem o código de ativação
async function loadRemote() {
  const r = await act('remote');
  ready = !!r.server; $('rem-on').checked = r.on; $('rem-body').hidden = !r.on;
  $('rem-server').textContent = r.server ? `Servidor: ${r.server}. Para trocar, cole outro código.` : 'Começa com https:// e é o mesmo para todos os computadores. Quem instalou o servidor tem esse código.';
  $('rem-state').textContent = r.server ? r.note || STATE[r.state] : 'Falta o código de ativação: cole-o em “Servidor”, mais abaixo.'; $('rem-state').classList.toggle('bad', r.state === 'recusado');
  $('rem-id').textContent = r.id ? 'ID ' + r.id : '';
  $('rem-go').disabled = r.state !== 'pronto' || r.active;
  $('rem-allow').checked = r.allow; $('rem-startup').checked = r.startup;
  if (document.activeElement !== $('rem-name')) $('rem-name').value = r.name;
  $('rem-pw').placeholder = r.password ? '•••••••• (configurada)' : 'nenhuma';
  $('rem-pw-note').textContent = r.locked ? 'Bloqueada por um tempo: houve muitas senhas erradas. Guardar uma senha nova libera.' : r.password ? 'Quem souber essa senha entra sem ninguém aceitar, e o aviso aparece do mesmo jeito.' : 'Sem senha, só entra quem alguém aceitar na hora. Com ela, entra sem ninguém aqui: use uma só para isto.';
  $('rem-pw-off').parentElement.hidden = !r.password;
  $('rem-log').firstElementChild.textContent = `Registro de conexões (${r.log.length})`; $('rem-clear').disabled = !r.log.length;
  $('rem-list').replaceChildren(...r.log.map((x) => {
    const li = el('li'), who = x.nome ? `${x.nome} (${x.id})` : x.id, text = el('div', x.inicio ? (x.sentido === 'recebida' ? `${who} controlou este computador` : `Você controlou ${who}`) : x.sentido === 'recebida' ? `${who} tentou entrar` : `Você chamou ${who}`);
    text.append(el('small', [when(x.em), WAY[x.entrada], x.inicio && x.fim && lasted(x.duracao_ms), x.rota === 'repassada' && 'pelo servidor', x.fim ? END[x.motivo] || 'encerrada' : r.active ? 'em andamento' : 'o app fechou antes do fim'].filter(Boolean).join(' · ')));
    li.append(text);
    return li;
  }));
}
const setRemote = async (name, value) => { const r = await act('remoteSet', name, value); tell(r); await loadRemote(); return r; };
const form = (id, run) => $(id).addEventListener('submit', (e) => { e.preventDefault(); run(); });

for (const i of document.querySelectorAll('.rem-form input')) i.addEventListener('pointerdown', () => act('focus')); // só agora tira o foco do programa em uso
for (const name of ['allow', 'startup']) $('rem-' + name).onchange = (e) => setRemote(name, e.target.checked);
// sem o código não liga: diz o que falta e já leva ao campo
$('rem-on').onchange = async (e) => { await setRemote('on', e.target.checked); if (!ready) { $('rem-code-form').scrollIntoView({ block: 'center' }); $('rem-code').focus({ preventScroll: true }); } };
form('rem-code-form', async () => { if ((await setRemote('code', $('rem-code').value))?.ok) $('rem-code').value = ''; });
form('rem-dial', async () => { const password = $('rem-pass').value; $('rem-pass').value = ''; tell(await act('remoteDial', $('rem-to').value, password)); });
form('rem-pw-form', async () => { if ((await setRemote('password', $('rem-pw').value))?.ok) $('rem-pw').value = ''; });
$('rem-pw-new').onclick = async () => { $('rem-pw').value = await act('remotePassword'); tell({ ok: true, text: 'Anote a senha antes de guardar: depois ela não aparece mais.' }); };
$('rem-pw-off').onclick = () => setRemote('removePassword');
$('rem-name').onchange = (e) => setRemote('name', e.target.value);
sure($('rem-clear'), 'Clique de novo para limpar o registro', async () => tell(await act('clearAccesses')));
