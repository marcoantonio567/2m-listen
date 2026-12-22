const test = require('node:test');
const assert = require('node:assert');
const { command } = require('../assistant/app-commands');

const all = (kind, list, opt) => { for (const t of list) assert.strictEqual(command(t, opt), kind, t); };
test('abrir as configurações do app, como o nome sai na fala', () => all('config', ['Abra as configurações do 2M Listen', 'abre as configurações do dois M Listen, por favor', 'Mostre as configurações do assistente', 'Abrir configurações do aplicativo', 'Abra as suas configurações', 'quero ver as preferências do Listen']));
test('sem dizer de quem são, pergunta; do Windows ou de outro programa é tarefa', () => {
  all('which', ['Abra as configurações', 'Abrir configurações.', 'Mostre as configurações, por favor']);
  all('', ['Abra as configurações do Windows', 'Abra as configurações do Chrome', 'Abrir as configurações do programa em uso', 'Abra as configurações de som', 'Abra as opções', 'Abra as configurações e ligue o bluetooth', 'Configurações']);
});
test('fechar vale com elas abertas, ou se disser de quem são', () => {
  all('close', ['Feche as configurações', 'Pode fechar as configurações'], { open: true });
  all('', ['Feche as configurações']); all('close', ['Feche as configurações do assistente']);
});
test('conversa e Bloco de Notas', () => {
  all('talk', ['Mostre a conversa do assistente', 'Mostrar o histórico do 2M Listen', 'Abra a nossa conversa']);
  all('note', ['Mostre a resposta no bloco de notas', 'Abra a sua resposta no Bloco de Notas', 'coloque o que você disse no bloco de notas']);
  all('', ['Abra o bloco de notas', 'Mostre a conversa do Arthur', 'Abra o bloco de notas e escreva olá', 'Escreva a resposta no bloco de notas', 'Abra a mensagem no bloco de notas']);
});
