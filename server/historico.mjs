// E-mails antigos e enviados por fora (webmail, celular). Só lê a caixa: não marca, não move e não apaga nada lá.
// Nada daqui vira evento de "e-mail recebido": mensagem velha não pode ligar automação nem avisar outro sistema.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { simpleParser } from 'mailparser';
import { PASTA, um, todos, roda, novoId, agora, linha, texto, Falha, tudoOuNada, ajuste, guardaAjuste } from './db.mjs';
import { pegaConexao, clienteImap, erroLegivel } from './conexoes.mjs';
import { criaContato, porEmail } from './contatos.mjs';
import { guardaAnexo } from './mensagens.mjs';
import { htmlParaTexto } from './modelos.mjs';
import { destino, foiApagada, novaConversa } from './caixa.mjs';
import { confereAnexo } from './protecao.mjs';
import { grupoPara, inscricaoDe } from './inscricoes.mjs';
import { ids, leCaixa, processaEntrada, comCuidado, MAX_MENSAGEM } from './entrada.mjs';

const LEITURA = { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true, skipTextLinks: true, maxHtmlLengthToParse: 1e6 };
const RECENTE = 30 * 864e5; // mais velha que isso entra direto em Fechadas, para não lotar "Responder"
const ROBO = /^(mailer-daemon|postmaster|bounces?|notifications?|notificac(ao|oes)|newsletter|news|nao-?responda|(do-?)?not?-?_?reply)([+._-][^@]*)?@/i;
const pessoas = (x) => (Array.isArray(x) ? x : x ? [x] : []).flatMap((y) => y.value || []).flatMap((y) => (y.group ? y.group : [y])).map((y) => ({ nome: linha(y.name, 120), email: String(y.address || '').trim().toLowerCase() })).filter((y) => /^[^\s@<>]+@[^\s@<>]+$/.test(y.email)).slice(0, 100);
const meus = (c) => new Set([...todos('SELECT email FROM remetentes WHERE conexao_id=?', c.id).map((r) => r.email), String(c.config.usuario || '').toLowerCase(), String(c.config.imap?.usuario || '').toLowerCase()]);
const enxuto = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120);

