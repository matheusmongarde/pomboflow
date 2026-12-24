// Reuniões no Google Agenda: a pessoa abre o link, escolhe um horário livre e o convite sai com o Meet.
// Cada instalação usa o próprio acesso do Google Cloud. Sem conseguir olhar a agenda, não marca: melhor avisar que marcar em cima.
import { localPublico } from './idioma.mjs'; import crypto from 'node:crypto';
import { um, todos, roda, novoId, agora, ajuste, guardaAjuste, linha, Falha, naoAchei } from './db.mjs';
import { fecha, abre, assina, confere } from './cofre.mjs';
import { noFuso, partes } from './cerebro.mjs';
import { feriado } from './feriados.mjs';
import { emite } from './eventos.mjs';
import { anota, pegaContato } from './contatos.mjs';

const ESCOPOS = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.freebusy', 'https://www.googleapis.com/auth/calendar.calendarlist.readonly'];
const PADRAO = { dias: [1, 2, 3, 4, 5], de: 9, ate: 18, minutos: 30, folga: 0, antes: 4, janela: 14, titulo: 'Conversa com {{nome}}', meet: true, por_dia: {}, almoco: null, excecoes: [], bloqueios: [], max_dia: 0, feriados: true };
const RESERVA = 5 * 60e3; const HORA = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/; const DIA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/; const min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3)); const p2 = (n) => String(n).padStart(2, '0');
function faixa(x, nome) { const de = String(x?.de || ''); const ate = String(x?.ate || ''); if (!HORA.test(de) || !HORA.test(ate) || min(ate) <= min(de)) throw new Falha(`${nome}: o fim precisa ser depois do começo.`); return { de, ate }; }
const dataBoa = (v, nome) => { const d = String(v || ''); if (!DIA.test(d) || new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) !== d) throw new Falha(`${nome}: data inválida.`); return d; };
const cfg = () => ({ ...PADRAO, ...ajuste('agenda', {}) }); const fuso = () => ajuste('fuso', 'America/Sao_Paulo');
/** Todo pedido ao Google passa por aqui. */
export const google = { pede: async (url, op = {}) => { const r = await fetch(url, { ...op, redirect: 'error', signal: AbortSignal.timeout(15000) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { status: r.status, ok: r.ok, json: j }; } };
export const agenda = () => { const { segredo, volta, acesso, ...c } = cfg(); return { ...c, tem_segredo: Boolean(segredo), conectada: Boolean(volta) }; };
export function salvaAgenda(d) {
  const c = cfg(); const n = (k, min, max, nome) => { if (d[k] === undefined) return; const x = Number(d[k]); if (!Number.isInteger(x) || x < min || x > max) throw new Falha(`${nome}: use um número de ${min} a ${max}.`); c[k] = x; };
  if (d.cliente !== undefined) { const v = linha(d.cliente, 300); if (v && !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(v)) throw new Falha('O ID do cliente termina com .apps.googleusercontent.com.'); if (v !== c.cliente) { delete c.volta; delete c.acesso; } c.cliente = v; } if (d.segredo) c.segredo = fecha(linha(d.segredo, 300));
  if (d.dias !== undefined) { c.dias = [...new Set((Array.isArray(d.dias) ? d.dias : []).map(Number))].filter((x) => x >= 0 && x <= 6).sort(); if (!c.dias.length) throw new Falha('Escolha pelo menos um dia da semana.'); }
  n('de', 0, 23, 'Começo'); n('ate', 1, 24, 'Fim'); n('minutos', 10, 480, 'Duração'); n('folga', 0, 240, 'Folga entre reuniões'); n('antes', 0, 720, 'Antecedência'); n('janela', 1, 90, 'Dias à frente'); if (c.ate <= c.de) throw new Falha('O fim precisa ser depois do começo.');
  n('max_dia', 0, 50, 'Reuniões por dia'); if (d.feriados !== undefined) c.feriados = Boolean(d.feriados); if (d.almoco !== undefined) c.almoco = d.almoco ? faixa(d.almoco, 'Almoço') : null;
  if (d.por_dia !== undefined) c.por_dia = Object.fromEntries(Object.entries(d.por_dia || {}).filter(([k, v]) => /^[0-6]$/.test(k) && v).map(([k, v]) => [k, faixa(v, 'Horário do dia')]));
  if (d.excecoes !== undefined) c.excecoes = (Array.isArray(d.excecoes) ? d.excecoes : []).slice(0, 200).map((x) => ({ data: dataBoa(x?.data, 'Data especial'), ...(x.fechado ? { fechado: true } : faixa(x, 'Data especial')) })).sort((a, b) => a.data.localeCompare(b.data));
  if (d.bloqueios !== undefined) c.bloqueios = (Array.isArray(d.bloqueios) ? d.bloqueios : []).slice(0, 200).map((x) => { const de = dataBoa(x?.de, 'Bloqueio'); const ate = dataBoa(x.ate || de, 'Bloqueio'); if (ate < de) throw new Falha('Bloqueio: o último dia precisa ser depois do primeiro.'); return { de, ate, nome: linha(x.nome, 80) || 'Bloqueado', ...(x.das ? { das: faixa({ de: x.das, ate: x.as }, 'Bloqueio').de, as: x.as } : {}) }; }).sort((a, b) => a.de.localeCompare(b.de));
  if (d.titulo !== undefined) c.titulo = linha(d.titulo, 120) || PADRAO.titulo; if (d.meet !== undefined) c.meet = Boolean(d.meet); if (d.agenda_id !== undefined) c.agenda_id = linha(d.agenda_id, 300);
  guardaAjuste('agenda', c); return agenda();
}
const pedidos = new Map();
export function comecaGoogle(usuario, base) {
  const c = cfg(); if (!c.cliente || !c.segredo) throw new Falha('Salve primeiro o ID do cliente e a chave secreta do Google Cloud.'); for (const [k, v] of pedidos) if (v.ate < Date.now()) pedidos.delete(k);
  const estado = crypto.randomBytes(24).toString('base64url'); const prova = crypto.randomBytes(48).toString('base64url'); const volta = `${base}/api/agenda/volta`; pedidos.set(estado, { usuario, prova, volta, ate: Date.now() + 15 * 60e3 });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: c.cliente, redirect_uri: volta, response_type: 'code', scope: ESCOPOS.join(' '), access_type: 'offline', prompt: 'consent', state: estado, code_challenge: crypto.createHash('sha256').update(prova).digest('base64url'), code_challenge_method: 'S256' })}` };
}
const troca = (d) => google.pede('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(d).toString() });
export async function voltaGoogle(q, usuario) {
  const p = pedidos.get(String(q.state || '')); pedidos.delete(String(q.state || '')); if (!p || p.ate < Date.now() || p.usuario !== usuario) throw new Falha('Este pedido de conexão venceu. Volte em Ajustes e conecte de novo.'); if (q.error || !q.code) throw new Falha('O Google não liberou o acesso.');
  const c = cfg(); const r = await troca({ code: String(q.code), client_id: c.cliente, client_secret: abre(c.segredo), redirect_uri: p.volta, grant_type: 'authorization_code', code_verifier: p.prova }); if (!r.ok || !r.json?.refresh_token) throw new Falha('O Google não aceitou a conexão. Confira o ID do cliente e a chave secreta.');
  if (!String(r.json.scope || '').includes('calendar.events')) throw new Falha('Falta marcar a permissão da agenda na tela do Google. Conecte de novo.'); const n = cfg(); n.volta = fecha(r.json.refresh_token); n.acesso = { t: fecha(r.json.access_token), ate: Date.now() + (Number(r.json.expires_in) - 60) * 1000 }; n.agenda_id ||= 'primary'; delete n.erro; guardaAjuste('agenda', n);
}
export async function desligaGoogle() { const c = cfg(); const t = c.volta && abre(c.volta); delete c.volta; delete c.acesso; delete c.erro; guardaAjuste('agenda', c); if (t) await google.pede('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: t }).toString() }).catch(() => {}); return agenda(); }
async function acesso() {
  const c = cfg(); if (!c.volta) throw new Falha('Conecte o Google Agenda em Ajustes.', 409); if (c.acesso?.ate > Date.now()) return abre(c.acesso.t);
  const r = await troca({ client_id: c.cliente, client_secret: abre(c.segredo), refresh_token: abre(c.volta), grant_type: 'refresh_token' }); const n = cfg();
  if (!r.ok || !r.json?.access_token) { n.erro = 'O Google encerrou o acesso. Conecte de novo.'; guardaAjuste('agenda', n); throw new Falha(n.erro, 409); }
  n.acesso = { t: fecha(r.json.access_token), ate: Date.now() + (Number(r.json.expires_in) - 60) * 1000 }; if (r.json.refresh_token) n.volta = fecha(r.json.refresh_token); delete n.erro; guardaAjuste('agenda', n); return r.json.access_token;
}
const api = async (metodo, caminho, corpo) => google.pede(`https://www.googleapis.com/calendar/v3${caminho}`, { method: metodo, headers: { Authorization: `Bearer ${await acesso()}`, ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo && JSON.stringify(corpo) });
export async function agendasDoGoogle() { const r = await api('GET', '/users/me/calendarList?minAccessRole=writer'); if (!r.ok) throw new Falha('Não consegui ler suas agendas no Google.'); return (r.json.items || []).map((a) => ({ id: a.primary ? 'primary' : a.id, nome: a.summary, principal: Boolean(a.primary) })); }
async function ocupado(de, ate, menos, contato = '') {
  const id = cfg().agenda_id || 'primary'; const r = await api('POST', '/freeBusy', { timeMin: new Date(de).toISOString(), timeMax: new Date(ate).toISOString(), items: [{ id }] }); const a = r.json?.calendars?.[id] || Object.values(r.json?.calendars || {})[0];
  if (!r.ok || !a || a.errors?.length) throw new Falha('Não consegui conferir a agenda no Google agora. Tente de novo em instantes.', 503); const tirar = menos && um('SELECT inicio,fim FROM reunioes WHERE id=?', menos); const i = new Date(de).toISOString(); const f = new Date(ate).toISOString();
  return [...a.busy.map((b) => [Date.parse(b.start), Date.parse(b.end)]).filter((b) => !tirar || b[0] !== Date.parse(tirar.inicio) || b[1] !== Date.parse(tirar.fim)), ...todos("SELECT inicio,fim FROM reunioes WHERE estado='marcada' AND fim>? AND inicio<? AND id<>?", i, f, menos || '').map((x) => [Date.parse(x.inicio), Date.parse(x.fim)]),
    ...todos('SELECT inicio,fim FROM reservas WHERE expira_em>? AND fim>? AND inicio<? AND contato_id<>?', agora(), i, f, contato).map((x) => [Date.parse(x.inicio), Date.parse(x.fim)])]; // horário que outra pessoa está confirmando agora
}
const choca = (t, dur, folga, l) => l.some(([a, b]) => t < b + folga && t + dur > a - folga);
/** As horas de trabalho de um dia, em minutos. A ordem de quem manda: data especial, bloqueio, feriado, dia da semana. */
export function expediente(dia, c = cfg()) {
  const ex = c.excecoes.find((x) => x.data === dia); if (ex?.fechado) return { faixas: [], motivo: 'Fechado nesta data' }; const bl = c.bloqueios.filter((b) => b.de <= dia && b.ate >= dia); const inteiro = bl.find((b) => !b.das); if (inteiro) return { faixas: [], motivo: inteiro.nome };
  const s = new Date(`${dia}T00:00:00Z`).getUTCDay(); const f = !ex && c.feriados && feriado(dia); if (f) return { faixas: [], motivo: f }; if (!ex && !c.dias.includes(s)) return { faixas: [], motivo: 'Dia sem atendimento' };
  const d = ex || c.por_dia[s]; let l = [d ? [min(d.de), min(d.ate)] : [c.de * 60, c.ate * 60]]; const corta = (a, b) => { l = l.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]].filter(([p, q]) => q > p))); };
  if (c.almoco) corta(min(c.almoco.de), min(c.almoco.ate)); for (const b of bl) corta(min(b.das), min(b.as)); return { faixas: l, motivo: '' };
}
export async function livres({ menos, contato = '' } = {}) {
  const c = cfg(); const f = fuso(); const dur = c.minutos * 60e3; const cedo = Date.now() + c.antes * 36e5; const h = partes(Date.now(), f); const zero = Date.UTC(h.year, h.month - 1, h.day); const todosT = [];
  for (let d = 0; d <= c.janela; d++) { const x = new Date(zero + d * 864e5); const dia = x.toISOString().slice(0, 10); for (const [a, b] of expediente(dia, c).faixas) for (let m = a; m + c.minutos <= b; m += c.minutos) { const t = noFuso(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), f, Math.floor(m / 60), m % 60); if (t >= cedo) todosT.push([t, dia]); } }
  if (!todosT.length) return []; const ini = todosT[0][0]; const fim = todosT.at(-1)[0]; const l = await ocupado(ini - 864e5, fim + dur + 864e5, menos, contato); const cheio = new Set();
  if (c.max_dia) { const n = new Map(); const conta = (q) => { const p = partes(Date.parse(q), f); const k = `${p.year}-${p2(p.month)}-${p2(p.day)}`; n.set(k, (n.get(k) || 0) + 1); if (n.get(k) >= c.max_dia) cheio.add(k); }; for (const x of todos("SELECT inicio FROM reunioes WHERE estado='marcada' AND inicio>? AND inicio<? AND id<>? UNION ALL SELECT inicio FROM reservas WHERE expira_em>? AND contato_id<>?", new Date(ini - 864e5).toISOString(), new Date(fim + 864e5).toISOString(), menos || '', agora(), contato)) conta(x.inicio); }
  return todosT.filter(([t, dia]) => !cheio.has(dia) && !choca(t, dur, c.folga * 60e3, l)).map(([t]) => new Date(t).toISOString());
}
/** Segura o horário por 5 minutos enquanto a pessoa confirma. Uma reserva por pessoa. */
export const reserva = (contato_id, inicio) => umPorVez(async () => {
  const t = Date.parse(inicio); roda('DELETE FROM reservas WHERE expira_em<=? OR contato_id=?', agora(), contato_id); if (!Number.isFinite(t) || !(await livres({ contato: contato_id })).includes(new Date(t).toISOString())) throw new Falha('Esse horário acabou de ser ocupado. Escolha outro.', 409);
  const x = { inicio: new Date(t).toISOString(), expira_em: new Date(Date.now() + RESERVA).toISOString() }; roda('INSERT INTO reservas VALUES (?,?,?,?,?)', novoId('rsv'), contato_id, x.inicio, new Date(t + cfg().minutos * 60e3).toISOString(), x.expira_em); return x;
});
export const listaReunioes = ({ contato_id = '', antigas = false } = {}) => todos("SELECT r.*, c.nome contato, c.email FROM reunioes r LEFT JOIN contatos c ON c.id=r.contato_id WHERE (?1='' OR r.contato_id=?1) AND (?2=1 OR (r.estado='marcada' AND r.fim>?3)) ORDER BY r.inicio LIMIT 300", String(contato_id), antigas ? 1 : 0, agora());
let vez = Promise.resolve(); const umPorVez = (fn) => { const p = vez.then(fn, fn); vez = p.catch(() => {}); return p; }; // duas pessoas no mesmo horário: a segunda espera e vê ocupado
export const marca = (d) => umPorVez(async () => {
  const c = cfg(); const k = pegaContato(d.contato_id); if (!k.email) throw new Falha('Este contato está sem e-mail.'); const t = Date.parse(d.inicio); const min = d.minutos === undefined ? c.minutos : Number(d.minutos); if (!Number.isFinite(t) || t < Date.now()) throw new Falha('Escolha um horário no futuro.'); if (!(min >= 10 && min <= 480)) throw new Falha('A reunião vai de 10 minutos a 8 horas.'); const fim = t + min * 60e3;
  if (d.so_livres && !(await livres({ contato: k.id })).includes(new Date(t).toISOString())) throw new Falha('Esse horário acabou de ser ocupado. Escolha outro.', 409); if (!d.so_livres && choca(t, min * 60e3, 0, await ocupado(t - 864e5, fim + 864e5, '', k.id))) throw new Falha('Você já tem compromisso nesse horário.', 409);
  const id = novoId('reu'); const gid = `pf${crypto.randomBytes(12).toString('hex')}`.replace(/[^a-v0-9]/g, 'a'); const titulo = linha(d.titulo, 200) || c.titulo.replace(/\{\{\s*nome\s*\}\}/g, k.nome); const ag = c.agenda_id || 'primary'; const alvo = `/calendars/${encodeURIComponent(ag)}/events`;
  const ev = { id: gid, summary: titulo, description: linha(d.notas, 2000), start: { dateTime: new Date(t).toISOString(), timeZone: fuso() }, end: { dateTime: new Date(fim).toISOString(), timeZone: fuso() }, attendees: [{ email: k.email, displayName: k.nome }], ...(c.meet ? { conferenceData: { createRequest: { requestId: gid, conferenceSolutionKey: { type: 'hangoutsMeet' } } } } : {}) };
  const cria = () => api('POST', `${alvo}?conferenceDataVersion=1&sendUpdates=all`, ev); let r; try { r = await cria(); } catch (e) { if (e instanceof Falha) throw e; r = await cria(); } // a rede caiu no meio: o mesmo id impede criar duas vezes
  if (r.status === 409) r = await api('GET', `${alvo}/${gid}`); if (!r.ok) throw new Falha(`O Google não criou a reunião: ${linha(r.json?.error?.message, 200) || r.status}.`, 502);
  roda('INSERT INTO reunioes (id,contato_id,titulo,inicio,fim,google_id,agenda_id,meet,link,origem,criada_em) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, k.id, titulo, new Date(t).toISOString(), new Date(fim).toISOString(), gid, ag, linha(r.json.hangoutLink, 500), linha(r.json.htmlLink, 1000), linha(d.origem, 20) || 'painel', agora()); roda('DELETE FROM reservas WHERE contato_id=?', k.id);
  anota(k.id, 'reuniao', `Reunião marcada: ${quandoBr(t)}`); const reuniao = um('SELECT * FROM reunioes WHERE id=?', id); emite('reuniao_marcada', { contato: pegaContato(k.id), reuniao }); return reuniao;
});
export const quandoBr = (t, local = 'pt-BR') => new Intl.DateTimeFormat(local, { timeZone: fuso(), weekday: 'long', day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(t));
export async function cancela(id) {
  const x = um('SELECT * FROM reunioes WHERE id=?', id); if (!x) throw naoAchei('Reunião'); if (x.estado !== 'marcada') throw new Falha('Essa reunião já foi cancelada.', 409);
  const r = await api('DELETE', `/calendars/${encodeURIComponent(x.agenda_id)}/events/${x.google_id}?sendUpdates=all`); if (!r.ok && ![404, 410].includes(r.status)) throw new Falha('O Google não cancelou a reunião. Tente de novo.', 502);
  roda("UPDATE reunioes SET estado='cancelada' WHERE id=?", id); if (x.contato_id) { anota(x.contato_id, 'reuniao', `Reunião cancelada: ${quandoBr(x.inicio)}`); emite('reuniao_cancelada', { contato: pegaContato(x.contato_id), reuniao: x }); } return { id, estado: 'cancelada' };
}
/** Se a reunião foi mudada ou apagada lá no Google, acerta aqui. */
let olhou = 0;
export async function confereReunioes(forca) {
  if (!cfg().volta || (!forca && Date.now() - olhou < 5 * 60e3)) return; olhou = Date.now();
  for (const x of todos("SELECT * FROM reunioes WHERE estado='marcada' AND fim>? ORDER BY inicio LIMIT 50", agora())) { const r = await api('GET', `/calendars/${encodeURIComponent(x.agenda_id)}/events/${x.google_id}`); if ([404, 410].includes(r.status) || r.json?.status === 'cancelled') roda("UPDATE reunioes SET estado='cancelada' WHERE id=?", x.id); else if (r.ok && r.json.start?.dateTime) roda('UPDATE reunioes SET inicio=?,fim=?,meet=? WHERE id=?', new Date(r.json.start.dateTime).toISOString(), new Date(r.json.end.dateTime).toISOString(), linha(r.json.hangoutLink, 500), x.id); }
}
// ── Página pública onde o cliente escolhe o horário ──
const contatoDe = (t) => { const [id, s] = String(t || '').split('.'); return id && s && confere(`marcar:${id}`, s) ? um('SELECT id,nome FROM contatos WHERE id=?', id) : null; };
export function rotasMarcar(app, ritmo, pagina, esc, corpo) {
  const dele = (id) => um("SELECT * FROM reunioes WHERE contato_id=? AND estado='marcada' AND fim>? ORDER BY inicio LIMIT 1", id, agora()); const B = 'min-height:48px;padding:0 22px;border:0;border-radius:14px;background:#111318;color:#fff;font:600 16px system-ui;cursor:pointer';
  const pronta = (x) => pagina('Reunião marcada', `<p style="line-height:1.5"><b>${esc(quandoBr(x.inicio, localPublico()))}</b></p><p style="line-height:1.5">O convite chega no seu e-mail.</p>${x.meet ? `<p><a href="${esc(x.meet)}">Abrir o Google Meet</a></p>` : ''}<form method="post"><input type="hidden" name="cancelar" value="${esc(x.id)}"><button style="${B};background:#eef0f3;color:#111318">Cancelar e escolher outro</button></form>`);
  const falhou = (res, e) => res.status(e instanceof Falha ? e.status : 502).send(pagina('Não deu para marcar', `<p style="line-height:1.5">${esc(e instanceof Falha && [409, 400].includes(e.status) && !/Ajustes|Google/.test(e.message) ? e.message : 'A agenda não respondeu agora. Tente de novo em alguns minutos.')}</p><p><a href="">Ver horários</a></p>`));
  app.get('/marcar/:t', ritmo('marcar', 30, 60e3), async (req, res) => {
    const c = contatoDe(req.params.t); if (!c) return res.status(404).send(pagina('Link inválido', '<p>Este link não vale mais.</p>')); const ja = dele(c.id); if (ja) return res.send(pronta(ja));
    try { const l = await livres({ contato: c.id }); if (!l.length) return res.send(pagina('Sem horários agora', '<p>Responda o e-mail e a gente combina.</p>')); const dias = new Map(); const fd = new Intl.DateTimeFormat(localPublico(), { timeZone: fuso(), weekday: 'long', day: '2-digit', month: 'long' }); const fh = new Intl.DateTimeFormat(localPublico(), { timeZone: fuso(), hour: '2-digit', minute: '2-digit' }); for (const t of l) { const d = fd.format(new Date(t)); dias.set(d, [...(dias.get(d) || []), t]); }
      res.send(pagina('Escolha um horário', `<p style="color:#5b616d">Duração de ${cfg().minutos} minutos, horário de ${esc(fuso().split('/').pop().replace(/_/g, ' '))}.</p><form method="post">${[...dias].map(([d, h], i) => `<details${i ? '' : ' open'} style="border-top:1px solid #e3e6eb;padding:12px 0"><summary style="cursor:pointer;font-weight:600;min-height:32px">${esc(d)}</summary><div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;padding-top:8px">${h.map((t) => `<button name="inicio" value="${t}" style="min-height:44px;min-width:76px;border:1px solid #c4c8d0;border-radius:12px;background:#fff;color:#111318;font:600 15px system-ui;cursor:pointer">${esc(fh.format(new Date(t)))}</button>`).join('')}</div></details>`).join('')}</form>`)); } catch (e) { falhou(res, e); }
  });
  app.post('/marcar/:t', ritmo('marcar', 30, 60e3), corpo, async (req, res) => {
    const c = contatoDe(req.params.t); if (!c) return res.status(404).send(pagina('Link inválido', '<p>Este link não vale mais.</p>')); const ja = dele(c.id);
    try { if (req.body?.cancelar) { if (ja && ja.id === req.body.cancelar) await cancela(ja.id); return res.redirect(303, req.originalUrl); } if (ja) return res.send(pronta(ja)); if (req.body?.confirmar) return res.send(pronta(await marca({ contato_id: c.id, inicio: String(req.body.confirmar), so_livres: true, origem: 'link' }))); const x = await reserva(c.id, String(req.body?.inicio || ''));
      res.send(pagina('Confirmar este horário?', `<p style="line-height:1.5"><b>${esc(quandoBr(x.inicio, localPublico()))}</b></p><p style="line-height:1.5">Ele fica guardado para você por 5 minutos.</p><form method="post"><button name="confirmar" value="${esc(x.inicio)}" style="${B}">Confirmar reunião</button></form><p><a href="">Escolher outro</a></p>`)); } catch (e) { falhou(res, e); }
  });
}
