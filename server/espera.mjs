// As esperas de um fluxo: por tempo, até uma data, até o próximo dia útil ou até algo acontecer (com prazo máximo e dois caminhos).
import { um, todos, roda, agora, daqui, ajuste, json, linha, Falha } from './db.mjs';
import { escuta } from './eventos.mjs';
import { partes, noFuso } from './cerebro.mjs';
import { diaUtil } from './feriados.mjs';
import { assina, confere } from './cofre.mjs';

export const ESPERAS = { tempo: 'Um tempo', data: 'Até uma data', util: 'Até o próximo dia útil', evento: 'Até algo acontecer' };
export const EVENTOS = { respondeu: 'A pessoa responder', abriu: 'Provavelmente abrir o e-mail', clicou: 'Clicar num link', etapa: 'Mudar de etapa no funil', tag: 'Receber uma etiqueta', marcou: 'Marcar uma reunião', reuniao: 'A reunião acontecer', retorno: 'Outro sistema chamar de volta' };
const FEITO = { respondeu: 'A pessoa respondeu', abriu: 'Provavelmente abriu o e-mail', clicou: 'Clicou num link', etapa: 'Mudou de etapa', tag: 'Recebeu a etiqueta', marcou: 'Marcou uma reunião', reuniao: 'A reunião aconteceu', retorno: 'O outro sistema chamou de volta' };
const MAX = 365 * 1440; const fuso = () => ajuste('fuso', 'America/Sao_Paulo');
export function limpaEspera(p) {
  const modo = ESPERAS[p.modo] ? p.modo : 'tempo'; const min = Math.min(MAX, Math.max(1, Math.round(Number(p.minutos) || 0)));
  if (modo === 'data') { const quando = linha(p.quando, 16); if (quando && !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(quando)) throw new Falha('A data da espera precisa ser como 2026-12-31T09:00.'); return { modo, quando, minutos: min }; }
  if (modo === 'util') return { modo, hora: Math.min(23, Math.max(0, Math.round(Number(p.hora ?? 9)) || 0)), minutos: min };
  if (modo === 'evento') return { modo, evento: EVENTOS[p.evento] ? p.evento : 'respondeu', valor: linha(p.valor, 200), minutos: min };
  return { ...(p.modo ? { modo } : {}), minutos: min };
}
export function faltaEspera(p, etapaExiste) { const f = []; if (p.modo === 'data' && !p.quando) f.push('Escolha até que data esperar.'); if (p.modo === 'evento' && p.evento === 'tag' && !p.valor) f.push('Diga qual etiqueta a espera aguarda.'); if (p.modo === 'evento' && p.evento === 'etapa' && p.valor && !etapaExiste(p.valor)) f.push('Escolha a etapa que a espera aguarda.'); return f; }
const dia = (t) => { const x = partes(t, fuso()); return new Date(Date.UTC(x.year, x.month - 1, x.day)); };
export function proximoUtil(hora = 9, de = Date.now()) { const d = dia(de); for (let i = 1; i < 40; i++) { const x = new Date(d.getTime() + i * 864e5); if (diaUtil(x.toISOString().slice(0, 10))) return noFuso(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), fuso(), hora); } return de + 864e5; }
export function localParaUtc(t) { const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(t || ''); return m ? noFuso(+m[1], +m[2], +m[3], fuso(), +m[4], +m[5]) : NaN; }
export const tempo = (m) => (m % 1440 === 0 ? `${m / 1440} ${m === 1440 ? 'dia' : 'dias'}` : m % 60 === 0 ? `${m / 60} h` : `${m} min`);
const em = (t) => new Intl.DateTimeFormat('pt-BR', { timeZone: fuso(), weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t));

