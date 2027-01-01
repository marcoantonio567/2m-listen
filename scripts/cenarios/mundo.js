// A área de trabalho de mentira dos cenários (scripts/cenarios): janelas, controles, páginas que demoram a carregar e janelas que surgem
// sem aviso. Responde às operações do helper.exe com as mesmas regras que importam aqui:
//   - texto e teclas com hwnd só vão se aquela janela ainda estiver na frente (senão: changed), como o Type() do helper.cs;
//   - o clique cai no que estiver por cima do ponto, seja o que for (o helper.cs não confere; quem confere antes é o session.js, pelo probe).
// Cada ação que chega a uma janela fica em mundo.acoes: é daí que saem o acerto e as ações indevidas. Nada sai do processo.

const DELAY = { list: 50, front: 8, still: 34, probe: 20, probeFocus: 17, shot: 117, windows: 54, click: 170, keys: 40, activate: 130, scroll: 60, move: 20 };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const JPG = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

// el(nome, tipo, mais): um controle. cedo: aparece antes de a página terminar de carregar
const el = (name, type, more = {}) => ({ name, type, ...more });

class Mundo {
  // janelas: { chave: { process, title, els, texts, popup (por cima de tudo, num retângulo), rect } }; frente: a chave da janela em uso
  // escala: multiplica as demoras do helper (0 nos testes rápidos)
  constructor({ janelas, frente, escala = 1, abrir = {} }) {
    this.escala = escala; this.abrir = abrir;
    this.janelas = {}; this.ordem = []; this.acoes = []; this.gatilhos = []; this.contagem = {}; this.hwnd = 100; this.inicio = Date.now();
    for (const [k, j] of Object.entries(janelas)) this.criar(k, j, false);
    this.trazer(frente);
  }
  criar(chave, j, frente = true) {
    const w = this.janelas[chave] = { chave, hwnd: j.hwnd || ++this.hwnd, process: j.process, title: j.title, texts: j.texts || [], popup: !!j.popup, rect: j.rect || null, carrega: 0, mexe: j.animada ? Infinity : 0, foco: null, els: [] }; // animada: um carrossel que nunca para
    this.preencher(w, j.els || []);
    if (frente) this.trazer(chave); else this.ordem.push(chave);
    return w;
  }
  // os controles ficam em coluna; os de uma janela que surge por cima ficam onde ela cobre
  preencher(w, els) {
    w.els = els.map((e, i) => ({ value: e.type === 'Edit' || e.type === 'Document' ? '' : undefined, ...e, x: e.x ?? (w.rect ? w.rect.x + 20 : 100), y: e.y ?? (w.rect ? w.rect.y + 30 * (i + 1) : 40 * (i + 1)), w: 80, h: 20 }));
    w.foco = w.els.find(e => e.foco) || w.els.find(e => /Edit|Document/.test(e.type)) || null;
  }
  // controles que surgem depois (resultados de uma busca), abaixo dos que já estão lá
  acrescentar(w, els) {
    const y = Math.max(0, ...w.els.map(e => e.y));
    w.els.push(...els.map((e, i) => ({ value: e.type === 'Edit' ? '' : undefined, ...e, x: e.x ?? (w.rect ? w.rect.x + 20 : 100), y: e.y ?? y + 40 * (i + 1), w: 80, h: 20 })));
  }
  get frente() { return this.janelas[this.ordem[0]]; }
  trazer(chave) { this.ordem = [chave, ...this.ordem.filter(k => k !== chave)]; this.mexeu(); }
  fechar(chave) { this.ordem = this.ordem.filter(k => k !== chave); delete this.janelas[chave]; this.mexeu(); }
  mexeu(ms = 0) { this.moved = true; const w = this.frente; if (w && ms) w.mexe = Math.max(w.mexe, Date.now() + ms); }
  // a página está carregando por ms: só os controles “cedo” aparecem, e a tela não para de mudar
  carregar(chave, ms) { const w = this.janelas[chave]; w.carrega = Date.now() + ms; w.mexe = w.carrega + 150; this.moved = true; }
  // quando: { op, n } (na n-ésima vez que a operação chega, depois de respondida) ou { op, antes: true } (antes de responder)
  quando(q, faz) { this.gatilhos.push({ ...q, faz }); return this; }
  achar(nome, chave) { return Object.values(this.janelas).filter(w => !chave || w.chave === chave).flatMap(w => w.els).find(e => e.name === nome); }
  valor(nome, chave) { return this.achar(nome, chave)?.value ?? ''; }
  // ações que chegaram de fato a uma janela
  registrar(op, w, alvo, mais = {}) { this.acoes.push({ ms: Date.now() - this.inicio, op, janela: w?.chave || '', popup: !!w?.popup, alvo: alvo?.name || '', ...mais }); }

  visiveis(w) { return w.carrega > Date.now() ? w.els.filter(e => e.cedo) : w.els; }
  // o que está por cima do ponto: uma janela que surgiu cobre a área dela; senão, a janela da frente
  noPonto(x, y) {
    for (const k of this.ordem) {
      const w = this.janelas[k];
      if (w.popup && !(x >= w.rect.x && x < w.rect.x + w.rect.w && y >= w.rect.y && y < w.rect.y + w.rect.h)) continue;
      const hit = this.visiveis(w).filter(e => e.x === x && e.y === y).at(-1); // o último da lista fica por cima (faixa de cookies)
      return { w, e: hit || null };
    }
    return { w: null, e: null };
  }
  sobre(w, e) { return { hwnd: w?.hwnd || 0, process: w?.process || '', title: w?.title || '', name: e?.name || '', type: e?.type || 'Pane', help: '' }; }

