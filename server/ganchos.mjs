// Webhooks: conta para outro sistema o que aconteceu aqui, com assinatura e novas tentativas.
import crypto from 'node:crypto';
import { um, todos, roda, novoId, agora, daqui, json, linha, Falha, naoAchei } from './db.mjs';
import { fecha, abre } from './cofre.mjs';
import { escuta } from './eventos.mjs';
import { chama } from './rede.mjs';

export const EVENTOS = { 'email.delivered': 'E-mail entregue', 'email.sent': 'E-mail aceito pelo provedor', 'email.failed': 'E-mail não saiu', 'email.bounced': 'E-mail voltou', 'email.received': 'E-mail recebido', 'contact.created': 'Contato novo', 'contact.stage_changed': 'Mudou de etapa', 'contact.unsubscribed': 'Saiu da lista', 'automation.step': 'Passo de automação' };
export const listaGanchos = () => todos('SELECT id,url,eventos,ativo,criado_em FROM ganchos ORDER BY criado_em').map((g) => ({ ...g, eventos: json(g.eventos, []), ativo: Boolean(g.ativo), ultimos: todos('SELECT evento,estado,detalhe,tentativas,criado_em FROM gancho_envios WHERE gancho_id=? ORDER BY criado_em DESC LIMIT 5', g.id) }));
export function criaGancho(d) {
  let u; try { u = new URL(String(d.url)); } catch { throw new Falha('Endereço inválido.'); } if (!['http:', 'https:'].includes(u.protocol) || u.username) throw new Falha('Use um endereço http ou https, sem usuário e senha.');
  const ev = (d.eventos || []).filter((e) => EVENTOS[e]); if (!ev.length) throw new Falha('Escolha pelo menos um aviso.'); const segredo = `whsec_${crypto.randomBytes(24).toString('base64')}`; const id = novoId('gan');
  roda('INSERT INTO ganchos (id,url,eventos,segredo,criado_em) VALUES (?,?,?,?,?)', id, u.href, JSON.stringify(ev), fecha(segredo), agora()); return { id, segredo };
}
export function mudaGancho(id, d) { if (!roda('UPDATE ganchos SET ativo=? WHERE id=?', d.ativo ? 1 : 0, id).changes) throw naoAchei('Webhook'); }
export const apagaGancho = (id) => roda('DELETE FROM ganchos WHERE id=?', id);
export function avisaGancho(evento, dados) {
  for (const g of todos('SELECT id,eventos FROM ganchos WHERE ativo=1')) if (json(g.eventos, []).includes(evento)) roda('INSERT INTO gancho_envios (id,gancho_id,evento,corpo,proxima_em,criado_em) VALUES (?,?,?,?,?,?)', novoId('evt'), g.id, evento, JSON.stringify({ type: evento, created_at: agora(), data: dados }), agora(), agora());
}
const cto = (c) => ({ id: c.id, name: c.nome, email: c.email, phone: c.telefone, stage: c.etapa, tags: c.tags });
escuta((t, d) => {
  if (t === 'entrega_mudou') { const e = um('SELECT e.*, m.assunto, m.de, m.contato_id FROM entregas e JOIN mensagens m ON m.id=e.mensagem_id WHERE e.id=?', d.entrega_id); const n = { entregue: 'email.delivered', enviado: 'email.sent', voltou: 'email.bounced', falhou: 'email.failed', incerto: 'email.failed' }[d.estado]; if (n) avisaGancho(n, { email_id: e.mensagem_id, from: e.de, to: [e.destinatario], subject: e.assunto, detail: e.detalhe, contact_id: e.contato_id, simulated: Boolean(e.simulada) }); }
  if (t === 'email_recebido') { const m = um('SELECT de,assunto,texto,responder_a FROM mensagens WHERE id=?', d.mensagem_id); avisaGancho('email.received', { email_id: d.mensagem_id, conversation_id: d.conversa_id, from: m.de, subject: m.assunto, text: m.texto.slice(0, 20000), contact: cto(d.contato), automatic: d.robo }); }
  if (t === 'contato_criado') avisaGancho('contact.created', cto(d.contato)); if (t === 'etapa_mudou') avisaGancho('contact.stage_changed', cto(d.contato)); if (t === 'contato_saiu') avisaGancho('contact.unsubscribed', cto(d.contato));
});
/** Mesmo formato do padrão Standard Webhooks: id.hora.corpo assinado com HMAC-SHA256. */
export const assinaGancho = (segredo, id, hora, corpo) => `v1,${crypto.createHmac('sha256', Buffer.from(segredo.replace(/^whsec_/, ''), 'base64')).update(`${id}.${hora}.${corpo}`).digest('base64')}`;
const vivos = new Set();
export async function passadaGanchos() {
  const l = todos("SELECT v.*, g.url, g.segredo FROM gancho_envios v JOIN ganchos g ON g.id=v.gancho_id WHERE v.estado='fila' AND g.ativo=1 AND v.proxima_em<=? ORDER BY v.proxima_em LIMIT 10", agora()).filter((v) => !vivos.has(v.id));
  await Promise.all(l.map(async (v) => {
    vivos.add(v.id); const n = v.tentativas + 1; const h = String(Math.floor(Date.now() / 1000)); let erro = '';
    try { const r = await chama(v.url, { corpo: v.corpo, cabecalhos: { 'webhook-id': v.id, 'webhook-timestamp': h, 'webhook-signature': assinaGancho(abre(v.segredo), v.id, h, v.corpo) } }); if (!r.ok) erro = `Respondeu ${r.status}`; } catch (e) { erro = linha(e.cause?.code || e.message, 200); }
    roda('UPDATE gancho_envios SET estado=?,tentativas=?,detalhe=?,proxima_em=? WHERE id=?', !erro ? 'ok' : n >= 6 ? 'falhou' : 'fila', n, erro, daqui([60e3, 3e5, 18e5, 72e5, 216e5][n - 1] || 0), v.id); vivos.delete(v.id);
  }));
}
export const varreGanchos = () => roda("DELETE FROM gancho_envios WHERE estado<>'fila' AND criado_em<?", daqui(-14 * 864e5));
