// Modelo e esforço de raciocínio do Codex: a escolha do usuário, o que é compatível, os pedidos por voz e o diagnóstico.
// Nada aqui consulta uma IA: a resposta a “qual modelo estou usando?” sai do que o app pediu e do que os eventos da sessão disseram.
//
// Três coisas diferentes, que nunca se misturam:
//   solicitado  o que o usuário escolheu, ou o padrão
//   sessão      o que o Codex anotou para a conversa (thread/start e thread/settings/updated). É um eco do pedido:
//               ele repete até um modelo que não existe, então não prova o que respondeu
//   efetivo     o que um evento confirmou (no Codex, só model/rerouted; no Claude, o modelo que vem em cada resposta). Sem evento: “não informado”
const { randomUUID } = require('crypto');
const { row } = require('./runs');

const UNKNOWN = 'não informado';
const EFFORTS = { none: 'nenhum', minimal: 'mínimo', low: 'baixo', medium: 'médio', high: 'alto', xhigh: 'muito alto', max: 'máximo', ultra: 'ultra' };
// numa tarefa falada, a demora pesa mais: é o padrão do 2M Listen, seja qual for o do modelo
const DEFAULT_EFFORT = 'low';
// Modo rápido: o modelo que a OpenAI descreve como feito para usar o computador, enquanto o usuário não escolher outro
const FAST_MODEL = 'gpt-6.1-terra';
// O “ultra” liga a delegação a outros agentes mesmo com multi_agent desligado, e eles agiriam por fora do app (sem registro nem “Interromper”)
const BLOCKED = new Set(['ultra']);
const NO_ULTRA = 'O esforço “ultra” não fica disponível aqui: ele delega partes da tarefa a outros agentes, que agiriam por fora do 2M Listen, sem o botão Interromper.';
// Os perfis só mudam o esforço. Os textos resumem as descrições que o Codex dá a cada esforço (model/list) e o guia de raciocínio da OpenAI:
// https://developers.openai.com/api/docs/guides/reasoning
const PROFILES = [
  { id: 'rapido', label: 'Rápido', effort: 'low', text: 'Raciocínio mais leve: responde mais rápido e gasta menos tokens. Menos indicado para tarefas difíceis.' },
  { id: 'equilibrado', label: 'Equilibrado', effort: 'medium', text: 'Equilibra velocidade e profundidade, para as tarefas do dia a dia.' },
  { id: 'aprofundado', label: 'Raciocínio aprofundado', effort: 'high', text: 'Pensa mais, para problemas complexos: demora mais e gasta mais tokens.' },
];
// as descrições vêm do Codex em inglês; o que não estiver aqui aparece como veio
const PT = {
  'Our most capable and intuitive model.': 'O modelo mais capaz e intuitivo da OpenAI.',
  'Previous generation model for complex coding and professional work.': 'Geração anterior, para programação complexa e trabalho profissional.',
  'Fast, go-to model for coding and everyday work.': 'Rápido, para programação e o trabalho do dia a dia.',
  'Efficient model that excels at visual understanding and computer use.': 'Eficiente, com destaque em entender imagens e usar o computador.',
  'Previous generation model for coding and everyday work.': 'Geração anterior, para programação e o trabalho do dia a dia.',
  'Legacy model for coding and everyday work.': 'Modelo antigo, para programação e o trabalho do dia a dia.',
  'Fast and affordable model for easier tasks.': 'Rápido e econômico, para tarefas mais fáceis.',
  'Legacy fast model for simpler tasks.': 'Modelo antigo e rápido, para tarefas simples.',
  'Fast responses with lighter reasoning': 'Respostas rápidas, com raciocínio mais leve.',
  'Balances speed and reasoning depth for everyday tasks': 'Equilibra velocidade e profundidade no dia a dia.',
  'Greater reasoning depth for complex problems': 'Mais profundidade, para problemas complexos.',
  'Extra high reasoning depth for complex problems': 'Profundidade extra, para problemas complexos.',
  'Maximum reasoning depth for the hardest problems': 'Profundidade máxima, para os problemas mais difíceis.',
};
const CLAUDE = { '': 'padrão da conta', sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku' };
const effortName = (e) => (e ? EFFORTS[e] || e : UNKNOWN);
const str = (v) => (typeof v === 'string' ? v : '');

// do model/list para o que o app guarda
function toCatalog(list, standard = '') {
  const models = list.filter(m => m && !m.hidden && typeof m.model === 'string').map(m => ({
    id: m.model, label: str(m.displayName) || m.model, description: str(m.description), effort: str(m.defaultReasoningEffort),
    efforts: (m.supportedReasoningEfforts || []).filter(e => e && typeof e.reasoningEffort === 'string').map(e => ({ id: e.reasoningEffort, description: str(e.description) })),
    // a faixa “Fast” do Codex: mais velocidade no mesmo modelo. Em alguns ela gasta mais do limite da conta (costly)
    ...(m.serviceTiers?.some(t => t?.id === 'priority') ? { tier: 'priority', costly: /increased usage/i.test(str(m.serviceTiers.find(t => t?.id === 'priority').description)) } : {}),
    ...(m.upgradeInfo?.retirementAt ? { retires: m.upgradeInfo.retirementAt * 1000 } : {}),
  }));
  return { at: new Date().toISOString(), standard: standard || list.find(m => m?.isDefault)?.model || '', models };
}
const validCatalog = (c) => !!c && Array.isArray(c.models) && c.models.length > 0 && c.models.every(m => m && typeof m.id === 'string' && typeof m.label === 'string' && Array.isArray(m.efforts));

class Models {
  // cfg: as preferências do app (codexModel, codexEffort e codexCatalog são daqui); runs: runs.js, opcional
  constructor({ cfg = {}, save = () => {}, runs = null, onChange = () => {} } = {}) {
    Object.assign(this, { cfg, save, runs, onChange });
    cfg.codexModel = str(cfg.codexModel); cfg.codexEffort = str(cfg.codexEffort);
    if (!validCatalog(cfg.codexCatalog)) cfg.codexCatalog = null;
    this.live = null;    // sessão do Codex aberta: { standard, provider, told }
    this.current = null; // execução em andamento
    this.claude = null;  // modelo da sessão aberta do Claude; a escolha dele só vale na próxima
    this.last = {};      // última execução de cada IA, como foi registrada
  }
  get catalog() { return this.cfg.codexCatalog; }
  setCatalog(list, standard) {
    const c = toCatalog(list, standard);
    if (!c.models.length) return;
    this.cfg.codexCatalog = c;
    try { this.save(); } catch {} // é só uma cópia do que o Codex informa
    this.onChange();
  }

  // ------------------------------------------------------------ o que é compatível
  get standard() { return this.live?.standard || this.catalog?.standard || ''; }
  get fast() { return !!this.cfg.fast; }
  // o modelo de quem não escolheu nenhum
  get base() { return this.fast && this.find(FAST_MODEL) ? FAST_MODEL : this.standard; }
  find(id) { return this.catalog?.models.find(m => m.id === id); }
  label(id) { return id ? this.find(id)?.label || id : UNKNOWN; }
  efforts(id) { return (this.find(id)?.efforts || []).filter(e => !BLOCKED.has(e.id)); }
  // sem a lista do modelo não dá para afirmar que não aceita: quem decide é o Codex
  accepts(id, effort) { return !BLOCKED.has(effort) && (!this.find(id) || this.efforts(id).some(e => e.id === effort)); }
  standardEffort(id) {
    const m = this.find(id);
    return [DEFAULT_EFFORT, m?.effort].find(e => e && this.accepts(id, e)) || this.efforts(id)[0]?.id || DEFAULT_EFFORT;
  }
  // O que vai para o Codex no próximo pedido. Escolha que deixou de valer vira o padrão, com aviso; a preferência fica guardada.
  next() {
    const want = { model: this.cfg.codexModel, effort: this.cfg.codexEffort }, notes = [], origin = { model: want.model ? 'escolha' : this.base !== this.standard ? 'rapido' : 'padrao', effort: want.effort ? 'escolha' : 'padrao' };
    let model = want.model || this.base, effort = want.effort;
    if (want.model && this.catalog && !this.find(want.model)) {
      model = this.base; origin.model = 'substituido';
      notes.push(`O modelo ${want.model} não está mais disponível na sua conta. Usando o padrão, ${this.label(model)}.`);
    }
    if (effort && !this.accepts(model, effort)) {
      effort = this.standardEffort(model); origin.effort = 'substituido';
      notes.push(`${this.label(model)} não aceita o esforço ${effortName(want.effort)}. Usando ${effortName(effort)}.`);
    }
    effort = effort || this.standardEffort(model);
    // a faixa rápida só entra sozinha quando o Codex não diz que ela gasta mais do limite
    const m = this.find(model), tier = this.fast && m?.tier && !m.costly ? m.tier : '';
    return { model, effort, tier, asked: { model: want.model || model, effort: want.effort || effort }, origin, notes };
  }

  // ------------------------------------------------------------ escolher
  when() {
    if (!this.live) return 'Vale a partir do primeiro pedido da próxima sessão com o Codex.';
    return this.current ? 'Vale a partir do próximo pedido; o que está em andamento termina como começou.' : 'Vale a partir do próximo pedido, sem reiniciar a sessão.';
  }
  // undefined = não mexe; '' = padrão. Devolve { ok, text }
  choose({ model = this.cfg.codexModel, effort } = {}) {
    const no = (text) => ({ ok: false, text });
    if (typeof model !== 'string' || (effort !== undefined && typeof effort !== 'string')) return no('Escolha inválida.');
    if (model && model !== this.cfg.codexModel && !this.find(model)) return no(this.catalog ? `O modelo ${model} não está disponível na sua conta. Disponíveis: ${this.names()}.` : this.noList());
    const real = model && (!this.catalog || this.find(model)) ? model : this.base;
    if (BLOCKED.has(effort)) return no(NO_ULTRA);
    if (effort && !this.accepts(real, effort)) return no(`${this.label(real)} não aceita o esforço ${effortName(effort)}. Compatíveis: ${this.effortNames(real)}. Nada mudou.`);
    let extra = '';
    if (effort === undefined) {
      effort = this.cfg.codexEffort;
      if (effort && !this.accepts(real, effort)) { extra = ` O esforço ${effortName(effort)} não serve para este modelo e voltou ao padrão.`; effort = ''; }
    }
    this.cfg.codexModel = model; this.cfg.codexEffort = effort;
    let kept = '';
    try { this.save(); } catch (e) { kept = ` Não consegui salvar (${e.message}): vale só até fechar o app.`; }
    this.onChange();
    const use = this.next();
    return { ok: true, text: `Codex: ${this.words(use)}.${extra} ${this.when()}${kept}` };
  }
  // vale na hora para o app e, no Codex, no próximo pedido; no Claude, o esforço baixo vale na próxima sessão
  setFast(on) {
    this.cfg.fast = !!on;
    let kept = '';
    try { this.save(); } catch (e) { kept = ` Não consegui salvar (${e.message}): vale só até fechar o app.`; }
    this.onChange();
    return { ok: true, text: (on ? 'Modo rápido ligado: menos esperas.' : 'Modo rápido desligado.') + kept };
  }
  reset(what = { model: true, effort: true }) { return this.choose({ ...(what.model ? { model: '' } : {}), ...(what.effort ? { effort: '' } : {}) }); }
  words({ asked, origin, tier }) {
    const from = { escolha: '', padrao: ' (padrão$)', rapido: ' (modo rápido)', substituido: ' (indisponível; será usado o padrão)' };
    return `modelo ${this.label(asked.model)}${from[origin.model].replace('$', ' do Codex')}, esforço ${effortName(asked.effort)}${from[origin.effort].replace('$', ' do 2M Listen')}${tier ? ', faixa rápida' : ''}`;
  }
  names() { return (this.catalog?.models || []).map(m => m.label).join(', '); }
  effortNames(id) { return this.efforts(id).map(e => effortName(e.id)).join(', ') || UNKNOWN; }
  noList() { return 'Ainda não tenho a lista de modelos do Codex. Ela chega quando uma sessão com ele começa, ou nas configurações → Atualizar lista.'; }

  // ------------------------------------------------------------ execuções
  open(live) { this.live = { ...live, told: new Set() }; this.onChange(); }
  shut() { this.live = null; this.onChange(); }
  // cada aviso uma vez por sessão
  news(notes) { return notes.filter(n => !this.live?.told.has(n) && (this.live?.told.add(n), true)); }
  begin({ engine, provider, asked, origin, tier = '' }) {
    const run = { id: randomUUID(), at: new Date().toISOString(), t0: performance.now(), engine, provider, asked, origin, tier, session: null, effective: {}, fallback: false, error: null };
    this.current = run; this.onChange();
    return run;
  }
  // status: ok | erro | interrompido | encerrado (a sessão acabou no meio)
  end(run, status) {
    if (!run || run.done) return;
    run.done = true;
    if (this.current === run) this.current = null;
    this.last[run.engine] = row(run, status, performance.now() - run.t0);
    if (this.runs) this.runs.save(this.last[run.engine]);
    this.onChange();
  }
  clearRuns() { this.last = {}; if (this.runs) this.runs.clear(); this.onChange(); }

  // ------------------------------------------------------------ diagnóstico
  report(engine) {
    const now = this.current?.engine === engine ? this.current : null, next = this.next();
    const last = now ? row(now, 'andamento', 0) : this.last[engine] || this.runs?.list().find(r => r.ia === engine) || null;
    const which = now ? 'pedido em andamento' : 'último pedido', at = last && !now ? new Date(last.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
    const codex = engine === 'codex', name = (id) => (id ? (codex ? this.label(id) : id) : UNKNOWN);
    const claude = this.claude ?? this.cfg.model ?? '', saved = this.cfg.model ?? '';
    const asked = codex ? this.words(now || next) : `modelo ${CLAUDE[claude] || claude}, esforço não definido pelo app`;
    const later = codex ? (now && this.words(now) !== this.words(next) ? this.words(next) : '') : claude !== saved ? `modelo ${CLAUDE[saved] || saved}` : '';
    return {
      ia: codex ? 'Codex' : 'Claude', asked, later, which, at,
      // o mesmo a que “Restaurar padrão” volta
      standard: codex ? `modelo ${name(this.base)}${this.base !== this.standard ? ` (modo rápido; o do Codex é ${name(this.standard)})` : ''}, esforço ${effortName(this.standardEffort(this.base))}` : 'modelo Sonnet, esforço definido pelo Claude',
      session: last && (last.modelo_sessao || last.esforco_sessao) ? `modelo ${name(last.modelo_sessao)}, esforço ${effortName(last.esforco_sessao)}` : UNKNOWN,
      confirmed: `modelo ${name(last?.modelo_efetivo)}${last?.fallback ? ` (o Codex trocou; o solicitado era ${name(last.modelo_solicitado)})` : ''}, esforço ${effortName(last?.esforco_efetivo)}`,
      source: last?.fonte || '', fallback: !!last?.fallback, none: !last, notes: codex ? next.notes : [],
    };
  }
  describe(engine) {
    const r = this.report(engine), codex = engine === 'codex';
    return [`${r.ia}. Solicitado: ${r.asked}.`, r.later && `${engine === 'codex' ? 'No próximo pedido' : 'Na próxima sessão'}: ${r.later}.`, ...r.notes,
      r.none ? 'Confirmado: não informado, porque ainda não houve nenhum pedido.' : `Confirmado pela sessão no ${r.which}: ${r.confirmed}.${codex && !r.source ? ' O Codex só avisa quando troca o modelo pedido.' : ''}`].filter(Boolean).join(' ');
  }
  // tudo o que o painel mostra
  view(engine) {
    const use = this.next(), { model } = use;
    const list = this.runs?.list() || [], { asked } = this.current?.engine === engine ? this.current : use, claude = this.claude ?? this.cfg.model ?? '';
    const report = this.report(engine), last = this.current || this.last[engine] || list.find(r => r.ia === engine);
    return {
      engine, fast: this.fast, swapped: report.fallback && (last.asked?.model || last.modelo_solicitado) === asked.model, when: this.when(), choice: { model: this.cfg.codexModel, effort: this.cfg.codexEffort },
      line: engine === 'codex' ? `${asked.model ? this.label(asked.model) : 'Modelo padrão do Codex'} · esforço ${effortName(asked.effort)}` : `Claude · ${CLAUDE[claude] || claude}`,
      standard: { model: this.label(this.base), effort: effortName(this.standardEffort(model)) },
      models: (this.catalog?.models || []).map(m => ({ id: m.id, label: m.label, description: PT[m.description] || m.description, retires: m.retires || 0 })),
      efforts: this.efforts(model).map(e => ({ id: e.id, label: effortName(e.id), description: PT[e.description] || e.description })),
      profiles: PROFILES.map(p => ({ ...p, on: use.effort === p.effort, ok: !!this.catalog && this.accepts(model, p.effort) })),
      at: this.catalog?.at || '', ultra: this.find(model)?.efforts.some(e => BLOCKED.has(e.id)) ? NO_ULTRA : '',
      report, runs: list.length,
      recent: list.slice(0, 20).map(r => ({ em: r.em, ia: r.ia, asked: `${r.modelo_solicitado || UNKNOWN} · ${effortName(r.esforco_solicitado)}`, confirmed: `${r.modelo_efetivo || UNKNOWN} · ${effortName(r.esforco_efetivo)}`, ms: r.duracao_ms, status: r.status, fallback: !!r.fallback })),
    };
  }

  // ------------------------------------------------------------ por voz ou por escrito
  // texto → comando, ou null se não for sobre isto (vai para a IA)
  command(text) { return parse(text, this.catalog?.models || []); }
  // devolve { text } ou, se o nome serve para mais de um modelo, { question, options }
  run(c, engine) {
    if (c.type === 'status') return { text: this.describe(engine) };
    if (c.type === 'list') return { text: this.list(c) };
    if (c.type === 'profiles') return { text: this.profiles() };
    if (c.type === 'when') return { text: engine === 'codex' ? this.when() : `No Claude, a troca de modelo vale na próxima sessão. No Codex: ${this.when()}` };
    if (c.type === 'fast') return this.setFast(c.on);
    if (c.type === 'reset') return this.choose({ ...(c.model ? { model: '' } : {}), ...(c.effort ? { effort: '' } : {}) });
    if (c.type === 'missing') return { ok: false, text: this.catalog ? `Não há um modelo “${c.name}” na sua conta. Disponíveis: ${this.names()}.` : this.noList() };
    if (c.type === 'effort') return this.choose({ effort: c.effort });
    if (c.ids.length === 1) return this.choose({ model: c.ids[0], effort: c.effort });
    return { question: 'Qual destes modelos?', options: c.ids.slice(0, 5).map(id => ({ label: this.label(id), text: `Usar o modelo ${this.label(id)}${c.effort ? ` com esforço ${effortName(c.effort)}` : ''}` })) };
  }
  list({ models, efforts, ids }) {
    if (!this.catalog) return this.noList();
    if (ids) return ids.map(id => `Esforços de ${this.label(id)}: ${this.effortNames(id)}.`).join(' ');
    const { model } = this.next();
    return [models && `Modelos do Codex: ${this.names()}.`, efforts && `Esforços de ${this.label(model)}: ${this.effortNames(model)}.`, `Perfis: rápido, equilibrado e raciocínio aprofundado. Os detalhes estão nas configurações.`].filter(Boolean).join(' ');
  }
  profiles() {
    const { model } = this.next();
    return ['Os perfis só mudam o esforço, não o modelo.', ...PROFILES.map(p => `${p.label} (esforço ${effortName(p.effort)}): ${p.text}${this.accepts(model, p.effort) ? '' : ` ${this.label(model)} não aceita este esforço.`}`)].join(' ');
  }
}

// ---------------------------------------------------------------- os pedidos
// A frase inteira tem de ser sobre o modelo da IA: “use o modelo de contrato” e “qual o modelo desta impressora” são tarefas, não comandos.
const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/(\d)\s*[.,]\s*(\d)/g, '$1.$2')
  .replace(/([a-z])(\d)/g, '$1 $2').replace(/[^a-z0-9.]+/g, ' ').replace(/(?<!\d)\.|\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
const re = (s) => new RegExp(`^${s}$`);
const PRE = /^(?:(?:ei|ok|entao|e|por favor|codex|claude|assistente|(?:me )?(?:diga|diz|fala|fale|informe|responda)|(?:eu )?(?:quero|queria|gostaria de) saber|voce pode (?:me )?(?:dizer|falar)) )+/;
const POST = /(?: (?:por favor|agora|ai|no momento|neste momento|nesta sessao|(?:no|do) codex|da ia|(?:pra|para) mim))+$/;
const THING = '(?:(?:o|a|os|as|do|de|dos) )?(?:nivel de )?(?:modelo|esforco|raciocinio)s?(?: de (?:ia|raciocinio|esforco|linguagem))?';
const SUBJECT = `${THING}(?: e (?:(?:qual|que) )?(?:(?:e|eh) )?${THING})?`;
const IN_USE = '(?:que )?(?:(?:eu|voce|vc|a gente|o codex|o claude|o assistente) )?(?:(?:estou|estamos|esta|ta|to|tou|e|foi|estao|esta sendo) )?(?:usando|usados?|em uso|usa|uso|atual|atuais|ativos?|configurados?|selecionados?|rodando|respondeu|respondendo)(?: no ultimo pedido)?';
const VERB = '(?:us[ae]r?|mud[ae]r?|tro(?:c|qu)\\w+|colo(?:c|qu)\\w+|bot[ae]r?|defin\\w+|alter\\w+|ajust\\w+|selecion\\w+|escolh\\w+|poe|ponha|ativ[ae]r?|quero(?: usar)?|pass[ae]r?|aument\\w+|diminu\\w+|deix\\w+)';
const BACK = '(?:restaur\\w*|volt\\w*|retorn\\w*|redefin\\w*|reset\\w*|us[ae]r?|mud[ae]r?|tro(?:c|qu)\\w+)(?: a usar)?';
const LEVELS = [['muito alto|altissimo|extra alto|x ?high', 'xhigh'], ['nenhum', 'none'], ['minimo|minimal', 'minimal'], ['baixo|leve|low', 'low'], ['medio|moderado|medium', 'medium'], ['alto|high', 'high'], ['maximo|max', 'max'], ['ultra', 'ultra']];
const LEVEL = `(?:${LEVELS.map(l => l[0]).join('|')})`;
const level = (s) => s && LEVELS.find(([w]) => re(`(?:${w})`).test(s))?.[1];
const EFFORT = '(?:nivel de )?(?:esforco|raciocinio)(?: de raciocinio)?';
const TO = '(?: (?:para|pra|pro|ao|a|o|os|as|em|no|com|um|de|do|como|nivel)\\b)*';

const STATUS = [re(`(?:com )?(?:qual|que|quais)(?: (?:e|eh|sao|foi))? ${SUBJECT}(?: (?:e|eh) (?:esse|este))? ${IN_USE}`), re(`(?:qual|que)(?: (?:e|eh))?(?: a)? ia ${IN_USE}`), re(`(?:(?:eu|voce|vc) )?(?:estou|esta|ta|to) usando (?:qual|que) ${SUBJECT}`), re(`${SUBJECT} (?:atual|atuais|em uso)`)];
const STATUS_BARE = re(`(?:qual|quais)(?: (?:e|eh|sao))? ${SUBJECT}`); // sem “estou usando”, só se for claro que é da IA
const LIST = re('(?:(?:quais|que)(?: (?:sao|os|as))*|(?:liste|listar?|mostr[ae]r?|ver|veja)(?: (?:me|os|as|quais|sao))*) (?:modelos|esforcos|niveis|perfis)(?: (?:e|de) (?:(?:os|quais) )?(?:modelos|esforcos|esforco|niveis|perfis|raciocinio|ia))*'
  + '( (?:(?:que )?(?:estao |sao )?(?:disponiveis|compativeis|existentes|existem)|(?:que )?(?:eu )?(?:posso|consigo|da para|da pra) (?:usar|escolher)|(?:que )?(?:voce )?(?:tem|aceita|oferece))(?: com (?:o |este |esse )?modelo(?: atual)?)?)?');
// “quais esforços o GPT 6.2 Sol aceita”, “quais esforços são compatíveis com o Luna”
const LIST_OF = re('(?:quais|que)(?: (?:sao|os))* (?:esforcos|niveis)(?: de (?:esforco|raciocinio))? (?:(?:que )?(?:o )?(?:modelo )?(.+?) (?:aceita|suporta|oferece|permite|tem)|(?:(?:que )?(?:sao|estao) )?(?:compativeis|disponiveis|aceitos)(?: (?:com|para|pra|pelo|no|em|o|modelo))+ (.+))');
// “perfis” sozinho pode ser de qualquer coisa: só com o raciocínio, o Codex ou o nome de um deles por perto
const PROFILE_TALK = re('(?:(?:me )?(?:expli\\w+|descrev\\w+)|(?:quais|que|qual|como)(?: (?:e|eh|sao|funcionam|a|as))*(?: diferencas?(?: (?:entre|de|dos))?)?)(?: (?:os|o|dos|entre))* (?:perfis|perfil)( (?:(?:de|e|o|do|da|ou|existem|disponiveis|raciocinio|esforco|ia|codex|rapido|equilibrado|aprofundado) ?)+)?');
const WHEN = re(`quando (?:e que )?(?:(?:a|uma|essa|esta) )?(?:troca|mudanca|alteracao|escolha) (?:de |do )?${SUBJECT} (?:entra(?:ra)? em vigor|(?:passa|comeca) a valer|vale|e aplicada|faz efeito)|quando (?:entra em vigor|vale) (?:a )?(?:troca|mudanca|alteracao|escolha) (?:de |do )?${SUBJECT}`);
const RESET = [re(`${BACK}${TO} ${SUBJECT}(?: (?:para|pra|ao|o))* (?:padrao|padroes)`), re(`${BACK}${TO} (?:padrao|padroes) ${SUBJECT}`)];
const SET_EFFORT = re(`(?:${VERB})?${TO} ?${EFFORT}(?: do modelo)?${TO} (${LEVEL})`);
const SET_PROFILE = re(`(?:${VERB})?${TO} ?(?:perfil(?: de raciocinio)?(?: de)?(?: raciocinio)?|(?:modo (?:de )?)?raciocinio) (rapido|equilibrado|aprofundado|profundo)`);
const SET_MODEL = re(`(?:${VERB})?${TO} ?(?:modelo)?${TO} ?(.+?)(?: (?:com|e)(?: o)? ${EFFORT}${TO} (${LEVEL}))?`);

const FAST = re('((?:des)?(?:lig|ativ)\\w+|us[ae]r?|entr\\w+|tir\\w+|sai\\w*)(?: (?:o|a|no|do|em))? (?:modo|velocidade) rapid[oa]');

const NUMBERS = { zero: 0, um: 1, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9 };
// “GPT seis ponto três Astra” → gpt 6.3 astra
const spoken = (s) => s.split(' ').map(w => NUMBERS[w] ?? w).join(' ').replace(/(\d) ponto (\d)/g, '$1.$2');
const tokens = (s) => spoken(plain(s)).split(' ').filter(w => w && w !== 'gpt');

// os modelos com todas estas palavras no nome; o nome completo ganha dos parecidos
function named(want, models) {
  if (!want.length) return [];
  const hits = models.filter(x => { const k = tokens(`${x.id} ${x.label}`); return want.every(w => k.includes(w)); });
  const exact = hits.filter(x => tokens(x.label).length === want.length || tokens(x.id).length === want.length);
  return (exact.length ? exact : hits).map(x => x.id);
}
const isName = (s) => /^gpt \d[\d.]*(?: \w+)?$/.test(s);

function parse(text, models) {
  const all = plain(text), about = /\b(?:codex|da ia|de ia)\b/.test(all), t = all.replace(PRE, '').replace(POST, '');
  const has = { model: /\bmodelos?\b/.test(t), effort: /\b(?:esforcos?|raciocinio|niveis)\b/.test(t) };
  if (STATUS.some(r => r.test(t)) || (STATUS_BARE.test(t) && (about || has.effort))) return { type: 'status', query: true };
  const f = FAST.exec(t);
  if (f) return { type: 'fast', on: !/^(?:des|tir|sai)/.test(f[1]) };
  if (WHEN.test(t)) return { type: 'when', query: true };
  const p = PROFILE_TALK.exec(t);
  if (p && (p[1]?.trim() || about)) return { type: 'profiles', query: true };
  const of = LIST_OF.exec(t), whose = of && spoken(of[1] || of[2]);
  if (whose) {
    const ids = named(tokens(whose), models);
    if (ids.length) return { type: 'list', query: true, efforts: true, ids };
    if (isName(whose)) return { type: 'missing', query: true, name: whose };
  }
  const l = LIST.exec(t.replace(/ (?:do|no) codex\b/g, ''));
  if (l && (l[1] || about || has.effort)) return { type: 'list', query: true, models: has.model || !has.effort, efforts: has.effort || !has.model };
  if (RESET.some(r => r.test(t)) || (about && re(`${BACK}${TO} padrao`).test(t))) return { type: 'reset', model: has.model || !has.effort, effort: has.effort || !has.model };
  let m = SET_PROFILE.exec(t);
  if (m) return { type: 'effort', effort: { rapido: 'low', equilibrado: 'medium' }[m[1]] || 'high' };
  m = SET_EFFORT.exec(t);
  if (m) return { type: 'effort', effort: level(m[1]) };
  if (!has.model && !/\bgpt\b/.test(t)) return null;
  m = SET_MODEL.exec(t);
  const name = m && spoken(m[1]), want = m ? tokens(m[1]) : [];
  if (!want.length) return null;
  const ids = named(want, models);
  if (ids.length) return { type: 'model', ids, effort: level(m[2]) };
  return isName(name) ? { type: 'missing', name } : null;
}

module.exports = { Models, PROFILES, parse, toCatalog, effortName };