/** Guarda uma mensagem com a data em que ela aconteceu. `cria` diz se pode nascer cliente novo. */
export async function guardaAntiga(bruta, { c, direcao, chegou, cria = false, robo = false, spam = false }) {
  const p = await simpleParser(bruta, LEITURA); const eu = meus(c); const de = pessoas(p.from)[0]; const para = pessoas(p.to);
  const outro = direcao === 'entrada' ? de : para.find((x) => !eu.has(x.email) && porEmail(x.email)) || para.find((x) => !eu.has(x.email));
  if (!outro || eu.has(outro.email)) return 'ignorada';
  const mid = ids(p.messageId)[0] || `<${crypto.createHash('sha256').update(bruta).digest('hex').slice(0, 40)}@sem-id>`; if (jaTem(mid, direcao, c.id)) return 'repetida';
  const t = p.date?.getTime(); const quando = new Date(t > 6e11 && t < Date.now() + 36e5 ? Math.min(t, Date.now()) : Math.min(new Date(chegou || Date.now()).getTime(), Date.now())).toISOString();
  const html = String(p.html || '').slice(0, 1e6); const corpo = texto(p.text || htmlParaTexto(html), 500000); const assunto = linha(p.subject, 600) || '(sem assunto)';
  let k = porEmail(outro.email);
  const arquivos = []; for (const x of (p.attachments || []).slice(0, 30)) if (x.content?.length && x.content.length <= 20 * 1024 * 1024) arquivos.push({ nome: x.filename || 'arquivo', tipo: x.contentType, conteudo: x.content, cid: x.cid || '', uso: x.related ? 'embutido' : 'anexo', risco: direcao === 'entrada' ? await confereAnexo(x.filename, x.content) : {} });
  // Alguns provedores trocam o Message-ID do que saiu daqui: a cópia em Enviados não pode aparecer duas vezes.
  if (direcao === 'saida') { const x = Date.parse(quando); for (const m of todos("SELECT texto,html FROM mensagens WHERE conexao_id=? AND direcao='saida' AND origem<>'historico' AND assunto=? AND para LIKE '%' || ? || '%' AND criada_em BETWEEN ? AND ?", c.id, assunto, JSON.stringify(outro.email), new Date(x - 6e5).toISOString(), new Date(x + 6e5).toISOString())) if (enxuto(m.texto || htmlParaTexto(m.html)) === enxuto(corpo)) return 'repetida'; }
  const inscricao = direcao === 'entrada' ? inscricaoDe(p.headerLines, html, robo) : '';
  const rem = todos('SELECT id,email FROM remetentes WHERE conexao_id=? ORDER BY padrao DESC, criado_em', c.id); const alvos = direcao === 'entrada' ? [...para, ...pessoas(p.cc)].map((x) => x.email) : [de?.email]; const remetente = (rem.find((r) => alvos.includes(r.email)) || rem[0])?.id || null;
  tudoOuNada(() => {
    let v = null; for (const x of [...ids(p.inReplyTo), ...ids(p.references).reverse()]) { v = um('SELECT v.* FROM mensagens m JOIN conversas v ON v.id=m.conversa_id WHERE m.message_id=? AND (v.com_email=? OR v.contato_id=?) LIMIT 1', x, outro.email, k?.id || ''); if (v) break; }
    const pasta = direcao === 'saida' ? 'entrada' : destino({ endereco: outro.email, robo, spam, temFio: Boolean(v), contato: k }); if (!k && cria && pasta === 'entrada') k = criaContato({ nome: outro.nome || outro.email.split('@')[0], email: outro.email }, 'historico');
    const nova = Date.now() - Date.parse(quando) < RECENTE;
    if (!v) v = novaConversa({ contato_id: k?.id, com_nome: outro.nome, com_email: outro.email, conexao_id: c.id, remetente_id: remetente, assunto, estado: nova || pasta !== 'entrada' ? 'aberta' : 'fechada', em: quando, direcao, pasta, grupo: grupoPara(outro.email, assunto, inscricao) });
    else if (quando > v.ultima_em) roda('UPDATE conversas SET ultima_em=?, ultima_direcao=?, nao_lidas=CASE WHEN ?2=\'saida\' THEN 0 ELSE nao_lidas END, estado=? WHERE id=?', quando, direcao, direcao === 'entrada' && nova ? 'aberta' : v.estado, v.id);
    const id = novoId('msg');
    roda(`INSERT INTO mensagens (id,direcao,conversa_id,contato_id,remetente_id,conexao_id,de,de_nome,para,cc,responder_a,assunto,html,texto,message_id,in_reply_to,refs,origem,criada_em,inscricao) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'historico',?,?)`,
      id, direcao, v.id, k?.id || null, remetente, c.id, de?.email || c.config.usuario, de?.nome || '', JSON.stringify(para), JSON.stringify(pessoas(p.cc)), direcao === 'entrada' ? pessoas(p.replyTo)[0]?.email || '' : '', assunto, html, corpo, mid, ids(p.inReplyTo)[0] || '', ids(p.references).slice(-15).join(' '), quando, inscricao);
    for (const x of arquivos) guardaAnexo({ ...x, mensagem_id: id });
  });
  return 'guardada';
}
const jaTem = (mid, direcao, con) => um('SELECT 1 x FROM mensagens WHERE message_id=? AND direcao=? AND conexao_id=?', mid, direcao, con) || foiApagada(mid, direcao, con);

/** A pasta de enviados muda de nome em cada provedor. */
const CAIXAS = { enviados: ['\\Sent', /(^|[./])(sent|sent items|sent messages|enviad[ao]s|itens enviados)$/i], spam: ['\\Junk', /(^|[./])(spam|junk|junk e-?mail|lixo eletr[oô]nico)$/i], lixeira: ['\\Trash', /(^|[./])(trash|lixeira|deleted( items| messages)?|itens exclu[ií]dos)$/i], arquivo: ['\\Archive', /(^|[./])(archives?|arquivo|arquivad[ao]s|arquivo morto)$/i] };
export async function achaCaixa(i, q) { const l = await i.list(); const [uso, nome] = CAIXAS[q]; return (l.find((x) => x.specialUse === uso) || l.find((x) => nome.test(x.path)) || (q === 'arquivo' && l.find((x) => x.specialUse === '\\All')))?.path || ''; }

