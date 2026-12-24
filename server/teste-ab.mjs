// Teste A/B que não mente: mede a mesma janela para os dois lados, ignora robô, exige gente suficiente e aceita dizer "não deu para saber".
import { um } from './db.mjs';

export const TESTA = { assunto: 'Assunto', conteudo: 'Conteúdo', remetente: 'Remetente', horario: 'Horário' };
export const METRICAS = { abriram: 'Aberturas', clicaram: 'Cliques', responderam: 'Respostas de gente', positivas: 'Respostas positivas', reunioes: 'Reuniões marcadas', avancaram: 'Avanço no funil' };
export const EMPATE = { A: 'O resto recebe o A', metade: 'Continuo dividindo meio a meio', perguntar: 'Espero você escolher' };
// Resposta de gente: não é aviso automático e veio daquele e-mail. Positiva: fala em fechar, marcar ou preço, e não recusa nem reclama.
const VEIO = "r.direcao='entrada' AND r.contato_id=m.contato_id AND r.criada_em>m.criada_em AND (r.in_reply_to=m.message_id OR r.conversa_id=m.conversa_id) AND coalesce(json_extract(r.autenticacao,'$.robo'),0)=0";
const tem = (s, x) => `EXISTS(SELECT 1 FROM json_each(${s}.intencoes) j WHERE j.value IN (${x.map((y) => `'${y}'`).join(',')}))`;
const ate = (campo) => `(?3=0 OR ${campo}<=strftime('%Y-%m-%dT%H:%M:%fZ',coalesce((SELECT min(e.saiu_em) FROM entregas e WHERE e.mensagem_id=m.id),m.criada_em),'+'||?3||' minutes'))`;
const S = {
  chegaram: "EXISTS(SELECT 1 FROM entregas e WHERE e.mensagem_id=m.id AND e.estado IN ('entregue','enviado'))",
  abriram: `EXISTS(SELECT 1 FROM rastros r WHERE r.mensagem_id=m.id AND r.automatico=0 AND ${ate('r.em')})`,
  clicaram: `EXISTS(SELECT 1 FROM rastros r WHERE r.mensagem_id=m.id AND r.tipo='clicou' AND r.automatico=0 AND ${ate('r.em')})`,
  responderam: `EXISTS(SELECT 1 FROM mensagens r WHERE ${VEIO} AND ${ate('r.criada_em')})`,
  positivas: `EXISTS(SELECT 1 FROM mensagens r JOIN sinais s ON s.mensagem_id=r.id WHERE ${VEIO} AND ${tem('s', ['fechar', 'agendar', 'preco'])} AND NOT ${tem('s', ['recusa', 'reclamacao'])} AND ${ate('r.criada_em')})`,
  reunioes: `EXISTS(SELECT 1 FROM reunioes r WHERE r.contato_id=m.contato_id AND r.estado<>'cancelada' AND r.criada_em>m.criada_em AND ${ate('r.criada_em')})`,
  avancaram: `EXISTS(SELECT 1 FROM etapa_passagens p JOIN etapas n ON n.id=p.etapa_id LEFT JOIN etapas o ON o.id=p.de_id WHERE p.contato_id=m.contato_id AND p.de_id IS NOT NULL AND n.ordem>coalesce(o.ordem,-1) AND p.em>m.criada_em AND ${ate('p.em')})`,
};
/** Placar por versão. Com `horas`, só conta o que aconteceu até esse tempo depois de cada e-mail sair: quem saiu antes não leva vantagem. */
export const placar = (id, horas = 0) => Object.fromEntries(['A', 'B'].map((v) => [v, um(`SELECT count(*) mandados, ${Object.entries(S).map(([k, x]) => `coalesce(sum(${x}),0) ${k}`).join(', ')} FROM mensagens m WHERE m.campanha_id=?1 AND m.variante=?2 AND ?3>=0`, id, v, Math.round(horas * 60))]));

const LF = [0]; const lf = (n) => { for (let i = LF.length; i <= n; i++) LF.push(LF[i - 1] + Math.log(i)); return LF[n]; };
/** Teste exato de Fisher, dos dois lados: a chance de uma diferença dessas aparecer por sorte. Vale também para grupo pequeno. */
export function sorte(a, na, b, nb) {
  const k = a + b; const n = na + nb; if (!na || !nb || !k || k === n) return 1; const lp = (x) => lf(na) - lf(x) - lf(na - x) + lf(nb) - lf(k - x) - lf(nb - k + x) - (lf(n) - lf(k) - lf(n - k)); const obs = lp(a); let p = 0; for (let x = Math.max(0, k - nb); x <= Math.min(k, na); x++) { const l = lp(x); if (l <= obs + 1e-9) p += Math.exp(l); } return Math.min(1, p);
}
const pc = (x) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0).replace('.', ',')}%`;
/** Quem ganhou, ou por que ainda não dá para dizer. */
export function decide(p, { metrica = 'responderam', minimo = 30 } = {}) {
  const [A, B] = [p.A, p.B]; const nome = METRICAS[metrica].toLowerCase(); const ta = A.chegaram ? A[metrica] / A.chegaram : 0; const tb = B.chegaram ? B[metrica] / B.chegaram : 0; const nada = (porque) => ({ vencedor: null, porque, sorte: null });
  if (Math.min(A.chegaram, B.chegaram) < minimo) return nada(`Poucos envios: precisa de ${minimo} de cada lado e chegaram ${A.chegaram} e ${B.chegaram}.`);
  if (!A[metrica] && !B[metrica]) return nada(`Ninguém dos dois lados: sem ${nome} para comparar.`); const s = sorte(Math.min(A[metrica], A.chegaram), A.chegaram, Math.min(B[metrica], B.chegaram), B.chegaram);
  if (s > 0.1 || ta === tb) return { vencedor: null, sorte: s, porque: `Diferença pequena demais (${pc(ta)} e ${pc(tb)}): pode ser só sorte.` }; const v = ta > tb ? 'A' : 'B'; return { vencedor: v, sorte: s, porque: `${pc(Math.max(ta, tb))} contra ${pc(Math.min(ta, tb))} em ${nome}.` };
}
