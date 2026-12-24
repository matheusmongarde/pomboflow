// O carteiro de verdade: pega o que está na hora, entrega, tenta de novo no que é passageiro.
import net from 'node:net';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import DKIM from 'nodemailer/lib/dkim';
import { Readable } from 'node:stream';
import { um, todos, roda, agora, daqui, json, linha } from './db.mjs';
import { canoSmtp, pegaConexao, erroLegivel } from './conexoes.mjs';
import { dkimDe, servidor } from './dominios.mjs';
import { rede, ehPublico } from './rede.mjs';
import { pegaAnexo } from './mensagens.mjs';
import { htmlParaTexto } from './modelos.mjs';
import { processaEntrada, bloqueia } from './entrada.mjs';
import { emite } from './eventos.mjs';
import { anotaCopia } from './espelho.mjs';
import { segue, marcaHtml } from './rastro.mjs';

export const ESPERAS = [60e3, 5 * 60e3, 30 * 60e3, 2 * 36e5, 6 * 36e5];
const JUNTOS = 8; const POR_DESTINO = 3;

async function monta(m, con) { const b = await compoe(segue(m, con) ? { ...m, html: marcaHtml(m) } : m, con); roda('UPDATE mensagens SET bruta=? WHERE id=?', b, m.id); return b; }
async function compoe(m, con) {
  const imagens = [...new Set([...m.html.matchAll(/cid:(anx_[a-f0-9]{18})/g)].map((x) => x[1]))];
  const soltos = todos("SELECT id FROM anexos WHERE mensagem_id=? AND uso='anexo'", m.id).map((a) => pegaAnexo(a.id)); const dentro = imagens.map((id) => { try { return pegaAnexo(id); } catch { return null; } }).filter(Boolean);
  const correio = new MailComposer({
    from: { name: m.de_nome, address: m.de }, to: json(m.para, []).map((x) => ({ name: x.nome, address: x.email })), cc: json(m.cc, []).map((x) => ({ name: x.nome, address: x.email })), replyTo: m.responder_a || undefined,
    subject: m.assunto, text: m.texto || htmlParaTexto(m.html), html: m.html, messageId: m.message_id, inReplyTo: m.in_reply_to || undefined, references: m.refs || undefined, headers: json(m.cabecalhos, {}), date: new Date(), textEncoding: 'quoted-printable',
    attachments: [...soltos.map((a) => ({ filename: a.nome, contentType: a.tipo, path: a.caminho })), ...dentro.map((a) => ({ filename: a.nome, contentType: a.tipo, path: a.caminho, cid: a.id, contentDisposition: 'inline' }))], disableUrlAccess: true });
  let b = await correio.compile().build();
  if (con.tipo === 'proprio') { const k = dkimDe(m.de.split('@')[1]); if (!k) throw Object.assign(new Error('O domínio do remetente foi apagado.'), { definitivo: true }); const p = []; for await (const x of new DKIM(k).sign(b)) p.push(x); b = Buffer.concat(p); }
  return b;
}
const montando = new Map();
async function bruta(id, con) { // vários destinatários da mesma mensagem recebem exatamente os mesmos bytes
  const m = um('SELECT * FROM mensagens WHERE id=?', id); if (m.bruta) return { m, b: Buffer.from(m.bruta) };
  if (!montando.has(id)) montando.set(id, monta(m, con).finally(() => montando.delete(id))); return { m, b: await montando.get(id) };
}
/** Avisa quando o último byte saiu: erro depois disso não dá para saber se chegou. */
function fluxo(b) { const r = Readable.from([b]); r.tudo = false; r.once('end', () => { r.tudo = true; }); return r; }
async function manda(cano, m, destino, b) {
  const raw = fluxo(b);
  try { return await cano.sendMail({ envelope: { from: m.de, to: [destino] }, raw }); }
  catch (e) { if (raw.tudo && !e.responseCode && !['EAUTH', 'EENVELOPE', 'ETLS'].includes(e.code)) e.incerto = true; throw e; }
}
/** De um endereço meu para outro meu, no mesmo servidor: entrega aqui, sem sair para a internet. */
async function aquiMesmo(destino, b) {
  if (!servidor()?.receber || !um('SELECT 1 x FROM dominios WHERE dominio=? AND pronto=1 AND json_extract(dns,\'$.mx.ok\')=1', destino.split('@')[1])) return null;
  const r = um("SELECT r.id,r.conexao_id FROM remetentes r JOIN conexoes c ON c.id=r.conexao_id WHERE r.email=? AND c.tipo='proprio'", destino); if (!r) throw Object.assign(new Error('Este endereço não existe no seu servidor. Crie em Conexões, Endereços.'), { definitivo: true });
  await processaEntrada(b, { conexao_id: r.conexao_id, remetente_id: r.id, autenticacao: { interno: true }, interna: true }); return { response: '250 Entregue neste servidor' };
}
async function direto(m, destino, b) {
  const dom = destino.split('@')[1]; const s = servidor(); let mx = (await rede.mx(dom)).sort((a, c) => a.priority - c.priority);
  if (mx.length === 1 && ['', '.'].includes(mx[0].exchange)) throw Object.assign(new Error('Este domínio avisa que não recebe e-mail.'), { definitivo: true });
  if (!mx.length) mx = [{ exchange: dom }]; let ultimo; let achouIp = false;
  for (const { exchange } of mx.slice(0, 5)) {
    const ips = (await rede.a(exchange)).filter((ip) => rede.aceitaInterno || ehPublico(ip)); if (ips.length) achouIp = true;
    for (const ip of ips.slice(0, 2)) {
      const cano = nodemailer.createTransport({ host: ip, port: rede.portaSaida, secure: false, name: s.host, connectionTimeout: 15000, greetingTimeout: 30000, socketTimeout: 120000, tls: { ...(net.isIP(exchange) ? {} : { servername: exchange }), rejectUnauthorized: false }, disableFileAccess: true, disableUrlAccess: true });
      try { return await manda(cano, m, destino, b); } catch (e) { ultimo = e; if (e.responseCode || e.incerto) throw e; } finally { cano.close(); }
    }
  }
  throw ultimo || Object.assign(new Error(achouIp ? 'O destino não respondeu.' : `O domínio ${dom} não existe ou não recebe e-mail.`), { definitivo: !achouIp });
}

