// Textos compridos no Bloco de Notas: ali dá para ler com calma, rolar, copiar e usar o leitor de tela. O que é curto fica na legenda.
// Cada texto é um arquivo na pasta do app; só os últimos ficam. Para guardar um, “Salvar como”.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const KEEP = 20;
const notepad = (file) => new Promise((ok, fail) => {
  const p = spawn('notepad.exe', [file], { detached: true, stdio: 'ignore' });
  p.once('error', fail); p.once('spawn', () => { p.unref(); ok(); });
});

class Notes {
  constructor(dir, open = notepad) { this.dir = dir; this.open = open; this.n = 0; }
  // devolve o caminho do arquivo aberto
  async show(title, text) {
    const now = new Date(), two = (n) => String(n).padStart(2, '0');
    // o nome vem da IA: só letras, números e espaços. A data na frente deixa os arquivos em ordem
    const name = String(title || '').replace(/[^\p{L}\p{N} -]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Texto do assistente';
    const at = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}h${two(now.getMinutes())}m${two(now.getSeconds())}s`;
    fs.mkdirSync(this.dir, { recursive: true });
    const file = path.join(this.dir, `${at} ${two(++this.n % 100)} ${name}.txt`);
    fs.writeFileSync(file, String(text).replace(/\r?\n/g, '\r\n'), 'utf8');
    this.prune();
    await this.open(file);
    return file;
  }
  prune() {
    const mine = fs.readdirSync(this.dir).filter(f => /^\d{4}-\d\d-\d\d \d\dh\d\dm\d\ds \d\d .*\.txt$/.test(f)).sort();
    for (const f of mine.slice(0, -KEEP)) try { fs.rmSync(path.join(this.dir, f)); } catch {}
  }
}

module.exports = { Notes, KEEP };
