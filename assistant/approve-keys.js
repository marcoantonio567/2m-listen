// Enter e Esc na confirmação de permissão (o Ctrl+Alt+O, que permite de qualquer programa, é do index.js). Só valem com a confirmação ativa: a janela do assistente em foco e o foco dentro da confirmação.
// O painel nunca toma o foco sozinho: quem ativa a confirmação é o usuário, clicando nela ou no ícone. Assim, um Enter dado em outro programa ou num campo não permite nada.
// As teclas que a própria IA manda não chegam aqui: o helper.cs as recusa quando o foco está no painel.

// e: { key, repeat, isTrusted, ctrlKey, altKey, shiftKey, metaKey, isComposing }; at: { active (confirmação ativa?), button (o foco está num botão dela?), ready (já dá para permitir?),
//   editing (o foco está no campo de corrigir o pedido: ali Enter refaz o pedido corrigido e Esc fecha o campo, nunca permitem nem recusam) }
// Devolve 'permitir', 'recusar', 'ignorar' (a tecla não faz nada, nem o que faria sozinha) ou null (segue o normal)
function approveKey(e, { active, button, ready, editing }) {
  if (!active || !e.isTrusted || e.isComposing || editing) return null;
  const enter = e.key === 'Enter', plain = !(e.ctrlKey || e.altKey || e.shiftKey || e.metaKey);
  if (e.key === 'Escape') return plain && !e.repeat ? 'recusar' : 'ignorar';
  if (!enter && !(button && e.key === ' ')) return null;
  if (e.repeat || !plain) return 'ignorar'; // tecla que já vinha apertada não é uma resposta a esta pergunta
  if (button) return null;                  // num botão, a tecla é a daquele botão: em Recusar, recusa
  return ready ? 'permitir' : 'ignorar';
}

if (typeof module !== 'undefined') module.exports = { approveKey };