/** A cada minuto: o que foi enviado por fora (webmail, celular) e o que o provedor jogou no spam. */
export async function lePasta(i, c, q, st, salva) {
  const [kv, ku] = q === 'enviados' ? ['env_validade', 'env_ultimo'] : ['spam_validade', 'spam_ultimo'];
  let cx = st[q]; if (cx === undefined) { cx = await achaCaixa(i, q); salva({ [q]: cx }); } if (!cx) return;
  const trava = await i.getMailboxLock(cx, { readOnly: true });
  try {
    const val = String(i.mailbox.uidValidity); const ult = i.mailbox.uidNext - 1; if (st[kv] !== val) return salva({ [kv]: val, [ku]: ult }); if (ult <= st[ku]) return;
    const novos = []; for await (const m of i.fetch(`${st[ku] + 1}:*`, { uid: true, size: true, internalDate: true }, { uid: true })) if (m.uid > st[ku]) novos.push(m);
    for (const m of novos.sort((a, b) => a.uid - b.uid).slice(0, 100)) {
      if (m.size <= MAX_MENSAGEM) { const x = await i.fetchOne(String(m.uid), { source: true }, { uid: true }); if (x?.source) { if (q === 'enviados') await guardaAntiga(comCuidado(st, salva, q, m.uid, x.source), { c, direcao: 'saida', chegou: m.internalDate }); else await processaEntrada(comCuidado(st, salva, q, m.uid, x.source), { conexao_id: c.id, remetente_id: um('SELECT id FROM remetentes WHERE conexao_id=? ORDER BY padrao DESC, criado_em LIMIT 1', c.id)?.id || null, spam: true }); } }
      salva({ [ku]: m.uid });
    }
  } finally { trava.release(); }
}

// ── Puxar os antigos: roda por trás, dá para parar e continuar sem repetir nada ──
const PERIODOS = [30, 180, 365, 0]; const rodando = new Map(); const chave = (id) => `historico_${id}`;
export const situacao = (id) => { const h = ajuste(chave(id), null); return h && { ...h, andando: rodando.has(id) }; };
export const esquece = (id) => { rodando.get(id)?.para(); roda('DELETE FROM ajustes WHERE chave=?', chave(id)); };
export function para(id) { rodando.get(id)?.para(); return situacao(id); }
export function puxa(id, d = {}) {
  const c = pegaConexao(id); if (c.tipo !== 'smtp' || !c.config.imap) throw new Falha('Ligue o recebimento (IMAP) desta conta para puxar os antigos.'); if (rodando.has(id)) throw new Falha('Já estou puxando os antigos desta conta.', 409);
  const dias = Number(d.dias); if (!PERIODOS.includes(dias)) throw new Falha('Período inválido.');
  const h = { dias, quem: ['todos', 'ninguem'].includes(d.quem) ? d.quem : 'conversei', total: 0, feitos: 0, guardadas: 0, repetidas: 0, promocoes: 0, spam: 0, puladas: 0, clientes: 0, enviados: true, erro: '', estado: 'lendo', em: agora() };
  const ctl = { fim: false, para() { this.fim = true; } }; rodando.set(id, ctl); guardaAjuste(chave(id), h);
  ctl.pronto = trabalha(c, h, ctl).then(() => { h.estado = ctl.fim ? 'parado' : 'pronto'; }, (e) => { h.estado = 'parado'; h.erro = e instanceof Falha ? e.message : erroLegivel(e); }).then(() => { rodando.delete(id); if (um('SELECT id FROM conexoes WHERE id=?', id)) guardaAjuste(chave(id), h); });
  return situacao(id);
}
export const espera = (id) => rodando.get(id)?.pronto;
export async function paraTudo() { const l = [...rodando.values()]; l.forEach((x) => x.para()); await Promise.all(l.map((x) => x.pronto)); }

