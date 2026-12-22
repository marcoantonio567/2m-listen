// Arquivos e PowerShell para a IA que não traz ferramentas próprias que passem pelo gate.js (o Codex; as do Claude Code já passam).
// Nomes e campos são os mesmos do Claude Code: assim as regras e as permissões liberadas valem igual para os dois.
// Nada aqui pergunta nada: quem chama só executa o que já foi liberado.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const MAX_FILE = 5 * 1024 * 1024, MAX_TEXT = 60000, TIMEOUT_MS = 2 * 60 * 1000;
const str = (description) => ({ type: 'string', description });
const tool = (name, description, properties, required) => ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } });
const file_path = str('Caminho completo do arquivo');
const TOOLS = [
  tool('Read', 'Lê um arquivo de texto.', { file_path, offset: { type: 'number', description: 'Primeira linha (a partir de 1)' }, limit: { type: 'number', description: 'Quantas linhas' } }, ['file_path']),
  tool('Write', 'Cria um arquivo de texto ou substitui o conteúdo inteiro. Se o arquivo já existe, leia-o antes com Read.', { file_path, content: str('Conteúdo completo') }, ['file_path', 'content']),
  tool('Edit', 'Troca um trecho exato de um arquivo de texto.', { file_path, old_string: str('Trecho atual, exatamente como está no arquivo; precisa ser único'), new_string: str('Trecho novo'), replace_all: { type: 'boolean', description: 'true troca todas as ocorrências' } }, ['file_path', 'old_string', 'new_string']),
  tool('PowerShell', 'Executa um comando no Windows PowerShell 5.1 e devolve a saída. Até 2 minutos.', { command: str('O comando exato') }, ['command']),
];
const cut = (s) => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + `\n(cortado: faltam ${s.length - MAX_TEXT} caracteres)` : s);

function load(file) {
  const st = fs.statSync(file);
  if (!st.isFile()) throw new Error('Não é um arquivo: ' + file);
  if (st.size > MAX_FILE) throw new Error('O arquivo é grande demais para ler por aqui.');
  // sem isto, um arquivo em outra codificação voltaria ao disco com os acentos estragados
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file)); } catch { throw new Error('Não é um arquivo de texto em UTF-8.'); }
}

class Files {
  constructor({ cwd, env }) { this.cwd = cwd; this.env = env; this.seen = new Set(); }
  // o mesmo caminho que o gate.js mostrou na confirmação
  at(p) {
    const file = path.win32.resolve(this.cwd, String(p || ''));
    if (!p || /^\\\\/.test(file)) throw new Error('Use o caminho completo de um arquivo deste computador.');
    return file;
  }
  // devolve o texto do resultado; rejeita se não deu certo
  async run(name, input, signal) {
    if (name === 'PowerShell') return this.shell(String(input.command || ''), signal);
    const file = this.at(input.file_path), key = file.toLowerCase();
    if (name === 'Read') {
      const lines = load(file).replace(/^\uFEFF/, '').split(/\r?\n/), from = Math.max(1, input.offset || 1);
      this.seen.add(key);
      return cut(lines.slice(from - 1, input.limit > 0 ? from - 1 + input.limit : undefined).join('\n')) || '(vazio)';
    }
    if (name === 'Write') {
      if (fs.existsSync(file) && !this.seen.has(key)) throw new Error('O arquivo já existe. Leia-o com Read antes de substituir.');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, String(input.content ?? ''), 'utf8');
      this.seen.add(key);
      return 'Gravado: ' + file;
    }
    if (name === 'Edit') {
      const text = load(file), crlf = (s) => s.replace(/\r?\n/g, '\r\n');
      let from = String(input.old_string || ''), to = String(input.new_string ?? '');
      if (!from) throw new Error('Informe o trecho atual.');
      if (text.includes('\r\n')) { from = crlf(from); to = crlf(to); }
      const n = text.split(from).length - 1;
      if (!n) throw new Error('Não encontrei esse trecho no arquivo.');
      if (n > 1 && !input.replace_all) throw new Error(`O trecho aparece ${n} vezes. Inclua mais texto em volta ou use replace_all.`);
      fs.writeFileSync(file, text.split(from).join(to), 'utf8');
      return 'Alterado: ' + file;
    }
    throw new Error('Ferramenta desconhecida: ' + name);
  }
  shell(command, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new Error('Interrompido pelo usuário.'));
      // -Command, e não -EncodedCommand: com ele os erros voltam em XML
      const script = `$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8\n${command}`;
      const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
        { cwd: this.cwd, env: this.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', end = '';
      for (const s of [p.stdout, p.stderr]) { s.setEncoding('utf8'); s.on('data', d => { if (out.length <= MAX_TEXT) out += d; }); }
      const kill = (why) => { end = end || why; if (p.pid) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {}); };
      const stop = () => kill('Interrompido pelo usuário.'), timer = setTimeout(() => kill('O comando passou de 2 minutos e foi encerrado.'), TIMEOUT_MS);
      signal?.addEventListener('abort', stop, { once: true });
      const done = (fn, v) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); fn(v); };
      p.on('error', e => done(reject, e));
      p.on('close', code => {
        const text = cut(out.trim());
        if (end) done(reject, new Error([end, text].filter(Boolean).join('\n')));
        else if (code) done(reject, new Error(`Código de saída ${code}.\n${text}`.trim()));
        else done(resolve, text || '(sem saída)');
      });
    });
  }
}

module.exports = { Files, TOOLS };
