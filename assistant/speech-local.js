// Reconhecimento de fala no próprio computador, sem internet (só o primeiro uso baixa o modelo).
// Roda num processo à parte:  electron(como node) speech-local.js <pasta do modelo> <programa que envia o som> [args]
// O programa do som (helper.exe mic) escreve PCM 16 kHz mono de 16 bits; aqui saem os mesmos eventos do modo "speech" do helper.exe.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const gate = require('./gate');

const RATE = 16000, WINDOW = 512;
const PAUSE = 0.4;  // silêncio que fecha um trecho: ele já vai sendo transcrito enquanto a pessoa fala o resto
const QUIET = 0.7;  // silêncio que encerra a fala; se o pedido acabou mesmo, quem decide é o phrase.js
const QUICK = 0.12; // silêncio que basta para conferir se uma palavra curta foi “para”
// O idioma é fixo: o modelo recebe “português” antes de cada fala, então não tenta adivinhar o idioma nem traduz. Nomes em inglês (Edge, Discord) saem como são.
const LANGUAGE = 'pt';
const LIB_SHA = 'a6201488'; // a sherpa-onnx de vendor/ (scripts/voz.js). A do npm não lê este modelo: devolveria sempre texto vazio
const HF = 'https://huggingface.co/csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8/resolve/e8087fbfca7657daa7b26e19b91f4c4ce4f366ac/';
// tamanho e sha256 fixos: só entra o arquivo que foi testado
const FILES = [
  { name: 'cohere-encoder.int8.onnx', url: HF + 'cohere-encoder.int8.onnx', size: 754558826, sha: '7625f9d004119645e2060e4838ac89eeece62b7908d69b210a4d33af56723104' },
  { name: 'cohere-decoder.int8.onnx', url: HF + 'cohere-decoder.int8.onnx', size: 199935724, sha: '2cf352c3c11f894d5bee528a5adbaa66751dd541655996085e3fb0d7a52ed706' },
  { name: 'cohere-tokens.txt', url: HF + 'tokens.txt', size: 207432, sha: '21ab6cd6f8e45f78021764f2e904e66434ff3a82508463a7f0a218eada320899' },
  { name: 'silero_vad.onnx', url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx', size: 643854, sha: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6' },
];
// do modelo anterior, que escolhia o idioma sozinho: 670 MB que não servem mais
const OLD = ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'].flatMap(n => [n, n + '.part']);
const sizeOf = (f) => { try { return fs.statSync(f).size; } catch { return -1; } };

// Baixa o que faltar; se cair no meio, continua de onde parou na próxima vez.
async function download(dir, progress, files = FILES) {
  const missing = files.filter(f => sizeOf(path.join(dir, f.name)) !== f.size);
  if (!missing.length) return;
  fs.mkdirSync(dir, { recursive: true });
  const total = missing.reduce((n, f) => n + f.size, 0);
  let before = 0;
  for (const f of missing) {
    const file = path.join(dir, f.name), part = file + '.part';
    let have = Math.max(0, sizeOf(part));
    if (have > f.size) { fs.rmSync(part); have = 0; }
    if (have < f.size) {
      const res = await fetch(f.url, { headers: have ? { Range: `bytes=${have}-` } : {} });
      if (!res.ok) throw new Error(`o servidor respondeu ${res.status} para ${f.name}`);
      if (res.status !== 206) have = 0;
      const out = fs.openSync(part, have ? 'a' : 'w');
      try {
        for await (const chunk of res.body) { fs.writeSync(out, chunk); have += chunk.length; progress(Math.floor((before + have) / total * 100)); }
      } finally { fs.closeSync(out); }
    }
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(part)) hash.update(chunk);
    if (hash.digest('hex') !== f.sha) { fs.rmSync(part); throw new Error(`o arquivo ${f.name} chegou corrompido`); }
    fs.renameSync(part, file);
    before += f.size;
  }
}

// ruídos que o modelo transforma em palavra
const NOISE = /^(yeah|yep|uh|um|hum|hm+|mm+|mhm|mm-?hmm|ah|eh|oh|thank you|you)$/i;

const understood = (text) => { const bare = text.replace(/[.,!?…]+/g, '').trim(); return !!bare && !NOISE.test(bare) && /[a-z0-9à-ÿ]/i.test(bare); };
const count = (text) => (text.match(/[a-z0-9à-ÿ]+/gi) || []).length;
// os trechos num áudio só, com as pausas encurtadas
function glue(clips) {
  const gap = RATE * 0.3, out = new Float32Array(clips.reduce((n, c) => n + c.length + gap, 0));
  let at = 0; for (const c of clips) { out.set(c, at); at += c.length + gap; }
  return out;
}

