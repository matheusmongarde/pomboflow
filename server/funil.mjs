// O que cada cartão do funil precisa contar: há quanto tempo está ali, quem falou por último, o que vem depois e se está esfriando.
import { todos, agora } from './db.mjs';
import { plano } from './campos.mjs';
import { regras } from './regras.mjs';

const SUGERE = { novo: 24, conversando: 72, proposta: 120, negociando: 48, cliente: 1440 };
/** Horas para esfriar: o tempo da etapa, a sugestão pelo nome dela ou a regra geral. Zero = nunca. */
export function esfriaHoras(e) { if (e.esfria_horas !== null && e.esfria_horas !== undefined) return e.esfria_horas; const g = regras().esfria * 24; return g ? SUGERE[plano(e.nome)] ?? g : 0; }
const mapa = (sql, ...a) => new Map(todos(sql, ...a).map((x) => [x.c, x]));
/** Um cartão por contato, montado de uma vez só: o custo não cresce com o número de cartões na tela. */
export function cartoes() {
  const t = Date.now(); const ag = agora(); const et = new Map(todos('SELECT id,nome,esfria_horas,ordem FROM etapas').map((e) => [e.id, { ...e, horas: esfriaHoras(e) }]));
  const ult = mapa('SELECT contato_id c, max(criada_em) em, direcao, conversa_id v FROM mensagens WHERE contato_id IS NOT NULL GROUP BY contato_id');
  const lem = mapa('SELECT contato_id c, min(para_em) em, texto, quem, id FROM lembretes WHERE feito_em IS NULL AND contato_id IS NOT NULL GROUP BY contato_id');
  const reu = mapa("SELECT contato_id c, min(inicio) em, titulo texto FROM reunioes WHERE estado='marcada' AND fim>? AND contato_id IS NOT NULL GROUP BY contato_id", ag);
  const pro = mapa("SELECT m.contato_id c, min(e.proxima_em) em, m.assunto texto FROM entregas e JOIN mensagens m ON m.id=e.mensagem_id WHERE e.estado='programado' AND m.contato_id IS NOT NULL GROUP BY m.contato_id");
  const flu = mapa("SELECT x.contato_id c, max(x.criada_em) em, a.nome texto, a.id FROM execucoes x JOIN automacoes a ON a.id=x.automacao_id WHERE x.estado='andando' GROUP BY x.contato_id");
  const pen = mapa("SELECT contato_id c, min(ultima_em) em, id FROM conversas WHERE contato_id IS NOT NULL AND pasta='entrada' AND estado='aberta' AND ultima_direcao='entrada' AND (adiada_ate IS NULL OR adiada_ate<=?) GROUP BY contato_id", ag);
  return new Map(todos('SELECT c.id,c.etapa_id,c.etapa_em,c.criado_em,c.responsavel_id,u.nome responsavel FROM contatos c LEFT JOIN usuarios u ON u.id=c.responsavel_id').map((c) => {
    const u = ult.get(c.id); const e = et.get(c.etapa_id); const prox = [['lembrete', lem], ['reuniao', reu], ['email', pro]].map(([tipo, m]) => { const x = m.get(c.id); return x && { tipo, em: x.em, texto: x.texto, ...(x.quem ? { quem: x.quem } : {}) }; }).filter(Boolean).sort((a, b) => (a.em < b.em ? -1 : 1))[0] || null;
    const desde = [u?.em, c.etapa_em || c.criado_em].filter(Boolean).sort().at(-1); const h = (t - Date.parse(desde)) / 36e5; const pendente = pen.get(c.id) || null; const cuidando = prox && Date.parse(prox.em) > t;
    return [c.id, { etapa_em: c.etapa_em || c.criado_em, ultimo: u ? { em: u.em, quem: u.direcao === 'entrada' ? 'cliente' : 'empresa' } : null, conversa_id: pendente?.id || u?.v || null, proxima: prox, pendente: pendente ? pendente.em : null, responsavel: c.responsavel || '', fluxo: flu.get(c.id)?.texto || '', parado_horas: Math.floor(h), esfria_horas: e?.horas || 0, esfriando: Boolean(e?.horas && h > e.horas && !pendente && !cuidando) }];
  }));
}
