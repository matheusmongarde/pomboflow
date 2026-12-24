// Disparo: um modelo para um grupo de contatos, com ritmo por hora. Quem pediu para sair nunca entra.
import { ajuste, um, todos, roda, novoId, agora, json, linha, Falha, naoAchei, tudoOuNada } from './db.mjs';
import { criaMensagem } from './mensagens.mjs';
import { pegaModelo, confereModelo } from './modelos.mjs';
import { pegaRemetente, remetentePadrao } from './conexoes.mjs';
import { regras } from './regras.mjs';
import { limpaFiltro, faltaFiltro, sqlDoFiltro } from './campos.mjs';
import { TESTA, METRICAS, EMPATE, placar, decide } from './teste-ab.mjs';
import { partes, noFuso } from './cerebro.mjs';
export { TESTA, METRICAS, EMPATE };

function filtro(p) {
  if (p?.tipo === 'tag') return ['EXISTS(SELECT 1 FROM etiquetas t WHERE t.contato_id=c.id AND t.nome=?)', [String(p.valor).toLowerCase()]];
  if (p?.tipo === 'etapa') return ['c.etapa_id=?', [String(p.valor)]];
  if (p?.tipo === 'contatos') { const l = (p.valor || []).slice(0, 20000); return ['c.id IN (SELECT value FROM json_each(?))', [JSON.stringify(l)]]; }
  if (p?.tipo === 'regra') { const f = limpaFiltro(p.filtro); if (!f.regras.length) throw new Falha('Monte pelo menos uma regra para o público.'); const x = faltaFiltro(f); if (x.length) throw new Falha(x[0]); return sqlDoFiltro(f); }
  if (p?.tipo === 'todos') return ['1=1', []];
  throw new Falha('Escolha para quem vai o disparo.');
}
// Por que cada pessoa fica de fora. A primeira razão que valer é a que aparece. `''` = pode receber.
export const FORA = { sem_email: 'Sem e-mail', saiu: 'Pediu para sair', invalido: 'Endereço não existe', recente: 'Recebeu disparo há pouco', etapa: 'Em negociação', conversando: 'Esperando sua resposta', outro_teste: 'Em outro teste agora' };
const limpaFora = (d) => { const f = d?.fora || {}; return { recentes: Math.min(365, Math.max(0, Math.round(Number(f.recentes)) || 0)), etapas: (Array.isArray(f.etapas) ? f.etapas : []).map(String).slice(0, 50), conversando: Boolean(f.conversando) }; };
function motivo(p, campanha = '') {
  const f = limpaFora(p); const a = []; let x = "CASE WHEN c.email IS NULL OR c.email='' THEN 'sem_email' WHEN c.situacao<>'ativo' THEN 'saiu' WHEN EXISTS(SELECT 1 FROM bloqueios b WHERE b.email=c.email) THEN 'invalido'";
  if (f.etapas.length) { x += " WHEN c.etapa_id IN (SELECT value FROM json_each(?)) THEN 'etapa'"; a.push(JSON.stringify(f.etapas)); }
  if (f.conversando) x += " WHEN EXISTS(SELECT 1 FROM conversas v WHERE v.contato_id=c.id AND v.pasta='entrada' AND v.estado='aberta' AND v.ultima_direcao='entrada') THEN 'conversando'";
  if (f.recentes) { x += " WHEN EXISTS(SELECT 1 FROM mensagens m JOIN entregas e ON e.mensagem_id=m.id WHERE m.contato_id=c.id AND m.campanha_id IS NOT NULL AND m.campanha_id<>? AND e.estado<>'cancelado' AND m.criada_em>?) THEN 'recente'"; a.push(campanha, new Date(Date.now() - f.recentes * 864e5).toISOString()); }
  x += " WHEN EXISTS(SELECT 1 FROM mensagens m JOIN campanhas k ON k.id=m.campanha_id WHERE m.contato_id=c.id AND k.estado IN ('testando','decidir') AND k.id<>?) THEN 'outro_teste' ELSE '' END"; a.push(campanha); return [x, a];
}
export function contaPublico(p) {
  const [w, a] = filtro(p); const [x, b] = motivo(p); const l = todos(`SELECT ${x} m, count(*) n FROM contatos c WHERE ${w} GROUP BY m`, ...b, ...a); const n = (k) => l.find((y) => y.m === k)?.n || 0; const encontrados = l.reduce((s, y) => s + y.n, 0);
  return { encontrados, recebem: n(''), pulados: encontrados - n(''), motivos: Object.entries(FORA).map(([id, nome]) => ({ id, nome, n: n(id) })).filter((y) => y.n) };
}
/** As pessoas por trás de cada número, com a prova do motivo. */
export function quemNoPublico(p, qual = '', { limite = 100, pula = 0 } = {}) {
  if (qual && !Object.hasOwn(FORA, qual)) throw new Falha('Motivo desconhecido.'); const [w, a] = filtro(p); const [x, b] = motivo(p);
  return todos(`SELECT q.*, (SELECT motivo FROM bloqueios b WHERE b.email=q.email) bloqueio, (SELECT nome FROM etapas e WHERE e.id=q.etapa_id) etapa, (SELECT k.nome||'|'||max(m.criada_em) FROM mensagens m JOIN campanhas k ON k.id=m.campanha_id WHERE m.contato_id=q.id) ultimo FROM (SELECT c.id,c.nome,c.email,c.etapa_id,c.criado_em,${x} m FROM contatos c WHERE ${w}) q WHERE q.m=? ORDER BY q.nome COLLATE NOCASE LIMIT ? OFFSET ?`, ...b, ...a, qual, Math.min(500, Math.max(1, Number(limite) || 100)), Math.max(0, Number(pula) || 0)).map((c) => {
    const [kn, ke] = (c.ultimo || '').split(/\|(?=[^|]*$)/); return { id: c.id, nome: c.nome, email: c.email, etapa: c.etapa, porque: { sem_email: 'Não tem e-mail no cadastro', saiu: 'Clicou em sair da lista ou foi marcado como fora', invalido: c.bloqueio || 'O endereço voltou como inexistente', recente: `Recebeu "${kn}"`, etapa: `Está em ${c.etapa}`, conversando: 'Mandou mensagem e ainda não teve resposta', outro_teste: `Está no teste de "${kn}"` }[qual] || '', em: ['recente', 'outro_teste'].includes(qual) ? ke : undefined };
  });
}
const SEL = `SELECT k.*, m.nome modelo, m.assunto modelo_assunto, r.email remetente, (SELECT nome FROM modelos WHERE id=json_extract(nullif(k.teste,''),'$.modelo_b')) modelo_b, (SELECT email FROM remetentes WHERE id=json_extract(nullif(k.teste,''),'$.remetente_b')) remetente_b, (SELECT count(*) FROM entregas e JOIN mensagens x ON x.id=e.mensagem_id WHERE x.campanha_id=k.id AND e.estado IN ('entregue','enviado')) chegou,
  (SELECT count(*) FROM entregas e JOIN mensagens x ON x.id=e.mensagem_id WHERE x.campanha_id=k.id AND e.estado IN ('falhou','voltou','incerto')) falhou, (SELECT count(*) FROM entregas e JOIN mensagens x ON x.id=e.mensagem_id WHERE x.campanha_id=k.id AND e.estado IN ('fila','programado','pausado','enviando')) faltam,
  (SELECT count(DISTINCT x.conversa_id) FROM mensagens x WHERE x.campanha_id=k.id AND x.conversa_id IS NOT NULL) respostas FROM campanhas k LEFT JOIN modelos m ON m.id=k.modelo_id LEFT JOIN remetentes r ON r.id=k.remetente_id`;
