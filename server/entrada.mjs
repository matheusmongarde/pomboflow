// Tudo que chega: servidor SMTP próprio, leitura IMAP e avisos de "não consegui entregar".
import { entende } from './cerebro.mjs';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { simpleParser } from 'mailparser';
import { SMTPServer } from 'smtp-server';
import { authenticate } from 'mailauth';
import { PASTA, um, todos, roda, novoId, agora, daqui, json, linha, texto, tudoOuNada } from './db.mjs';
import { listaConexoes, clienteImap, erroLegivel } from './conexoes.mjs';
import { servidor } from './dominios.mjs';
import { criaContato, porEmail, pegaContato, descadastra, anota } from './contatos.mjs';
import { guardaAnexo, contatoDoToken } from './mensagens.mjs';
import { htmlParaTexto } from './modelos.mjs';
import { emite } from './eventos.mjs';
import { ehPublico } from './rede.mjs';
import { lePasta } from './historico.mjs';
import { destino, foiApagada, novaConversa } from './caixa.mjs';
import { confereAnexo } from './protecao.mjs';
import { grupoPara, inscricaoDe, releCabecalhos } from './inscricoes.mjs';

export const MAX_MENSAGEM = 25 * 1024 * 1024;
export const ids = (t) => [...String(Array.isArray(t) ? t.join(' ') : t || '').slice(0, 20000).matchAll(/<[^<>\s]{1,300}>/g)].map((m) => m[0]);

/** Aviso de devolução (DSN). Só vale se citar o Message-ID de algo que saiu daqui para aquele endereço. */
function devolucao(p, bruta) {
  const ct = p.headers.get('content-type'); const t = bruta.subarray(0, 300000).toString('latin1');
  if (ct?.value !== 'multipart/report' && !/content-type:\s*message\/delivery-status/i.test(t)) return false;
  let achou = 0; const mids = [...ids(p.references), ...ids(p.inReplyTo), ...[...t.matchAll(/^(?:X-)?(?:Original-)?Message-ID:[ \t]{0,20}(?:\r?\n[ \t]{1,20})?(<[^<>\s]{1,300}>)/gim)].map((m) => m[1])];
  const blocos = t.split(/\r?\n\r?\n/).filter((b) => /^Final-Recipient:/im.test(b));
  for (const b of blocos) {
    const campo = (n) => { const i = b.search(new RegExp(`^${n}:`, 'im')); return i < 0 ? '' : b.slice(i + n.length + 1, i + 2000).split(/\r?\n(?![ \t])/)[0].replace(/\s+/g, ' ').trim(); }; // corta antes de procurar: espaço repetido de propósito não trava
    const quem = /^[^\s<>;@]{1,64}@[^\s<>;]{1,255}$/.exec(campo('Final-Recipient').split(';').at(-1).trim().replace(/^<|>$/g, ''))?.[0].toLowerCase(); const acao = campo('Action').toLowerCase(); const st = /^\d\.\d{1,3}\.\d{1,3}/.exec(campo('Status'))?.[0] || '';
    if (!quem || acao !== 'failed') continue;
    const diag = linha(campo('Diagnostic-Code').replace(/^smtp; ?/i, ''), 300);
    for (const mid of new Set(mids)) {
      const e = um("SELECT e.id,e.mensagem_id FROM entregas e JOIN mensagens m ON m.id=e.mensagem_id WHERE m.message_id=? AND m.direcao='saida' AND e.destinatario=? AND e.estado IN ('entregue','enviado','incerto')", mid, quem);
      if (!e) continue;
      roda("UPDATE entregas SET estado='voltou', detalhe=?, concluida_em=? WHERE id=?", diag || `Devolvido pelo destino (${st})`, agora(), e.id); achou++;
      if (/^5\.1\.(1|10)$/.test(st) && um('SELECT count(*) n FROM entregas WHERE mensagem_id=?', e.mensagem_id).n === 1) /* com mais gente no e-mail, um deles poderia forjar o aviso contra outro */ bloqueia(quem, 'este endereço não existe');
      emite('entrega_mudou', { entrega_id: e.id, estado: 'voltou' });
    }
  }
  return achou > 0;
}
export function bloqueia(e, motivo) { roda('INSERT OR IGNORE INTO bloqueios VALUES (?,?,?)', e, motivo, agora()); const c = porEmail(e); if (c) anota(c.id, 'bloqueio', `Não envio mais: ${motivo}`); }