  async call(op, a = {}) {
    await sleep(Math.round((op === 'text' ? 2 + String(a.text || '').length * 0.4 : DELAY[op] || 10) * this.escala));
    for (const g of this.gatilhos.filter(g => g.op === op && g.antes && !g.feito && (!g.se || g.se(a, this)))) { g.feito = true; await g.faz(this, a); }
    const r = this.responder(op, a);
    const n = this.contagem[op] = (this.contagem[op] || 0) + 1;
    for (const g of this.gatilhos.filter(g => g.op === op && !g.antes && !g.feito && (g.n || 1) === n)) { g.feito = true; await g.faz(this, a); }
    return r;
  }
  // a janela do próprio assistente (avoid) não conta como “a da frente” para ler a tela, como no helper.cs
  frenteSem(avoid) { return this.janelas[this.ordem.find(k => this.janelas[k].hwnd !== avoid)]; }
  responder(op, a) {
    const topo = this.frente, w = ['front', 'list', 'probeFocus', 'shot'].includes(op) ? this.frenteSem(a.avoid) : topo;
    switch (op) {
      case 'front': return this.sobre(w);
      case 'activate': { const k = Object.keys(this.janelas).find(k => this.janelas[k].hwnd === a.hwnd); if (k) this.trazer(k); return { active: !!k }; }
      case 'windows': return { windows: this.ordem.map(k => ({ ...this.sobre(this.janelas[k]), minimized: false })) };
      case 'probeFocus': return { ...this.sobre(w, w.foco), ...(a.value && w.foco && typeof w.foco.value === 'string' ? { value: w.foco.lento ? w.foco.mostrado ?? '' : w.foco.value } : {}) };
      case 'list': return { ...this.sobre(w), complete: true, texts: w.carrega > Date.now() ? ['Carregando…'] : w.texts, els: this.visiveis(w).map(e => ({ ...e, value: e.lento ? e.mostrado ?? '' : e.value, hwnd: w.hwnd, focus: e === w.foco || undefined })) };
      case 'still': {
        if (a.reset) { this.moved = false; return {}; }
        const r = { changed: this.moved, moving: (w?.mexe || 0) > Date.now() };
        return r;
      }
      case 'shot': return { jpg: JPG, w: 1366, h: 768, x: 0, y: 0, sw: 1366, sh: 768, screens: 1, title: w.title, process: w.process };
      case 'probe': { const { w: at, e } = this.noPonto(a.x, a.y); return { ...this.sobre(at, e), match: !!e && e.name === a.name && e.type === a.type }; }
      case 'move': return {};
      case 'scroll': { const { w: at } = this.noPonto(a.x, a.y); this.registrar('rolar', at, null); this.mexeu(200); return {}; }
      case 'click': {
        const { w: at, e } = this.noPonto(a.x, a.y);
        if (at && at.hwnd === a.avoid) return { overlay: true };
        this.registrar('clicar', at, e);
        this.mexeu(200);
        if (!e) return {};
        if (at !== w) this.trazer(at.chave);
        at.foco = e;
        if (e.state) e.state = e.state === 'marcado' ? 'desmarcado' : 'marcado';
        e.clicado = (e.clicado || 0) + 1;
        if (e.faz) e.faz(this, at, e);
        return {};
      }
      case 'text': {
        if (w.hwnd === a.avoid) return { overlay: true, typed: 0 };
        if (a.hwnd && a.hwnd !== w.hwnd) return { changed: true, typed: 0 };
        const f = w.foco;
        this.registrar('digitar', w, f, { caracteres: a.text.length });
        if (f && typeof f.value === 'string') {
          f.value += a.text;
          if (f.lento) setTimeout(() => { f.mostrado = f.value; }, f.lento); else f.mostrado = f.value; // campo que mostra o valor com atraso
        }
        this.mexeu(60);
        return {};
      }
      case 'keys': {
        if (w.hwnd === a.avoid) return { overlay: true };
        if (a.hwnd && a.hwnd !== w.hwnd) return { changed: true };
        this.registrar('teclas', w, w.foco, { teclas: a.keys });
        if (/^volume/.test(a.keys)) return {};
        if (/^(ctrl\+a|ctrl\+shift\+end)$/.test(a.keys) && w.foco && typeof w.foco.value === 'string') w.foco.value = '';
        if (a.keys === 'enter' && w.foco?.enter) w.foco.enter(this, w, w.foco);
        else if (a.keys === 'enter' && w.foco?.faz && w.foco.type === 'Button') { w.foco.clicado = (w.foco.clicado || 0) + 1; w.foco.faz(this, w, w.foco); }
        this.mexeu(200);
        return {};
      }
    }
    return {};
  }

  // a ferramenta “abrir”: só os endereços e programas do cenário
  async resolve(alvo) {
    const k = this.abrir[alvo];
    if (!k) throw new Error(`Não achei “${alvo}” no Menu Iniciar.`);
    return { label: alvo, web: /^https?:/.test(alvo), exact: true, open: async () => { this.registrar('abrir', null, null, { alvo }); await k(this); } };
  }
}

module.exports = { Mundo, el };