const vivo = (k) => k && { ...k, publico: json(k.publico, {}), teste: json(k.teste, null), variantes: k.teste ? placar(k.id) : null };
export const listaCampanhas = () => todos(`${SEL} ORDER BY k.criada_em DESC LIMIT 200`).map(vivo);
export function pegaCampanha(id) { const k = vivo(um(`${SEL} WHERE k.id=?`, id)); if (!k) throw naoAchei('Disparo'); return k; }
/** O que muda entre A e B. Uma coisa só por teste: mudando duas, ninguém sabe qual fez diferença. */
function leTeste(d, mod, rem, recebem, t) {
  const testa = d.testa || (linha(d.assunto_b, 600) ? 'assunto' : ''); if (!testa) return null; if (!Object.hasOwn(TESTA, testa)) throw new Falha('Escolha o que testar: assunto, conteúdo, remetente ou horário.'); const x = { testa };
  if (testa === 'assunto') { x.assunto_b = linha(d.assunto_b, 600); if (!x.assunto_b) throw new Falha('Escreva o assunto B.'); if (x.assunto_b === mod.assunto) throw new Falha('Os dois assuntos do teste estão iguais.'); }
  if (testa === 'conteudo') { x.modelo_b = pegaModelo(d.modelo_b).id; if (x.modelo_b === mod.id) throw new Falha('Escolha dois modelos diferentes para o teste.'); }
  if (testa === 'remetente') { x.remetente_b = pegaRemetente(d.remetente_b).id; if (x.remetente_b === rem.id) throw new Falha('Escolha dois remetentes diferentes para o teste.'); }
  if (testa === 'horario') { x.hora_b = /^([01]\d|2[0-3]):[0-5]\d$/.test(d.hora_b || '') ? d.hora_b : ''; if (!x.hora_b) throw new Falha('Diga o horário B.'); const p = partes(t, fuso()); x.hora_a = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`; if (x.hora_a === x.hora_b) throw new Falha('Os dois horários do teste estão iguais.'); }
  x.parte = Math.min(100, Math.max(10, Math.round(Number(d.teste_parte)) || 20)); x.horas = Math.min(168, Math.max(1, Math.round(Number(d.teste_horas)) || 4)); x.metrica = Object.hasOwn(METRICAS, d.metrica || '') ? d.metrica : 'responderam'; x.empate = Object.hasOwn(EMPATE, d.empate || '') ? d.empate : 'A'; x.minimo = Math.min(100000, Math.max(2, Math.round(Number(d.minimo)) || 30));
  if (['abriram', 'clicaram'].includes(x.metrica) && (regras().rastreio === 'nada' || !ajuste('url_publica', ''))) throw new Falha('Para decidir por abertura ou clique, ligue a medição em Ajustes, Envio, e preencha o endereço público.'); if (recebem < 4) throw new Falha('Para testar, o grupo precisa de pelo menos 4 pessoas.'); return x;
}
const fuso = () => ajuste('fuso', 'America/Sao_Paulo');
/** A próxima vez que der aquela hora no relógio da empresa. */
function naHora(hora, de = Date.now()) { const [h, m] = hora.split(':').map(Number); const p = partes(de, fuso()); const t = noFuso(p.year, p.month, p.day, fuso(), h, m); if (t >= de - 60e3) return Math.max(t, de); const d = new Date(Date.UTC(p.year, p.month - 1, p.day + 1)); return noFuso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), fuso(), h, m); }
/** A pessoa escolhe na mão quando o teste não decidiu (ou quando não quer esperar). */
export function escolheVersao(id, v) {
  const k = pegaCampanha(id); if (!['testando', 'decidir'].includes(k.estado)) throw new Falha('Este disparo não está esperando escolha.', 409); if (!['A', 'B', 'metade'].includes(v)) throw new Falha('Escolha A, B ou meio a meio.');
  const n = um('SELECT count(*) n FROM mensagens WHERE campanha_id=?', id).n; roda("UPDATE campanhas SET estado='saindo', teste=? WHERE id=?", JSON.stringify({ ...k.teste, vencedor: v, por: 'você', porque: k.teste.porque || '', de: agora(), n }), id); return pegaCampanha(id);
}
export function criaCampanha(d) {
  const nome = linha(d.nome, 120); if (!nome) throw new Falha('Dê um nome para o disparo.'); const mod = pegaModelo(d.modelo_id); if (!mod.assunto) throw new Falha('O modelo escolhido está sem assunto.'); for (const m of [mod, ...(d.teste?.modelo_b ? [pegaModelo(d.teste.modelo_b)] : [])]) { const ruim = confereModelo(m).filter((x) => x.nivel === 'erro'); if (ruim.length) throw new Falha(`Corrija o modelo "${m.nome}" antes de mandar. ${ruim[0].texto}`); } const rem = pegaRemetente(d.remetente_id || remetentePadrao()?.id);
  const { recebem, pulados } = contaPublico(d.publico); if (!recebem) throw new Falha('Ninguém desse grupo pode receber agora.');
  const t = d.agendada_para ? Date.parse(d.agendada_para) : Date.now(); if (!Number.isFinite(t)) throw new Falha('Data inválida.'); const porHora = Number(d.por_hora) > 0 ? Math.min(100000, Math.floor(Number(d.por_hora))) : null; const id = novoId('dsp');
  const teste = leTeste(d, mod, rem, recebem, t); const publico = { ...d.publico, fora: limpaFora(d.publico) };
  roda("INSERT INTO campanhas (id,nome,modelo_id,remetente_id,publico,agendada_para,por_hora,estado,total,pulados,criada_em,teste) VALUES (?,?,?,?,?,?,?,'agendada',?,?,?,?)", id, nome, mod.id, rem.id, JSON.stringify(publico), new Date(Math.max(t, Date.now())).toISOString(), porHora, recebem, pulados, agora(), teste ? JSON.stringify(teste) : ''); return pegaCampanha(id);
}
export function cancelaCampanha(id) {
  const k = pegaCampanha(id); if (!['agendada', 'saindo', 'testando', 'decidir'].includes(k.estado) && !k.faltam) throw new Falha('Este disparo já terminou.', 409);
  tudoOuNada(() => { roda("UPDATE campanhas SET estado='cancelada' WHERE id=?", id); roda("UPDATE entregas SET estado='cancelado', detalhe='Disparo cancelado', concluida_em=? WHERE estado IN ('fila','programado','pausado') AND mensagem_id IN (SELECT id FROM mensagens WHERE campanha_id=?)", agora(), id); }); return pegaCampanha(id);
}
/** Cria os e-mails aos poucos (200 por passada) para não travar o painel com listas grandes. */
export function passadaCampanhas() {
  for (const k of todos("SELECT * FROM campanhas WHERE estado='testando'").map(vivo)) if (Date.parse(k.teste.decide_em) <= Date.now()) {
    const p = placar(k.id, k.teste.horas); const r = decide(p, k.teste); const n = um('SELECT count(*) n FROM mensagens WHERE campanha_id=?', k.id).n; const base = { ...k.teste, porque: r.porque, sorte: r.sorte, medido: p, inconclusivo: !r.vencedor };
    if (!r.vencedor && k.teste.empate === 'perguntar') roda("UPDATE campanhas SET estado='decidir', teste=? WHERE id=?", JSON.stringify(base), k.id); else roda("UPDATE campanhas SET estado='saindo', teste=? WHERE id=?", JSON.stringify({ ...base, vencedor: r.vencedor || k.teste.empate || 'A', de: agora(), n }), k.id);
  }
  for (const k of todos("SELECT * FROM campanhas WHERE estado IN ('agendada','saindo') AND agendada_para<=? ORDER BY agendada_para LIMIT 5", agora()).map(vivo)) {
    const [w, a] = filtro(k.publico); const [mo, b] = motivo(k.publico, k.id); let feitos = um('SELECT count(*) n FROM mensagens WHERE campanha_id=?', k.id).n; let ruins = 0; const tt = k.teste; const meta = tt && !tt.vencedor && tt.parte < 100 ? Math.max(2, Math.ceil((k.total * tt.parte) / 100)) : Infinity; const cabe = Math.min(200, Math.max(0, meta - feitos)); const inicio = tt?.de ? Date.parse(tt.de) : Date.parse(k.agendada_para); const antes = tt?.n || 0;
    const l = todos(`SELECT c.id,c.nome,c.email FROM contatos c WHERE ${w} AND (${mo})='' AND c.criado_em<=? AND NOT EXISTS(SELECT 1 FROM mensagens x WHERE x.campanha_id=? AND x.contato_id=c.id) ORDER BY ${k.teste ? 'sorte(c.id||?)' : 'c.criado_em'} LIMIT ?`, ...a, ...b, k.agendada_para, k.id, ...(k.teste ? [k.id] : []), cabe);
    try {
      tudoOuNada(() => {
        const folga = regras().folga_disparo * 36e5; for (const c of l) { let t = k.por_hora ? Math.max(Date.now(), inicio + ((feitos - antes) * 36e5) / k.por_hora) : 0;
          // Dois disparos para a mesma pessoa: o segundo espera a folga.
          const ult = folga && um("SELECT max(coalesce(e.saiu_em, e.proxima_em)) t FROM entregas e JOIN mensagens m ON m.id=e.mensagem_id WHERE m.contato_id=? AND m.campanha_id IS NOT NULL AND e.estado NOT IN ('cancelado','falhou')", c.id)?.t; if (ult) t = Math.max(t, Date.parse(ult) + folga);
          const variante = !tt ? '' : ['A', 'B'].includes(tt.vencedor) && tt.parte < 100 ? tt.vencedor : feitos % 2 ? 'B' : 'A'; const B = variante === 'B'; if (tt?.testa === 'horario' && (B || tt.vencedor)) t = Math.max(t, naHora(B ? tt.hora_b : tt.hora_a, Math.max(t, Date.now()))); const quando = t > Date.now() ? new Date(t).toISOString() : null; criaMensagem({ para: [{ nome: c.nome, email: c.email }], contato_id: c.id, modelo_id: (B && tt.modelo_b) || k.modelo_id, remetente_id: (B && tt.remetente_b) || k.remetente_id, em_massa: true, origem: 'disparo', campanha_id: k.id, agendada_para: quando, variante, assunto: B ? tt.assunto_b : undefined }); feitos++; }
        if (feitos >= meta) { const ultimo = um('SELECT max(e.proxima_em) t FROM entregas e JOIN mensagens m ON m.id=e.mensagem_id WHERE m.campanha_id=?', k.id).t; roda("UPDATE campanhas SET estado='testando', teste=? WHERE id=?", JSON.stringify({ ...tt, decide_em: new Date(Math.max(Date.now(), Date.parse(ultimo)) + tt.horas * 36e5).toISOString() }), k.id); return; }
        roda('UPDATE campanhas SET estado=?, total=? WHERE id=?', l.length < cabe ? 'pronta' : 'saindo', feitos, k.id);
      });
    } catch (e) { ruins++; roda("UPDATE campanhas SET estado='erro', nome=nome WHERE id=?", k.id); console.error(`[disparo ${k.nome}]`, e.message); }
  }
}

/** Quem deve receber um disparo que ainda não começou. */
export function idsDoPublico(k, limite = 20000) { const p = typeof k.publico === 'string' ? JSON.parse(k.publico) : k.publico; const [w, a] = filtro(p); const [mo, b] = motivo(p, k.id); return todos(`SELECT c.id FROM contatos c WHERE ${w} AND (${mo})='' LIMIT ?`, ...a, ...b, limite).map((x) => x.id); }