async function indice(i, desde, ate, ctl) {
  const uids = ((await i.search(desde ? { since: desde } : { all: true }, { uid: true })) || []).filter((u) => u <= ate); const l = [];
  for (let n = 0; n < uids.length && !ctl.fim; n += 200) for await (const m of i.fetch(uids.slice(n, n + 200).join(','), { uid: true, size: true, internalDate: true, headers: ['from', 'to', 'cc', 'date', 'message-id', 'list-id', 'list-unsubscribe', 'precedence', 'auto-submitted'] }, { uid: true })) {
    const p = await simpleParser(m.headers || '', LEITURA); const cab = (x) => String(p.headers.get(x)?.value ?? p.headers.get(x) ?? '').toLowerCase(); const de = pessoas(p.from)[0]?.email || ''; const t = p.date?.getTime(); const chegou = new Date(m.internalDate || Date.now()).getTime();
    l.push({ uid: m.uid, tam: m.size, chegou, t: t > 6e11 && t < Date.now() + 36e5 ? t : chegou, de, para: [...pessoas(p.to), ...pessoas(p.cc)].map((x) => x.email), mid: ids(p.messageId)[0], robo: ROBO.test(de) || p.headers.has('list') || (cab('auto-submitted') && cab('auto-submitted') !== 'no') || ['bulk', 'list', 'junk', 'auto_reply'].includes(cab('precedence')) });
  }
  return l;
}
async function trabalha(c, h, ctl) {
  await leCaixa(c); c = pegaConexao(c.id); const st = c.imap_estado; if (st.erro) throw new Falha(st.erro); const cfg = JSON.stringify(c.config);
  const vale = () => { const a = um('SELECT config FROM conexoes WHERE id=?', c.id); if (!a || a.config !== cfg) throw new Falha('A conta mudou no meio. Comece de novo.'); };
  // Uma ligação para cada pasta: assim dá para seguir a ordem em que tudo aconteceu e montar a conversa certa.
  const ent = clienteImap(c); const sai = clienteImap(c); const lixo = clienteImap(c);
  try {
    await ent.connect(); const desde = h.dias ? new Date(Date.now() - h.dias * 864e5) : null;
    await ent.mailboxOpen('INBOX', { readOnly: true }); const nova = ent.mailbox.uidNext - 1; const a = await indice(ent, desde, st.validade === String(ent.mailbox.uidValidity) && st.ultimo !== undefined ? st.ultimo : nova, ctl);
    await sai.connect(); const cx = await achaCaixa(sai, 'enviados'); let b = []; if (cx) { await sai.mailboxOpen(cx, { readOnly: true }); b = await indice(sai, desde, Infinity, ctl); } else h.enviados = false;
    const cs = await achaCaixa(ent, 'spam'); let e = []; if (cs && !ctl.fim) { await lixo.connect(); await lixo.mailboxOpen(cs, { readOnly: true }); e = await indice(lixo, new Date(Date.now() - RECENTE), Infinity, ctl); }
    const eu = meus(c); const falei = new Set(b.flatMap((m) => m.para)); const l = [];
    for (const m of a) { if (eu.has(m.de)) h.puladas++; else { if (m.robo) h.promocoes++; l.push({ ...m, i: ent, direcao: 'entrada', cria: !m.robo && h.quem !== 'ninguem' && (h.quem === 'todos' || !cx || falei.has(m.de)) }); } }
    for (const m of e) { h.spam++; l.push({ ...m, i: lixo, direcao: 'entrada', spam: true, cria: false }); }
    for (const m of b) if (m.para.some((x) => !eu.has(x) && !ROBO.test(x))) l.push({ ...m, robo: false, i: sai, direcao: 'saida', cria: h.quem !== 'ninguem' }); else h.puladas++;
    l.sort((x, y) => x.t - y.t); h.total = l.length; guardaAjuste(chave(c.id), h); const antes = um("SELECT count(*) n FROM contatos WHERE origem='historico'").n; let gravou = Date.now();
    for (const m of l) {
      if (ctl.fim) break; vale();
      if (m.mid && jaTem(m.mid, m.direcao, c.id)) h.repetidas++;
      else if (m.tam > MAX_MENSAGEM) h.puladas++;
      else {
        if (h.feitos % 50 === 0) { const f = fs.statfsSync(PASTA); if (f.bavail * f.bsize < 1024 ** 3) throw new Falha('Parei: sobrou menos de 1 GB livre no disco.'); }
        const x = await m.i.fetchOne(String(m.uid), { source: true }, { uid: true }); if (ctl.fim) break; vale();
        let r = 'ignorada'; if (x?.source) try { r = await guardaAntiga(x.source, { c, direcao: m.direcao, chegou: m.chegou, cria: m.cria, robo: m.robo, spam: m.spam }); } catch (e) { console.error('[antigos]', e.message); }
        h[{ guardada: 'guardadas', repetida: 'repetidas' }[r] || 'puladas']++;
      }
      h.feitos++; if (Date.now() - gravou > 700) { h.clientes = um("SELECT count(*) n FROM contatos WHERE origem='historico'").n - antes; guardaAjuste(chave(c.id), h); gravou = Date.now(); }
    }
    h.clientes = um("SELECT count(*) n FROM contatos WHERE origem='historico'").n - antes;
  } finally { ent.close(); sai.close(); lixo.close(); }
}
/** O programa caiu ou foi desligado no meio: mostra que parou, e dá para continuar. */
export function recuperaAntigos() { for (const r of todos("SELECT chave,valor FROM ajustes WHERE chave LIKE 'historico\\_%' ESCAPE '\\'")) { const h = JSON.parse(r.valor); if (h.estado === 'lendo') guardaAjuste(r.chave, { ...h, estado: 'parado' }); } }
