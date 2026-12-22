// O que se diz ao próprio app sobre a interface dele: abrir e fechar as configurações, ver a conversa, levar a resposta ao Bloco de Notas.
// Só a frase inteira vale, e quem responde é o app, sem consultar a IA. Testado em test/app-commands.test.js.
const { norm, LEADING } = require('./phrase');

const POLITE = /^(?:(?:por favor|por gentileza|claude|codex|assistente|voce pode|pode|eu quero|quero|queria) )+|(?: (?:por favor|por gentileza|pra mim|para mim|ai))+$/g;
const OPEN = '(?:abr[ae]|abrir|mostr[ae]|mostrar|ver|exib[ae]|exibir)', CLOSE = '(?:fech[ae]|fechar|escond[ae]|esconder)';
const THING = '(?:configurac(?:ao|oes)|preferencias|ajustes)';
const MINE = '(?: (?:do|da|no|desse|deste) (?:programa |aplicativo |app )?(?:assistente|aplicativo|app|(?:2 ?m|dois m|dois eme)(?: \\w+)?|listen\\w*|lissen|lisen))'; // como o nome sai no reconhecimento de voz
const whole = (s) => new RegExp(`^${s}$`);
const CONFIG = whole(`${OPEN} (?:(?:as |a )?${THING}${MINE}|(?:as |a )?(?:suas?|tuas?) ${THING})`);
const BARE = whole(`${OPEN} (?:as |a )?${THING}`);
const HIDE = whole(`${CLOSE} (?:as |a )?(?:suas? )?${THING}(${MINE})?`);
const TALK = whole(`${OPEN} (?:a nossa conversa|nossa conversa|(?:a |o )?(?:conversa|historico)(?: com o assistente|${MINE}))`);
const NOTE = whole('(?:abr[ae]|abrir|mostr[ae]|mostrar|coloqu?[ae]|colocar|bot[ae]|botar|pass[ae]|passar) (?:(?:a |essa |esta )?(?:sua |ultima )?resposta|o que voce (?:disse|respondeu)) (?:no|pro|para o) bloco de notas');

// 'config' | 'which' (de quem são as configurações?) | 'close' | 'talk' | 'note' | ''. open: as configurações estão na tela
function command(text, { open = false } = {}) {
  const t = norm(text).replace(LEADING, '').replace(POLITE, '').trim(), hide = HIDE.exec(t);
  if (CONFIG.test(t)) return 'config';
  if (BARE.test(t)) return 'which';
  if (hide && (open || hide[1])) return 'close';
  return TALK.test(t) ? 'talk' : NOTE.test(t) ? 'note' : '';
}
const WHICH = {
  question: 'Quais configurações?',
  options: [['Do 2M Listen', 'do 2M Listen'], ['Do Windows', 'do Windows'], ['Do programa em uso', 'do programa em uso']].map(([label, of]) => ({ label, text: `Abrir as configurações ${of}` })),
};

module.exports = { command, WHICH };