export async function processaEntrada(bruta, { conexao_id, remetente_id = null, autenticacao = {}, simulada = false, spam = false, interna = false }) {
  // As conversões de HTML do mailparser ficam desligadas: elas travam com HTML aninhado de propósito.
  const p = await simpleParser(bruta, { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true, skipTextLinks: true, maxHtmlLengthToParse: 1e6 });
  if (devolucao(p, bruta)) return { tipo: 'devolucao' };
  const de = p.from?.value?.[0]; const endereco = String(de?.address || '').trim().toLowerCase(); if (!/^[^\s@<>]+@[^\s@<>]+$/.test(endereco)) return { tipo: 'ignorada' };
  if (!simulada && !interna && um('SELECT id FROM remetentes WHERE email=? AND conexao_id=?', endereco, conexao_id)) return { tipo: 'propria' };
  const mid = ids(p.messageId)[0] || `<${crypto.createHash('sha256').update(bruta).digest('hex').slice(0, 40)}@sem-id>`;
  // No servidor próprio cada endereço tem a caixa dele: o e-mail que veio para dois entra nas duas, e só a primeira aciona fluxos, resposta automática e Piloto.
  const propria = Boolean(remetente_id && um("SELECT 1 x FROM conexoes WHERE id=? AND tipo='proprio'", conexao_id)); const jaVeio = (rem) => um(`SELECT id FROM mensagens WHERE message_id=? AND direcao='entrada' AND conexao_id=?${rem ? ' AND remetente_id=?' : ''}`, mid, conexao_id, ...(rem ? [rem] : []));
  if (jaVeio(propria ? remetente_id : '') || foiApagada(mid, 'entrada', conexao_id)) return { tipo: 'repetida' };
  const cab = (n) => String(p.headers.get(n)?.value ?? p.headers.get(n) ?? '').toLowerCase();
  const robo = (cab('auto-submitted') && cab('auto-submitted') !== 'no') || ['bulk', 'list', 'junk', 'auto_reply'].includes(cab('precedence')) || p.headers.has('list') || p.headers.has('list-id') || /^(mailer-daemon|postmaster|no-?reply)@/.test(endereco);
  const assunto = linha(p.subject, 600) || '(sem assunto)';
  const sair = /SAIR\s+(cto_[a-f0-9]{18}\.[\w-]{27})/i.exec(assunto); const quemSai = sair && contatoDoToken(sair[1]);
  if (quemSai) { descadastra(quemSai.id); return { tipo: 'saiu' }; }
  const html = String(p.html || '').slice(0, 1e6); const corpo = texto(p.text || htmlParaTexto(html), 500000);
  spam ||= cab('x-spam-flag') === 'yes' || /^yes/.test(cab('x-spam-status')) || (autenticacao.dmarc === 'fail' && !autenticacao.provedor); const arquivos = [];
  for (const x of (p.attachments || []).slice(0, 30)) if (x.content?.length && x.content.length <= 20 * 1024 * 1024) arquivos.push({ nome: x.filename || 'arquivo', tipo: x.contentType, conteudo: x.content, cid: x.cid || '', uso: x.related ? 'embutido' : 'anexo', risco: await confereAnexo(x.filename, x.content) });
  const inscricao = inscricaoDe(p.headerLines, html, Boolean(robo)); const grupo = grupoPara(endereco, assunto, inscricao); const bloqueado = um('SELECT 1 x FROM regras WHERE email=? AND bloqueado=1', endereco);
  const refs = [...ids(p.inReplyTo), ...ids(p.references).reverse()]; const r = {};
  tudoOuNada(() => {
    const copia = propria && Boolean(jaVeio('')); let c = porEmail(endereco); const com = { com_nome: linha(de.name, 120), com_email: endereco, conexao_id };
    let v = null;
    for (const x of refs) {
      const m = um('SELECT id,conversa_id,contato_id,remetente_id,assunto FROM mensagens WHERE message_id=? ORDER BY remetente_id IS ? DESC, criada_em LIMIT 1', x, propria ? remetente_id : '-'); if (!m || (propria && m.remetente_id && m.remetente_id !== remetente_id)) continue; // conversa de outro endereço não se mistura
      if (m.conversa_id) { v = um('SELECT * FROM conversas WHERE id=?', m.conversa_id); if (v && v.com_email !== endereco && !(c && v.contato_id === c.id)) v = null; } // resposta de outra pessoa abre a conversa dela
      else if (c && m.contato_id === c.id) { v = novaConversa({ ...com, contato_id: c.id, remetente_id: m.remetente_id, assunto: m.assunto }); roda('UPDATE mensagens SET conversa_id=? WHERE id=?', v.id, m.id); }
      if (v) break;
    }
    const pasta = destino({ endereco, robo, spam, temFio: Boolean(v && um("SELECT 1 x FROM mensagens WHERE conversa_id=? AND direcao='saida' AND origem<>'aviso' LIMIT 1", v.id)), contato: c });
    if (!c && pasta === 'entrada' && !robo && !interna) c = criaContato({ nome: linha(de.name, 120) || endereco.split('@')[0], email: endereco }, 'entrada'); // newsletter e spam não viram cliente
    if (!v) v = novaConversa({ ...com, contato_id: c?.id, remetente_id, assunto, direcao: 'entrada', pasta, grupo }); else if (v.pasta === 'lixeira' || v.pasta !== pasta) roda("UPDATE conversas SET pasta=?, grupo=?, pasta_antes='', lixeira_em=NULL WHERE id=?", pasta, pasta === 'promocoes' ? grupo : '', v.id);
    const id = novoId('msg'); const pessoas = (x) => JSON.stringify((Array.isArray(x) ? x : x ? [x] : []).flatMap((y) => y.value || []).slice(0, 100).map((y) => ({ nome: linha(y.name, 120), email: linha(y.address, 254) })));
    roda(`INSERT INTO mensagens (id,direcao,conversa_id,contato_id,remetente_id,conexao_id,de,de_nome,para,cc,responder_a,assunto,html,texto,message_id,in_reply_to,refs,origem,autenticacao,criada_em,inscricao) VALUES (?,'entrada',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'entrada',?,?,?)`,
      id, v.id, c?.id || null, remetente_id, conexao_id, endereco, linha(de.name, 120), pessoas(p.to), pessoas(p.cc), linha(p.replyTo?.value?.[0]?.address, 254), assunto, html, corpo, mid, ids(p.inReplyTo)[0] || '', ids(p.references).slice(-15).join(' '), JSON.stringify({ ...autenticacao, robo, ...(spam && pasta === 'entrada' ? { veio_spam: true } : {}) }), agora(), inscricao);
    for (const x of arquivos) guardaAnexo({ ...x, mensagem_id: id });
    roda("UPDATE conversas SET ultima_em=?, ultima_direcao='entrada', nao_lidas=nao_lidas+?, estado='aberta', adiada_ate=NULL WHERE id=?", agora(), bloqueado ? 0 : 1, v.id);
    if (c && pasta === 'entrada') { anota(c.id, 'recebido', `Respondeu: ${assunto}`);
      // A pessoa respondeu antes: o "conseguiu ver?" que estava programado espera você conferir.
      if (!robo) roda("UPDATE entregas SET estado='pausado', detalhe='O cliente respondeu antes. Confira se ainda faz sentido mandar.' WHERE estado='programado' AND mensagem_id IN (SELECT id FROM mensagens WHERE contato_id=? AND origem='painel' AND campanha_id IS NULL AND automacao_id IS NULL)", c.id); }
    Object.assign(r, { tipo: 'recebida', mensagem_id: id, conversa_id: v.id, contato_id: pasta === 'entrada' && !copia && !interna ? c?.id : null, pasta, quieta: copia || interna });
  });
  if (r.contato_id) {
    let intencoes = []; if (!robo && autenticacao.dmarc !== 'fail') try { intencoes = entende({ ...r, assunto, corpo }); } catch (e) { console.error('[cérebro]', e.message); } // perceber é um extra: se falhar, o e-mail entra igual
    emite('email_recebido', { contato: pegaContato(r.contato_id), mensagem_id: r.mensagem_id, conversa_id: r.conversa_id, assunto, corpo, intencoes, robo, suspeita: autenticacao.dmarc === 'fail' });
  }
  if (!r.quieta) emite('chegou', { conversa_id: r.conversa_id, mensagem_id: r.mensagem_id, pasta: r.pasta, endereco, assunto, corpo, robo: Boolean(robo), inscricao: Boolean(inscricao), suspeita: spam || autenticacao.dmarc === 'fail', enviado_em: p.date ? p.date.getTime() : 0 });
  emite('caixa_mudou', { conversa_id: r.conversa_id }); return r;
}