// Junta os trechos de uma fala. Se a pessoa parou no meio do pedido e voltou a falar, reconhece também tudo junto (whole):
// “Gmail” sozinho sai errado, “Abra o… Gmail” sai certo. Quem diz que um pedido acabou é a sessão, com fresh().
// decode(samples) -> texto; talking() -> a pessoa está falando agora?
class Joiner {
  // push(samples, at, end): at e end = quando o trecho começou e terminou de ser falado
  constructor({ decode, talking, emit }) {
    Object.assign(this, { decode, talking, emit });
    this.jobs = []; this.parts = []; this.clips = []; this.at = 0; this.busy = false;
    this.before = []; this.said = ''; this.cuts = 0; this.tail = Promise.resolve();
  }
  fresh() { this.before = []; this.said = ''; }
  async push(samples, at, end) {
    this.jobs.push({ samples, at, end });
    if (this.busy) return;
    this.busy = true;
    while (this.jobs.length) {
      const job = this.jobs.shift();
      let text = '';
      try { text = String(await this.decode(job.samples)).trim(); } catch (e) { this.emit({ ev: 'error', code: 'outro', message: e.message }); }
      // “pare” não espera nada. No meio de um pedido, só vale se for a última coisa dita (“abra o Gmail… para… o Arthur”)
      if (gate.voiceCommand(text) && (!this.parts.length || (!this.jobs.length && !this.talking()))) {
        this.before.push(job.samples); this.parts = []; this.clips = []; this.cuts++;
        this.emit({ ev: 'final', text, at: job.at }); continue;
      }
      this.clips.push(job.samples);
      if (!understood(text)) { if (/[^\s.,!?…]/.test(text) || job.samples.length > RATE) this.missed = this.missed || job.at; }
      else { if (!this.parts.length) this.at = job.at; this.parts.push(text); }
      this.end = job.end; this.first = this.first || job.at;
      this.flush();
    }
    this.busy = false;
  }
  flush() {
    if (this.jobs.length || this.talking()) return;
    const { parts, clips, missed, end, before, said, cuts } = this, text = parts.join(' '), at = parts.length ? this.at : this.first;
    this.parts = []; this.clips = []; this.missed = 0; this.first = 0;
    const alone = () => {
      if (text) this.emit({ ev: 'final', text, at, ...(end ? { end } : {}) });
      else if (missed) this.emit({ ev: 'rejected', text: '', at: missed });
      else this.emit({ ev: 'nothing' }); // foi só um barulho: quem espera o resto da frase não precisa esperar mais
    };
    if (text) { this.before = [...before, ...clips]; this.said = `${said} ${text}`; }
    const all = [...before, ...clips];
    if (!before.length || !clips.length || all.reduce((n, c) => n + c.length, 0) > RATE * 25) return alone();
    this.tail = this.tail.then(async () => {
      let whole = '';
      try { whole = String(await this.decode(glue(all))).trim(); } catch {}
      if (cuts !== this.cuts) return; // disse “para” enquanto isso
      // o trecho sozinho não deu em nada, mas no contexto acrescentou alguma palavra
      const gained = understood(whole) && count(whole) > count(said);
      if (!text && !gained) return alone();
      if (!text && this.before === before) { this.before = all; this.said = whole; }
      this.emit({ ev: 'final', text, at, ...(end ? { end } : {}), ...(understood(whole) ? { whole } : {}) });
    });
  }
}

// nível para o medidor: -65 dB = 0, -20 dB = 100
function level(samples) {
  let sum = 0; for (const x of samples) sum += x * x;
  return Math.round(Math.max(0, Math.min(100, (20 * Math.log10(Math.max(1 / 32768, Math.sqrt(sum / samples.length))) + 65) / 45 * 100)));
}