const anotaTentativa = (e, estado, detalhe, codigo) => roda('INSERT INTO tentativas (entrega_id,em,conexao_id,estado,codigo,detalhe) SELECT id,?,conexao_id,?,?,? FROM entregas WHERE id=?', agora(), estado, codigo || null, linha(detalhe, 500), e.id);
function termina(e, estado, detalhe, codigo) {
  anotaTentativa(e, estado, detalhe, codigo);
  roda('UPDATE entregas SET estado=?, detalhe=?, concluida_em=? WHERE id=?', estado, linha(detalhe, 500), agora(), e.id);
  if (!um("SELECT 1 x FROM entregas WHERE mensagem_id=? AND estado IN ('programado','pausado','fila','enviando')", e.mensagem_id)) roda('UPDATE mensagens SET bruta=NULL WHERE id=?', e.mensagem_id);
  emite('entrega_mudou', { entrega_id: e.id, estado });
}
async function entrega(e) {
  try {
    const con = pegaConexao(e.conexao_id); const { m, b } = await bruta(e.mensagem_id, con);
    if (con.tipo === 'teste') {
      const r = um("SELECT r.id,r.conexao_id FROM remetentes r JOIN conexoes c ON c.id=r.conexao_id WHERE r.email=? AND c.tipo='teste'", e.destinatario); if (r) await processaEntrada(b, { conexao_id: r.conexao_id, remetente_id: r.id, simulada: true });
      return termina(e, 'entregue', 'Treino: nada saiu desta máquina');
    }
    const r = con.tipo === 'proprio' ? (await aquiMesmo(e.destinatario, b)) || await direto(m, e.destinatario, b) : await manda(canoSmtp(con), m, e.destinatario, b);
    termina(e, con.tipo === 'proprio' ? 'entregue' : 'enviado', r.response || 'Aceito', Number(/^\d{3}/.exec(r.response || '')?.[0]) || 250); try { anotaCopia(con, m, segue(m, con) ? await compoe(m, con) : b); } catch (x) { console.error('[cópia]', x.message); } // já saiu: erro aqui não pode reenviar
  } catch (x) {
    const c = x.responseCode; const t = erroLegivel(x);
    if (x.incerto) return termina(e, 'incerto', 'A conexão caiu na hora da confirmação. Pode ter chegado; confira antes de reenviar.');
    if (x.definitivo || (c >= 500 && x.code !== 'EAUTH')) {
      if (/\b5\.1\.(1|10)\b|user unknown|no such user|does not exist|mailbox not found/i.test(x.response || '') && c === 550) bloqueia(e.destinatario, 'este endereço não existe');
      return termina(e, 'falhou', t, c);
    }
    if (e.tentativas >= ESPERAS.length + 1) return termina(e, 'falhou', `Tentei ${e.tentativas} vezes. ${t}`, c);
    anotaTentativa(e, 'adiado', t, c);
    // Alguém pode ter cancelado enquanto a tentativa estava em curso: só volta para a fila se ainda for nossa.
    roda("UPDATE entregas SET estado='fila', detalhe=?, proxima_em=? WHERE id=? AND estado='enviando'", linha(t, 500), daqui(ESPERAS[e.tentativas - 1] * (0.9 + Math.random() * 0.2)), e.id);
    if (x.code === 'EAUTH') roda('UPDATE conexoes SET erro=? WHERE id=?', linha(t, 300), e.conexao_id);
  }
}
const vivas = new Map(); const porDestino = new Map();
/** Uma passada: devolve quantas entregas começaram. */
export function passada() {
  if (vivas.size >= JUNTOS) return 0; let n = 0;
  for (const con of todos('SELECT id,por_hora FROM conexoes WHERE ativa=1')) {
    let cabe = JUNTOS - vivas.size; if (cabe <= 0) break;
    if (con.por_hora) cabe = Math.min(cabe, con.por_hora - um('SELECT count(*) n FROM entregas WHERE conexao_id=? AND saiu_em>?', con.id, daqui(-36e5)).n); if (cabe <= 0) continue;
    for (const e of todos("SELECT * FROM entregas WHERE conexao_id=? AND estado IN ('fila','programado') AND proxima_em<=? ORDER BY proxima_em LIMIT 60", con.id, agora())) {
      if (cabe <= 0) break; const d = e.destinatario.split('@')[1]; if ((porDestino.get(d) || 0) >= POR_DESTINO) continue;
      if (!roda("UPDATE entregas SET estado='enviando', tentativas=tentativas+1, saiu_em=? WHERE id=? AND estado IN ('fila','programado')", agora(), e.id).changes) continue;
      e.tentativas++; porDestino.set(d, (porDestino.get(d) || 0) + 1); cabe--; n++;
      vivas.set(e.id, entrega(e).catch((x) => { console.error('[motor]', x.message); termina(e, 'incerto', 'Erro inesperado durante o envio.'); }).finally(() => { vivas.delete(e.id); const k = porDestino.get(d) - 1; if (k > 0) porDestino.set(d, k); else porDestino.delete(d); }));
    }
  }
  return n;
}
export async function esvazia() { do { passada(); await Promise.all(vivas.values()); } while (passada() || vivas.size); }
/** Se o programa caiu no meio de um envio, não dá para saber se chegou: não reenvia sozinho. */
export const recupera = () => roda("UPDATE entregas SET estado='incerto', concluida_em=?, detalhe='O programa parou no meio do envio. Pode ter chegado; confira antes de reenviar.' WHERE estado='enviando'", agora()).changes;
