// Inscrições: quem manda e-mail em lista, como sair, e quem foi bloqueado. Também separa Promoções, Social e Atualizações.
// O endereço de saída veio de um desconhecido: o pedido passa pela mesma trava de rede dos outros (`pede`) e nada é feito sem a pessoa clicar.
import { um, todos, roda, agora, daqui, ajuste, guardaAjuste, json, linha, Falha, naoAchei, tudoOuNada } from './db.mjs';
import { pede } from './rede.mjs';
import { mexe } from './caixa.mjs';
import { criaMensagem } from './mensagens.mjs';

const SAIR = /cancelar\s.{0,24}(inscri|assinatura|recebimento)|descadastr|desinscrev|unsubscribe|opt[- ]?out|n[aã]o (quero|desejo) (mais )?receber|parar de receber/i;
/** Passada única: com expressão regular no HTML inteiro, um e-mail feito para isso travaria o servidor. */
function linkNoTexto(html) {
  const h = String(html || '').slice(-300000); const b = h.toLowerCase(); let i = 0; let achou = '';
  for (let n = 0; n < 3000; n++) {
    const a = b.indexOf('<a', i); if (a < 0) break; const f = b.indexOf('>', a); if (f < 0) break; i = f + 1; if (f - a > 4000) continue; const fim = b.indexOf('</a', f); if (fim < 0) break;
    const href = /\bhref\s*=\s*("([^"]*)"|'([^']*)')/i.exec(h.slice(a, f)); const u = (href?.[2] ?? href?.[3] ?? '').replace(/&amp;/g, '&').trim(); if (/^https?:\/\//i.test(u) && SAIR.test(h.slice(f + 1, Math.min(fim, f + 400)).replace(/<[^<>]{0,300}>/g, ' ').replace(/&nbsp;|\s+/g, ' '))) achou = u; // o último vale: fica no rodapé
  }
  return achou.slice(0, 2000);
}
/** Lê os cabeçalhos (List-Unsubscribe) e, se não houver, procura o link no rodapé. Devolve texto pronto para guardar, ou ''. */
export function inscricaoDe(linhas, html, robo = true) {
  const pega = (k) => String((linhas || []).find((l) => l.key === k)?.line || '').replace(/\r?\n[ \t]+/g, ' ').slice(0, 6000); const r = {};
  for (const [, x] of pega('list-unsubscribe').matchAll(/<([^<>]{5,2000})>/g)) { const u = x.replace(/\s/g, ''); if (/^https?:\/\//i.test(u)) r.url ||= u; else if (/^mailto:/i.test(u)) r.mail ||= u; }
  if (r.url?.startsWith('https:') && /one-click/i.test(pega('list-unsubscribe-post'))) r.clique = true; if (!r.url && !r.mail && robo) { const p = linkNoTexto(html); if (p) r.url = p; }
  return r.url || r.mail ? JSON.stringify(r) : '';
}

const SOCIAL = /(^|[@.])(facebookmail|facebook|instagram|linkedin|twitter|x|tiktok|pinterest|reddit|redditmail|discord|discordapp|threads|snapchat|youtube|tumblr|quora|meetup|strava|bsky|twitch)\.(com|net|app|tv)$/i;
const AVISO = /\b(recibo|pedido|compra|fatura|boleto|nota fiscal|pagamento|cobran[cç]a|entrega|rastre|c[oó]digo|confirm|verifi|senha|seguran[cç]a|login|acesso|termos|pol[ií]tica|privacidade|vencimento|renova|receipt|invoice|order|payment|password|security|sign[- ]?in|verify|terms|privacy|policy|api key|statement|shipped|delivery)/i;
/** Em que aba cai o que não é conversa de gente: '' é Promoções. */
export const grupoDe = (email, assunto = '', inscricao = '') => (SOCIAL.test(String(email).split('@')[1] || '') ? 'social' : AVISO.test(assunto) || (!inscricao && /^(no-?reply|nao-?responda|notifica|notification|alert|aviso|support|suporte|security|billing)/i.test(email)) ? 'atualizacoes' : '');
export const grupoPara = (email, assunto, inscricao) => { const r = um("SELECT grupo FROM regras WHERE email=? AND pasta='promocoes'", email); return r ? r.grupo : grupoDe(email, assunto, inscricao); };

/** Uma vez só: põe nas abas e procura a saída nos e-mails que já estavam no banco. */
export function arrumaAntigas() {
  if (ajuste('grupos_v1')) return; tudoOuNada(() => {
    for (const m of todos("SELECT m.id,m.html FROM mensagens m JOIN conversas v ON v.id=m.conversa_id WHERE m.direcao='entrada' AND m.inscricao='' AND v.pasta='promocoes' ORDER BY m.criada_em DESC LIMIT 5000")) { const x = inscricaoDe([], m.html); if (x) roda('UPDATE mensagens SET inscricao=? WHERE id=?', x, m.id); }
    for (const v of todos("SELECT id,com_email,assunto,(SELECT max(inscricao) FROM mensagens m WHERE m.conversa_id=v.id) i FROM conversas v WHERE pasta='promocoes'")) { const g = grupoDe(v.com_email, v.assunto, v.i); if (g) roda('UPDATE conversas SET grupo=? WHERE id=?', g, v.id); } guardaAjuste('grupos_v1', true);
  });
}
/** Volta aos cabeçalhos do provedor, só lendo, para saber como sair das listas que já tinham chegado. */
export async function releCabecalhos(i, con) {
  const falta = new Map(todos("SELECT id,message_id FROM mensagens WHERE conexao_id=? AND direcao='entrada' AND (inscricao='' OR inscricao NOT LIKE '%clique%') ORDER BY criada_em DESC LIMIT 3000", con).map((m) => [m.message_id, m.id])); if (!falta.size) return 0; let n = 0;
  const l = (await i.search({ since: new Date(Date.now() - 180 * 864e5) }, { uid: true })) || []; if (!l.length) return 0;
  for await (const m of i.fetch(l.slice(-2000).join(','), { uid: true, headers: ['message-id', 'list-unsubscribe', 'list-unsubscribe-post'] }, { uid: true })) {
    const linhas = String(m.headers || '').split(/\r?\n(?![ \t])/).map((x) => ({ key: x.split(':')[0].trim().toLowerCase(), line: x })); const id = falta.get(/<[^<>\s]+>/.exec(linhas.find((x) => x.key === 'message-id')?.line || '')?.[0]); const x = id && inscricaoDe(linhas, '', false); if (x) { roda('UPDATE mensagens SET inscricao=? WHERE id=?', x, id); n++; }
  }
  return n;
}

const MES = 90; const comoSai = (x) => (x.clique ? 'clique' : x.mail ? 'mail' : 'pagina');
const ultima = (email) => { const m = um("SELECT m.id,m.remetente_id,m.inscricao,m.autenticacao,v.pasta FROM mensagens m JOIN conversas v ON v.id=m.conversa_id WHERE m.de=? AND m.direcao='entrada' AND m.inscricao<>'' ORDER BY m.criada_em DESC LIMIT 1", email); return m && { ...m, x: json(m.inscricao, {}) }; };
export function listaInscricoes() {
  return todos(`SELECT m.de email, max(m.de_nome) nome, count(*) total, sum(m.criada_em>=?1) recentes, sum(v.nao_lidas>0) novas, max(m.criada_em) ultima, sum(v.pasta<>'lixeira') na_caixa, i.estado, i.em, i.como FROM mensagens m JOIN conversas v ON v.id=m.conversa_id LEFT JOIN inscricoes i ON i.email=m.de
    WHERE m.direcao='entrada' AND m.inscricao<>'' AND v.pasta<>'spam' AND NOT EXISTS(SELECT 1 FROM regras r WHERE r.email=m.de AND r.bloqueado=1) GROUP BY m.de ORDER BY i.estado IS NOT NULL, recentes DESC, ultima DESC LIMIT 1000`, daqui(-MES * 864e5)).map((r) => ({ ...r, como: r.como || comoSai(ultima(r.email).x), mensagem_id: ultima(r.email).id, insiste: Boolean(r.em && Date.parse(r.ultima) > Date.parse(r.em) + 5 * 864e5) }));
}
export function inscrito(email) { const m = ultima(email); return m ? { como: comoSai(m.x), mensagem_id: m.id, estado: um('SELECT estado FROM inscricoes WHERE email=?', email)?.estado || null } : null; }
export const listaBloqueados = () => todos("SELECT r.email, r.em, coalesce((SELECT max(com_nome) FROM conversas v WHERE v.com_email=r.email),'') nome FROM regras r WHERE r.bloqueado=1 ORDER BY r.em DESC LIMIT 1000");
const marca = (email, estado, como) => { roda('INSERT INTO inscricoes VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET estado=excluded.estado, como=excluded.como, em=excluded.em', email, estado, como, agora()); return { estado, como }; };
/** Pede para sair da lista. Um clique e e-mail resolvem daqui; quando o site exige confirmar, devolve a página para a pessoa abrir. */
export async function cancela(email, { confirmado = false } = {}) {
  email = String(email || '').trim().toLowerCase(); const m = ultima(email); if (!m) throw naoAchei('Inscrição');
  if (confirmado) return marca(email, 'cancelada', 'pagina');
  if (m.pasta === 'spam' || json(m.autenticacao, {}).dmarc === 'fail') throw new Falha('Este e-mail parece falso. Pedir para sair só confirma que você existe: bloqueie.', 409, 'suspeito');
  const pagina = m.x.url ? { estado: 'pagina', como: 'pagina', mensagem_id: m.id, url: m.x.url } : null;
  if (m.x.clique) { let s = 0; try { s = (await pede(m.x.url, { metodo: 'POST', corpo: 'List-Unsubscribe=One-Click', cabecalhos: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: '*/*' }, so_status: true })).status; } catch { /* site fora do ar ou endereço proibido: tenta o próximo jeito */ } if (s >= 200 && s < 300) return marca(email, 'cancelada', 'clique'); if (!m.x.mail) return { ...pagina, aviso: 'O site não aceitou o pedido daqui. Termine na página dele.' }; }
  if (m.x.mail) {
    let u; try { u = new URL(m.x.mail); } catch { u = null; } const para = u ? decodeURIComponent(u.pathname).trim() : ''; if (/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z0-9-]{2,}$/i.test(para)) { criaMensagem({ remetente_id: m.remetente_id && um('SELECT 1 x FROM remetentes WHERE id=?', m.remetente_id) ? m.remetente_id : undefined, para: [{ nome: '', email: para }], assunto: linha(u.searchParams.get('subject'), 300) || 'unsubscribe', texto: linha(u.searchParams.get('body'), 500) || 'unsubscribe' }); return marca(email, 'cancelada', 'mail'); }
  }
  if (pagina) return pagina; throw new Falha('Este remetente não deixou um jeito de sair. Dá para bloquear.', 409, 'sem_saida');
}
const conversasDe = (email, w = "pasta<>'lixeira'") => todos(`SELECT id FROM conversas WHERE com_email=? AND ${w} LIMIT 5000`, String(email || '').toLowerCase()).map((v) => v.id);
export function limpa(email) { const l = conversasDe(email, "pasta<>'lixeira' AND favorita=0"); return l.length ? mexe(l, 'lixeira') : { n: 0, antes: [] }; }
export function bloqueia(email) { const l = conversasDe(email); if (!l.length) throw naoAchei('Remetente'); return mexe(l, 'bloquear'); }
export function desbloqueia(email) { email = String(email || '').toLowerCase(); if (!roda('DELETE FROM regras WHERE email=? AND bloqueado=1', email).changes) throw naoAchei('Bloqueio'); const l = conversasDe(email, "pasta='spam'"); if (l.length) { mexe(l, 'entrada'); roda('DELETE FROM regras WHERE email=?', email); } return { n: l.length }; }