// ── Porta de entrada do servidor próprio ──
const L = { conexoes: 100, porOrigem: 10, novasPorMinuto: 60, desconhecidos: 10, mensagensHora: 200, livre: 1024 ** 3, memoria: 100 * 1024 * 1024 }; let chegando = 0; // tudo que está entrando ao mesmo tempo cabe em 100 MB
let porta = null; let estadoPorta = { ligada: false, erro: '' };
export const portaEntrada = () => estadoPorta;
const erroSmtp = (c, m) => Object.assign(new Error(m), { responseCode: c });
export async function desligaPorta() { const p = porta; porta = null; estadoPorta = { ligada: false, erro: '' }; if (p) await new Promise((ok) => p.close(ok)); }
export async function ligaPorta({ host = process.env.SMTP_HOST || '0.0.0.0' } = {}) {
  await desligaPorta(); const s = servidor(); if (!s.receber) return estadoPorta;
  const abertas = new Map(); const ritmo = new Map(); let total = 0;
  const conta = (k, max, ms) => { const t = Date.now(); let b = ritmo.get(k); if (!b || b.fim < t) { b = { n: 0, fim: t + ms }; ritmo.set(k, b); } if (ritmo.size > 20000) for (const [x, y] of ritmo) if (y.fim < t) ritmo.delete(x); return ++b.n <= max; };
  let tls = {}; let aviso = ''; const temTls = s.certificado && s.chave;
  if (temTls) try { tls = { cert: fs.readFileSync(s.certificado), key: fs.readFileSync(s.chave) }; } catch { aviso = 'Não consegui ler o certificado. Recebendo sem criptografia.'; }
  const srv = new SMTPServer({
    ...tls, name: s.host, banner: 'pronto', disabledCommands: tls.cert ? ['AUTH'] : ['AUTH', 'STARTTLS'], authOptional: true, size: MAX_MENSAGEM, disableReverseLookup: true, socketTimeout: 60000, closeTimeout: 2000, maxClients: L.conexoes, logger: false,
    onConnect(ses, ok) {
      const ip = ses.remoteAddress; const n = abertas.get(ip) || 0;
      if (total >= L.conexoes || n >= L.porOrigem) return ok(erroSmtp(421, 'Muitas conexoes. Tente mais tarde.')); if (!conta(`c${ip}`, L.novasPorMinuto, 60e3)) return ok(erroSmtp(421, 'Devagar. Tente mais tarde.'));
      total++; abertas.set(ip, n + 1); ses.contada = true; ok();
    },
    onClose(ses) { ses.solta?.(); if (!ses.contada) return; total--; const n = abertas.get(ses.remoteAddress) - 1; if (n > 0) abertas.set(ses.remoteAddress, n); else abertas.delete(ses.remoteAddress); },
    onMailFrom(_e, ses, ok) { if (!conta(`m${ses.remoteAddress}`, L.mensagensHora, 36e5)) return ok(erroSmtp(451, 'Limite por hora. Tente mais tarde.')); try { const f = fs.statfsSync(PASTA); if (f.bavail * f.bsize < L.livre) return ok(erroSmtp(452, 'Sem espaco agora. Tente mais tarde.')); } catch {} ok(); },
    onRcptTo(e, ses, ok) {
      if (um("SELECT r.id FROM remetentes r JOIN conexoes c ON c.id=r.conexao_id WHERE r.email=? AND c.tipo='proprio'", String(e.address).toLowerCase())) return ses.envelope.rcptTo.length >= 50 ? ok(erroSmtp(452, 'Muitos destinatarios.')) : ok();
      ses.errados = (ses.errados || 0) + 1; ok(erroSmtp(ses.errados > L.desconhecidos ? 421 : 550, 'Este endereco nao existe aqui.'));
    },
    onData(fluxo, ses, ok) {
      const partes = []; let n = 0; let cheio = false; let meu = 0; const solta = () => { chegando -= meu; meu = 0; }; ses.solta = solta;
      fluxo.on('data', (b) => { n += b.length; if (cheio || n > MAX_MENSAGEM) return; if (chegando + b.length > L.memoria) { cheio = true; partes.length = 0; return solta(); } chegando += b.length; meu += b.length; partes.push(b); });
      fluxo.on('end', async () => {
        if (fluxo.sizeExceeded || n > MAX_MENSAGEM) { solta(); return ok(erroSmtp(552, 'Mensagem grande demais.')); } if (cheio) return ok(erroSmtp(452, 'Muita coisa chegando. Tente mais tarde.'));
        try {
          const bruta = Buffer.concat(partes); const para = ses.envelope.rcptTo.map((x) => x.address.toLowerCase()); let aut = {};
          if (ehPublico(ses.remoteAddress)) try { const a = await authenticate(bruta, { ip: ses.remoteAddress, helo: ses.hostNameAppearsAs, sender: ses.envelope.mailFrom?.address || '', mta: s.host, disableArc: true, disableBimi: true }); aut = { spf: a.spf?.status?.result, dkim: a.dkim?.results?.some((x) => x.status?.result === 'pass') ? 'pass' : a.dkim?.results?.[0]?.status?.result, dmarc: a.dmarc?.status?.result, enviado_por: linha(a.spf?.domain, 200), assinado_por: linha(a.dkim?.results?.find((x) => x.status?.result === 'pass')?.signingDomain, 200), tls: Boolean(ses.secure) }; } catch {}
          for (const x of new Set(para)) { // se cair no meio, quem mandou tenta de novo e as caixas que já receberam são puladas
            const rem = um('SELECT id,conexao_id FROM remetentes WHERE email=?', x); if (!rem) continue; const r = await processaEntrada(bruta, { conexao_id: rem.conexao_id, remetente_id: rem.id, autenticacao: aut }); if (!['recebida', 'repetida'].includes(r.tipo)) break;
          }
          ok(null, 'Recebido');
        } catch (e) { console.error('[entrada]', e.message); ok(erroSmtp(451, 'Falha temporaria.')); } finally { solta(); }
      });
    },
  });
  srv.on('error', (e) => { if (!['ECONNRESET', 'EPIPE'].includes(e.code)) console.error('[porta de entrada]', e.message); });
  try { await new Promise((ok, ruim) => { srv.server.once('error', ruim); srv.listen(s.porta, host, ok); }); porta = srv; estadoPorta = { ligada: true, porta: srv.server.address().port, tls: Boolean(tls.cert), erro: aviso }; }
  catch (e) { estadoPorta = { ligada: false, erro: e.code === 'EADDRINUSE' ? `A porta ${s.porta} já está em uso.` : e.code === 'EACCES' ? `Sem permissão para abrir a porta ${s.porta}. Use 2525 e redirecione a 25 para ela.` : e.message }; }
  return estadoPorta;
}
/** Relê o certificado quando ele é renovado. */
let certEm = 0;
export async function vigiaCertificado() { const s = servidor(); if (!porta || !s.certificado) return; try { const m = fs.statSync(s.certificado).mtimeMs; if (certEm && m !== certEm) porta.updateSecureContext({ cert: fs.readFileSync(s.certificado), key: fs.readFileSync(s.chave) }); certEm = m; } catch {} }