async function main([dir, cmd, ...args]) {
  const emit = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  const fail = (code, message) => { process.stdout.write(JSON.stringify({ ev: 'error', code, message }) + '\n', () => process.exit(1)); };
  let sherpa, rec, vad, quick;
  try {
    let last = -1;
    await download(dir, (p) => { if (p !== last) { last = p; emit({ ev: 'preparing', text: `Baixando o reconhecimento de voz (só desta vez): ${p}%` }); } });
    emit({ ev: 'preparing', text: 'Preparando o microfone…' });
    for (const n of OLD) try { fs.rmSync(path.join(dir, n), { force: true }); } catch {} // em uso: fica para a próxima vez
    sherpa = require('sherpa-onnx-node');
    if (sherpa.gitSha1 !== LIB_SHA) throw new Error('a biblioteca de voz está desatualizada; feche o app e rode “npm install” na pasta dele');
    const f = (n) => path.join(dir, n);
    rec = await sherpa.OfflineRecognizer.createAsync({
      featConfig: { sampleRate: RATE, featureDim: 80 },
      modelConfig: {
        cohereTranscribe: { encoder: f('cohere-encoder.int8.onnx'), decoder: f('cohere-decoder.int8.onnx'), language: LANGUAGE, usePunct: 1, useItn: 1 },
        tokens: f('cohere-tokens.txt'), provider: 'cpu', numThreads: Math.max(1, Math.min(4, require('os').cpus().length >> 1)),
      },
    });
    const detector = (minSilenceDuration, minSpeechDuration) => new sherpa.Vad({ sileroVad: { model: f('silero_vad.onnx'), threshold: 0.5, minSilenceDuration, minSpeechDuration, maxSpeechDuration: 25, windowSize: WINDOW }, sampleRate: RATE, numThreads: 1 }, 60);
    vad = detector(PAUSE, 0.2); quick = detector(QUICK, 0.1);
  } catch (e) { return fail('modelo', e.message); }

  const decode = async (samples) => { const s = rec.createStream(); s.acceptWaveform({ samples, sampleRate: RATE }); return (await rec.decodeAsync(s)).text; };
  const joiner = new Joiner({ emit, talking: () => talking, decode });
  // “para” não pode esperar a pausa do fim da frase. Só olha palavras curtas ditas depois de um silêncio; o “não” fica para o caminho normal.
  const ago = (sample) => Date.now() - Math.round((total - sample) / RATE * 1000);
  let quickEnd = -RATE;
  async function checkStop(start, length) {
    const alone = start - quickEnd > 0.3 * RATE; quickEnd = start + length;
    if (!alone || length > 1.3 * RATE) return;
    const at = ago(start), from = Math.max(0, total - ring.length, start - RATE * 0.3);
    try { const text = (await decode(cut(Math.floor(from), Math.min(total, start + length + RATE * 0.1) | 0))).trim(); if (gate.voiceCommand(text) === 'parar' && !/^\s*n/i.test(text)) emit({ ev: 'stop', text, at }); } catch {} // a frase inteira ainda passa pelo joiner
  }
  // guarda os últimos 40 s para recortar a fala com uma folga: o detector come o começo das palavras curtas
  const ring = new Float32Array(RATE * 40);
  const cut = (from, to) => { const a = new Float32Array(to - from); for (let i = from; i < to; i++) a[i - from] = ring[i % ring.length]; return a; };
  let total = 0, rest = Buffer.alloc(0), talking = false, quietAt = 0, lastLevel = -1, zeros = 0, started = false;

  const mic = spawn(cmd, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let err = '';
  mic.stderr.on('data', d => { err += d; });
  mic.on('error', e => fail('outro', e.message));
  mic.on('close', () => {
    const n = (/erro:(-?\d+)/.exec(err) || [])[1];
    fail(n === '1' ? 'microfone' : 'outro', { 2: 'nenhum microfone encontrado. Conecte um e tente de novo.', 6: 'nenhum microfone encontrado. Conecte um e tente de novo.', 4: 'o microfone está sendo usado só por outro programa.' }[n] || 'o microfone parou de enviar som. Confira se ele está conectado.');
  });
  mic.stdout.on('data', (d) => {
    if (!started) { started = true; emit({ ev: 'listening' }); }
    rest = rest.length ? Buffer.concat([rest, d]) : d;
    const n = Math.floor(rest.length / 2 / WINDOW) * WINDOW;
    for (let o = 0; o < n; o += WINDOW) {
      const w = new Float32Array(WINDOW);
      let peak = 0;
      for (let i = 0; i < WINDOW; i++) { w[i] = rest.readInt16LE((o + i) * 2) / 32768; ring[(total + i) % ring.length] = w[i]; peak = Math.max(peak, Math.abs(w[i])); }
      total += WINDOW;
      vad.acceptWaveform(w); quick.acceptWaveform(w);
      while (!quick.isEmpty()) { const s = quick.front(false); quick.pop(); checkStop(s.start, s.samples.length); }
      // depois do fim de um trecho, ainda conta como falando até completar QUIET de silêncio
      if (vad.isDetected()) quietAt = total + (QUIET - PAUSE) * RATE;
      const now = total < quietAt;
      if (now !== talking) { talking = now; emit({ ev: 'hearing', on: now }); if (!now) setImmediate(() => { if (!joiner.busy) joiner.flush(); }); }
      while (!vad.isEmpty()) {
        const s = vad.front(false); vad.pop();
        const from = Math.max(0, total - ring.length, s.start - RATE * 0.3), to = Math.min(total, s.start + s.samples.length + RATE * 0.1);
        joiner.push(cut(Math.floor(from), Math.floor(to)), ago(s.start), ago(s.start + s.samples.length));
      }
      if (total % (WINDOW * 5) === 0) { const v = level(w); if (v !== lastLevel) { lastLevel = v; emit({ ev: 'level', v }); } }
      zeros = peak === 0 ? zeros + 1 : 0;
      if (zeros === 125) emit({ ev: 'problem', problem: 'Mute' }); // 4 s de silêncio digital: mudo ou sem sinal
    }
    rest = Buffer.from(rest.subarray(n * 2));
  });
  // quem abriu este processo fechou a entrada: desliga o microfone e sai
  process.stdin.on('end', () => { mic.kill(); process.exit(0); });
  process.stdin.on('data', () => joiner.fresh()); // a única coisa que a sessão diz: o pedido acabou, o próximo começa do zero
}

module.exports = { Joiner, download, level, LANGUAGE };
if (require.main === module) main(process.argv.slice(2));
