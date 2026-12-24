// Conexão opcional com o ZapFlow. Sem ela, tudo aqui continua funcionando.
import { um, roda, ajuste, guardaAjuste, linha, agora, Falha, tudoOuNada } from './db.mjs';
import { fecha, abre } from './cofre.mjs';
import { chama } from './rede.mjs';
import { criaContato, mudaContato } from './contatos.mjs';

const guardado = () => ajuste('zapflow', {});
export function zapflow() { const z = guardado(); return { url: z.url || '', api: Boolean(z.chave), mcp: Boolean(z.token), automatico: Boolean(z.automatico), sincronizado_em: z.sincronizado_em || null, resultado: z.resultado || null, erro: z.erro || '' }; }
export function salvaZapflow(d) {
  const a = guardado(); const n = { ...a };
  if (d.url !== undefined) { let u; try { u = new URL(d.url); } catch { throw new Falha('Endereço do ZapFlow inválido (ex.: http://localhost:4180).'); } if (!['http:', 'https:'].includes(u.protocol)) throw new Falha('Use http ou https.'); n.url = u.origin; if (a.url && a.url !== n.url && !(d.chave || d.token)) throw new Falha('Você mudou o endereço: cole a chave de novo.'); if (a.url && a.url !== n.url) { delete n.chave; delete n.token; } }
  if (d.chave) n.chave = fecha(linha(d.chave, 200)); if (d.token) n.token = fecha(linha(d.token, 300)); if (d.automatico !== undefined) n.automatico = Boolean(d.automatico);
  if (!n.url || !(n.chave || n.token)) throw new Falha('Preencha o endereço e pelo menos uma das chaves.'); guardaAjuste('zapflow', n); return zapflow();
}
export const esqueceZapflow = () => roda("DELETE FROM ajustes WHERE chave='zapflow'");
const motivo = (r) => (r.status === 401 || r.status === 403 ? 'O ZapFlow recusou a chave.' : `O ZapFlow respondeu ${r.status}.`);
async function mcp(nome, args) {
  const z = guardado(); if (!z.token) throw new Falha('Cole o token MCP do ZapFlow para usar o WhatsApp.');
  const r = await chama(`${z.url}/mcp`, { ms: 30000, corpo: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nome, arguments: args } }, cabecalhos: { Authorization: `Bearer ${abre(z.token)}` } });
  if (r.json?.error) throw new Falha(`ZapFlow: ${linha(r.json.error.message, 200)}`, 502); if (!r.ok) throw new Falha(motivo(r), 502);
  try { return JSON.parse(r.json.result.content[0].text); } catch { throw new Falha('Resposta inesperada do ZapFlow.', 502); }
}
async function contatosDeLa() {
  const z = guardado();
  if (z.chave) { const r = await chama(`${z.url}/api/v1/contacts`, { metodo: 'GET', ms: 30000, cabecalhos: { Authorization: `Bearer ${abre(z.chave)}` } }); if (!r.ok || !Array.isArray(r.json?.contacts)) throw new Falha(motivo(r), 502); return r.json.contacts; }
  const l = await mcp('list_contacts', {}); if (!Array.isArray(l)) throw new Falha('Resposta inesperada do ZapFlow.', 502); return l;
}
/** Puxa contatos. Nunca apaga nada aqui e nunca escreve nada lá. */
export async function sincroniza() {
  const r = { criados: 0, atualizados: 0, sem_email: 0, erros: 0 };
  try {
    const l = await contatosDeLa();
    tudoOuNada(() => { for (const x of l) { try {
      const e = String(x.email || '').trim().toLowerCase(); const ext = `zapflow:${x.id}`; const ja = um('SELECT id,email,telefone FROM contatos WHERE externo_id=?', ext) || (e ? um('SELECT id,email,telefone FROM contatos WHERE email=?', e) : null); if (!e) r.sem_email++;
      if (ja) { const d = {}; if (!ja.email && e) d.email = e; if (!ja.telefone && x.phone) d.telefone = x.phone; if (Object.keys(d).length) { mudaContato(ja.id, d); r.atualizados++; } roda('UPDATE contatos SET externo_id=? WHERE id=?', ext, ja.id); }
      else { criaContato({ nome: x.name, email: e || undefined, telefone: x.phone, valor: Math.round((Number(x.deal_value) || 0) * 100), externo_id: ext, tags: ['zapflow'] }, 'zapflow'); r.criados++; }
    } catch { r.erros++; } } });
    guardaAjuste('zapflow', { ...guardado(), sincronizado_em: agora(), resultado: r, erro: '' }); return r;
  } catch (e) { const m = e instanceof Falha ? e.message : `Não consegui falar com o ZapFlow (${linha(e.cause?.code || e.message, 100)}). Ele está ligado?`; guardaAjuste('zapflow', { ...guardado(), erro: m }); throw new Falha(m, 502); }
}
export async function mandaWhatsApp(contato, texto) {
  const ext = um('SELECT externo_id FROM contatos WHERE id=?', contato.id)?.externo_id; if (!ext?.startsWith('zapflow:')) throw new Falha('Este contato não veio do ZapFlow, então não sei qual conversa usar lá.');
  const r = await mcp('send_whatsapp_message', { contact_id: ext.slice(8), text: texto }); if (!r.sentViaWhatsApp) throw new Falha(`O ZapFlow registrou, mas o WhatsApp não saiu${r.reason ? `: ${linha(r.reason, 150)}` : '. Confira se o número está conectado lá.'}`, 502); return r;
}
let proxima = 0;
export async function passadaZapflow() { const z = guardado(); if (!z.automatico || !z.url || Date.now() < proxima) return; proxima = Date.now() + 10 * 60e3; try { await sincroniza(); } catch {} }