// ── Caixa de entrada por IMAP: só lê, não marca nem apaga nada lá ──
const lendo = new Map();
/** Se já tem uma leitura desta conta andando, espera ela e lê de novo a partir de onde parou: responder "0 novos" na hora seria mentira. */
export async function leCaixa(c) {
  while (lendo.has(c.id)) await lendo.get(c.id);
  const p = leAgora(c); lendo.set(c.id, p.catch(() => {})); try { return await p; } finally { lendo.delete(c.id); }
}
/** O provedor já conferiu quem mandou e anotou no topo. Só o primeiro vale: os de baixo podem ter vindo de quem enviou. Usado apenas para desconfiar, nunca para confiar. */
function doProvedor(b) { const c = b.subarray(0, 100000).toString('latin1').split(/\r?\n\r?\n/, 1)[0].split(/\r?\n(?![ \t])/).find((l) => /^authentication-results:/i.test(l)); return c && /[;\s]dmarc=fail\b/i.test(c) ? { dmarc: 'fail', provedor: true } : {}; }
/** Quem enviou e quem assinou, do jeito que o provedor conferiu. Só para mostrar, e só se o carimbo tem o nome dele: qualquer um escreve um carimbo falso. */
export function selosDe(b, host) {
  const l = b.subarray(0, 100000).toString('latin1').split(/\r?\n\r?\n/, 1)[0].split(/\r?\n(?![ \t])/).map((x) => x.replace(/\s+/g, ' ').slice(0, 4000)); const c = l.find((x) => /^authentication-results:/i.test(x)); if (!c) return {}; const quem = /^authentication-results: ?([a-z0-9.-]+)/i.exec(c)?.[1]?.toLowerCase() || ''; const h = String(host || '').toLowerCase(); const base = h.split('.').slice(-2).join('.'); if (!(quem && (quem === base || quem.endsWith(`.${base}`) || (/(^|\.)gmail\.com$/.test(h) && quem === 'mx.google.com')))) return {};
  const dom = (x) => String(x || '').split('@').pop().toLowerCase().slice(0, 200); const r = { enviado_por: / spf=pass\b/i.test(c) ? dom(/smtp\.mailfrom="?([^\s;"]+)/i.exec(c)?.[1]) : '', assinado_por: / dkim=pass\b/i.test(c) ? dom(/ dkim=pass\b[^;]{0,300}?header\.[di]=([^\s;]+)/i.exec(c)?.[1]) : '' }; const rec = l.find((x) => /^received: from/i.test(x)); if (rec && / with E?SMTPS/i.test(rec)) r.tls = true; return r;
}
/** Um e-mail que derrube a leitura não pode prender a caixa para sempre: na terceira vez entra só o cabeçalho, com aviso. */
export function comCuidado(st, salva, k, uid, bruta) {
  const t = st.tentando; const n = t?.k === k && t.uid === uid ? t.n + 1 : 1; salva({ tentando: { k, uid, n } }); if (n < 3) return bruta; console.error(`[${k}] e-mail ${uid} falhou ${n - 1} vezes: entrou só o cabeçalho`);
  const cab = bruta.subarray(0, 60000).toString('latin1').split(/\r?\n\r?\n/, 1)[0].split(/\r?\n(?![ \t])/).filter((l) => /^(from|to|cc|subject|date|message-id|in-reply-to|references):/i.test(l)).map((l) => l.slice(0, 2000));
  return Buffer.from(`${cab.join('\r\n')}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nNão consegui abrir este e-mail com segurança. O original continua na caixa do seu provedor.`, 'utf8');
}
async function leAgora(c) {
  const guardado = um('SELECT imap_estado FROM conexoes WHERE id=?', c.id); if (!guardado) return 0; c = { ...c, imap_estado: JSON.parse(guardado.imap_estado || '{}') }; const i = clienteImap(c); let n = 0; let st = c.imap_estado;
  const cfg = JSON.stringify(c.config); // se a pessoa mudou a conexão no meio, este resultado já não vale
  const salva = (x) => { if (um('SELECT config FROM conexoes WHERE id=?', c.id)?.config !== cfg) return; st = { ...st, ...x }; roda('UPDATE conexoes SET imap_estado=? WHERE id=?', JSON.stringify(st), c.id); };
  try {
    await i.connect(); const trava = await i.getMailboxLock('INBOX', { readOnly: true });
    try {
      const val = String(i.mailbox.uidValidity); const prox = i.mailbox.uidNext;
      if (st.validade !== val) salva({ validade: val, ultimo: prox - 1, erro: '', lida_em: agora() }); // começa de agora: não puxa o histórico da caixa
      else if (prox - 1 > st.ultimo) {
        const novos = []; for await (const m of i.fetch(`${st.ultimo + 1}:*`, { uid: true, size: true }, { uid: true })) if (m.uid > st.ultimo) novos.push(m);
        novos.sort((a, b) => a.uid - b.uid);
        for (const m of novos.slice(0, 100)) {
          if (m.size <= MAX_MENSAGEM) { const x = await i.fetchOne(String(m.uid), { source: true, envelope: true }, { uid: true }); if (x?.source) { const alvo = [...(x.envelope?.to || []), ...(x.envelope?.cc || [])].map((y) => String(y.address || '').toLowerCase()); const rem = todos('SELECT id,email FROM remetentes WHERE conexao_id=? ORDER BY padrao DESC, criado_em', c.id); const r = await processaEntrada(comCuidado(st, salva, 'entrada', m.uid, x.source), { conexao_id: c.id, remetente_id: (rem.find((y) => alvo.includes(y.email)) || rem[0])?.id || null, autenticacao: { ...selosDe(x.source, c.config.imap?.host), ...doProvedor(x.source) } }); if (r.tipo === 'recebida') n++; } }
          salva({ ultimo: m.uid });
        }
        salva({ erro: '', lida_em: agora() });
      } else salva({ erro: '', lida_em: agora() });
      if (!st.inscricoes) { try { await releCabecalhos(i, c.id); } catch (e) { console.error('[inscrições]', e.message); } salva({ inscricoes: 1 }); }
    } finally { trava.release(); }
    for (const q of ['enviados', 'spam']) try { await lePasta(i, c, q, { ...st }, salva); } catch (e) { console.error(`[${q}]`, e.message); }
    await i.logout();
  } catch (e) { i.close(); salva({ erro: erroLegivel(e) }); }
  return n;
}
let proximaLeitura = 0;
export function leCaixas(forca = false) { if (!forca && Date.now() < proximaLeitura) return Promise.resolve([]); proximaLeitura = Date.now() + 60e3; return Promise.all(listaConexoes().filter((c) => c.ativa && c.tipo === 'smtp' && c.config.imap && (forca || !lendo.has(c.id))).map(leCaixa)); }