/** Já aconteceu antes de a espera começar? Etiqueta e etapa valem se já estão lá; retorno vale se o outro sistema foi rápido. */
function ja(p, x) {
  if (p.evento === 'tag') return um('SELECT 1 x FROM etiquetas WHERE contato_id=? AND nome=?', x.contato_id, p.valor.toLowerCase()) && {};
  if (p.evento === 'etapa' && p.valor) return um('SELECT 1 x FROM contatos WHERE id=? AND etapa_id=?', x.contato_id, p.valor) && {};
  if (p.evento === 'retorno') return pegaRetorno(x.id);
  return null;
}
function pegaRetorno(id) { const r = um('SELECT corpo FROM retornos WHERE execucao_id=?', id); if (!r) return null; roda('DELETE FROM retornos WHERE execucao_id=?', id); return { retorno: json(r.corpo, null) }; }
/** Começa a esperar. Devolve até quando, o que guardar e o que escrever no registro. */
export function comecaEspera(p, x) {
  if (p.modo === 'data') { const t = localParaUtc(p.quando); return Number.isFinite(t) && t > Date.now() ? { ate: new Date(t).toISOString(), diz: `Esperando até ${em(t)}` } : { ate: null, diz: 'A data já passou: seguiu na hora' }; }
  if (p.modo === 'util') { const t = proximoUtil(p.hora); return { ate: new Date(t).toISOString(), diz: `Esperando o próximo dia útil: ${em(t)}` }; }
  if (p.modo !== 'evento') return { ate: daqui(p.minutos * 60e3), diz: `Esperando ${tempo(p.minutos)}` };
  const y = ja(p, x); const e = { p: p.id, evento: p.evento, valor: p.valor, desde: agora(), ate: daqui(p.minutos * 60e3), ...(y ? { feito: y } : {}) };
  return { ate: y ? agora() : e.ate, espera: e, diz: `${EVENTOS[p.evento]}: esperando até ${tempo(p.minutos)}` };
}
/** Acabou a espera? Diz por qual caminho seguir, ou nada se ainda não é hora. */
export function terminaEspera(e, contatoId) {
  if (!e.feito && e.evento === 'reuniao') { const r = aconteceu(e, contatoId); if (r) e.feito = r; }
  if (e.feito) return { sim: true, dados: e.feito, diz: FEITO[e.evento] }; if (Date.parse(e.ate) > Date.now()) return null; return { sim: false, dados: {}, diz: 'O prazo acabou e não aconteceu' };
}
const aconteceu = (e, contatoId) => { const r = um("SELECT titulo,inicio,fim FROM reunioes WHERE contato_id=? AND estado='marcada' AND fim<=? AND fim>=? ORDER BY fim DESC LIMIT 1", contatoId, agora(), e.desde); return r && { reuniao: { titulo: r.titulo, inicio: r.inicio } }; };
const acorda = (id, e, dados) => roda("UPDATE execucoes SET espera=?, proxima_em=? WHERE id=? AND estado='andando'", JSON.stringify({ ...e, feito: dados }), agora(), id);
const esperando = (contato, evento) => todos("SELECT id,espera FROM execucoes WHERE estado='andando' AND contato_id=? AND espera<>'' AND json_extract(espera,'$.evento')=?", contato, evento).map((x) => ({ id: x.id, e: json(x.espera, {}) })).filter((x) => !x.e.feito);
escuta((tipo, d) => {
  if (!d.contato) return; const c = d.contato.id;
  if (tipo === 'email_recebido' && !d.robo && !d.suspeita) for (const x of esperando(c, 'respondeu')) acorda(x.id, x.e, { conversa_id: d.conversa_id, email: { assunto: d.assunto, texto: String(d.corpo || '').slice(0, 20000), intencoes: d.intencoes || [] } });
  if (tipo === 'abriu') for (const x of esperando(c, 'abriu')) acorda(x.id, x.e, {});
  if (tipo === 'clicou') { for (const x of esperando(c, 'clicou')) if (!x.e.valor || String(d.url).toLowerCase().includes(x.e.valor.toLowerCase())) acorda(x.id, x.e, { clique: { url: d.url } }); for (const x of esperando(c, 'abriu')) acorda(x.id, x.e, {}); } // quem clicou, abriu
  if (tipo === 'etapa_mudou') for (const x of esperando(c, 'etapa')) if (!x.e.valor || x.e.valor === d.etapa_id) acorda(x.id, x.e, {});
  if (tipo === 'tag_adicionada') for (const x of esperando(c, 'tag')) if (x.e.valor.toLowerCase() === d.tag) acorda(x.id, x.e, {});
  if (tipo === 'reuniao_marcada') for (const x of esperando(c, 'marcou')) acorda(x.id, x.e, { reuniao: { inicio: d.reuniao.inicio, meet: d.reuniao.meet, titulo: d.reuniao.titulo } });
});
/** Reunião termina sem avisar: o relógio procura. */
export function olhaReunioes() { for (const x of todos("SELECT id,contato_id,espera FROM execucoes WHERE estado='andando' AND espera<>'' AND json_extract(espera,'$.evento')='reuniao'")) { const e = json(x.espera, {}); const r = !e.feito && aconteceu(e, x.contato_id); if (r) acorda(x.id, e, r); } }

// ── O outro sistema chama de volta ──
const base = () => String(ajuste('url_publica', '') || '').replace(/\/+$/, '') || `http://127.0.0.1:${process.env.PORT || 4280}`;
export const linkRetorno = (id) => `${base()}/retorno/${id}.${assina(`retorno:${id}`)}`;
export function recebeRetorno(token, corpo) {
  const [id, s] = String(token).split('.'); if (!id || !s || !confere(`retorno:${id}`, s)) throw new Falha('Este endereço de retorno não vale.', 404, 'not_found'); const x = um("SELECT id,espera FROM execucoes WHERE id=? AND estado='andando'", id); if (!x) throw new Falha('Essa passagem pelo fluxo já terminou.', 409);
  const t = JSON.stringify(corpo ?? null); if (t.length > 100000) throw new Falha('O retorno passa de 100 KB.', 413); const e = json(x.espera, {});
  if (e.evento === 'retorno' && !e.feito) acorda(id, e, { retorno: corpo ?? null }); else roda('INSERT INTO retornos VALUES (?,?,?) ON CONFLICT(execucao_id) DO UPDATE SET corpo=excluded.corpo, em=excluded.em', id, t, agora()); return { ok: true };
}
