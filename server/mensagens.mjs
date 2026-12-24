// Criar, agendar, cancelar e reenviar. Uma mensagem tem uma entrega por destinatário.
import { assinaturaDe, poeAssinatura } from './assinatura.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ANEXOS, um, todos, roda, novoId, agora, json, linha, endereco, Falha, naoAchei, tudoOuNada, ajuste } from './db.mjs';
import { assina, confere } from './cofre.mjs';
import { emite } from './eventos.mjs';
import { remetentePadrao, pegaRemetente } from './conexoes.mjs';
import { PASTAS, novaConversa, notasDe, IMPORTANTE, PORQUE } from './caixa.mjs';
import { resumoRastro } from './rastro.mjs';
import { leitura } from './leitura.mjs';
import { pegaSugestao, tiraSugestao, entendeSaida } from './cerebro.mjs';
import { criaContato, porEmail, pegaContato, anota } from './contatos.mjs';
import { pegaModelo, htmlDe, troca, trocaAssunto, variaveis, htmlParaTexto, textoParaHtml, esc } from './modelos.mjs';

export const NA_FILA = ['programado', 'pausado', 'fila'];
export const MAX_ANEXOS = 20 * 1024 * 1024;

// ── Anexos ──
export function guardaAnexo({ nome, tipo, conteudo, uso = 'anexo', cid = '', mensagem_id = null, risco = {} }) {
  if (!conteudo?.length) throw new Falha('O arquivo está vazio.'); if (conteudo.length > MAX_ANEXOS) throw new Falha('O arquivo passa de 20 MB.', 413);
  const id = novoId('anx'); fs.writeFileSync(path.join(ANEXOS, id), conteudo, { mode: 0o600 });
  const n = linha(nome, 180).replace(/[\\/]/g, '_') || 'arquivo';
  roda('INSERT INTO anexos (id,mensagem_id,nome,tipo,tamanho,cid,uso,criado_em,nivel,motivo) VALUES (?,?,?,?,?,?,?,?,?,?)', id, mensagem_id, n, /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(tipo || '') ? tipo.toLowerCase() : 'application/octet-stream', conteudo.length, linha(cid, 200), uso, agora(), risco.nivel || '', risco.motivo || '');
  return um('SELECT id,nome,tipo,tamanho FROM anexos WHERE id=?', id);
}
export function pegaAnexo(id) { const a = um('SELECT * FROM anexos WHERE id=?', id); if (!a || !fs.existsSync(path.join(ANEXOS, a.id))) throw naoAchei('Arquivo'); return { ...a, caminho: path.join(ANEXOS, a.id) }; }
/** Monta o encaminhamento: texto citado e cópia dos anexos, menos os perigosos. */
export function encaminha(id) {
  const m = pegaMensagem(id); const p = (l) => l.map((x) => (x.nome ? `${x.nome} <${x.email}>` : x.email)).join(', '); const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: ajuste('fuso', 'America/Sao_Paulo'), dateStyle: 'medium', timeStyle: 'short' }).format(new Date(m.criada_em)); const anexos = [];
  for (const a of todos("SELECT id,nome,tipo FROM anexos WHERE mensagem_id=? AND uso='anexo' AND nivel<>'perigo'", id)) try { anexos.push(guardaAnexo({ nome: a.nome, tipo: a.tipo, conteudo: fs.readFileSync(path.join(ANEXOS, a.id)) })); } catch { /* o arquivo sumiu do disco */ }
  return { assunto: /^(fwd?|enc):/i.test(m.assunto) ? m.assunto : `Enc: ${m.assunto}`, texto: `\n\n---------- Mensagem encaminhada ----------\nDe: ${p([{ nome: m.de_nome, email: m.de }])}\nData: ${quando}\nAssunto: ${m.assunto}\nPara: ${p(m.para)}\n\n${m.texto || htmlParaTexto(m.html)}`, anexos };
}
export function varreAnexos() { // sobras de rascunho com mais de um dia e arquivos sem dono no banco
  roda("DELETE FROM anexos WHERE mensagem_id IS NULL AND uso='anexo' AND criado_em<? AND id NOT IN (SELECT json_extract(j.value,'$.id') FROM rascunhos r, json_each(r.dados,'$.anexos') j)", new Date(Date.now() - 864e5).toISOString());
  const tem = new Set(todos('SELECT id FROM anexos').map((a) => a.id));
  for (const f of fs.readdirSync(ANEXOS)) if (!tem.has(f) && Date.now() - fs.statSync(path.join(ANEXOS, f)).mtimeMs > 36e5) fs.rmSync(path.join(ANEXOS, f), { force: true });
}

// ── Sair da lista ──
export const tokenSair = (contatoId) => `${contatoId}.${assina(`sair:${contatoId}`)}`;
export function contatoDoToken(t) { const [id, s] = String(t || '').split('.'); return id && s && confere(`sair:${id}`, s) ? um('SELECT id,nome,email,situacao FROM contatos WHERE id=?', id) : null; }
function linkSair(contato, de) {
  const base = String(ajuste('url_publica', '') || '').replace(/\/+$/, ''); const t = tokenSair(contato.id); const correio = `mailto:${de}?subject=${encodeURIComponent(`SAIR ${t}`)}`;
  return { url: base ? `${base}/sair/${t}` : correio, lista: base ? `<${base}/sair/${t}>, <${correio}>` : `<${correio}>`, umClique: Boolean(base) };
}

function quemManda(d) {
  if (d.remetente_id) { const r = pegaRemetente(d.remetente_id); return { ...r, remetente_id: r.id }; }
  if (!d.de) { const r = remetentePadrao(); return { ...r, remetente_id: r.id }; }
  const e = endereco(d.de, 'Remetente'); const r = um('SELECT * FROM remetentes WHERE email=?', e.email);
  if (r) return { ...r, remetente_id: r.id, nome: e.nome || r.nome };
  const dom = um('SELECT * FROM dominios WHERE dominio=?', e.email.split('@')[1]);
  if (dom) return { remetente_id: null, email: e.email, nome: e.nome, conexao_id: dom.conexao_id, assinatura: '' };
  throw new Falha(`O remetente ${e.email} não está cadastrado. Cadastre em Conexões.`, 403, 'invalid_from_address');
}
const lista = (v, c) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : String(v).split(/[,;]\s*(?![^<]*>)/).filter((x) => x.trim())).map((x) => endereco(x, c));

export function criaMensagem(d) {
  const de = quemManda(d); const con = um('SELECT * FROM conexoes WHERE id=?', de.conexao_id);
  if (con.tipo === 'proprio') { const dom = um('SELECT * FROM dominios WHERE dominio=?', de.email.split('@')[1]); if (!dom?.pronto) throw new Falha(`O DNS de ${de.email.split('@')[1]} ainda não está pronto. Abra Conexões e confira os registros.`, 403, 'domain_not_verified'); }
  const para = lista(d.para, 'Destinatário'); const cc = lista(d.cc, 'Cópia'); const cco = lista(d.cco, 'Cópia oculta');
  const todosDest = [...new Set([...para, ...cc, ...cco].map((x) => x.email))];
  if (!para.length) throw new Falha('Diga para quem vai o e-mail.'); if (todosDest.length > 50) throw new Falha('Até 50 destinatários por e-mail. Para mais gente, use um disparo.');
  let quando = null;
  if (d.agendada_para) { const t = Date.parse(d.agendada_para); if (!Number.isFinite(t)) throw new Falha('Data de envio inválida. Use o formato 2026-01-31T09:00:00-03:00.'); if (t > Date.now() + 366 * 864e5) throw new Falha('Programe para no máximo um ano à frente.'); if (t > Date.now() + 1000) quando = new Date(t).toISOString(); }

  // Um destinatário só: dá para personalizar e ligar ao contato.
  let contato = d.contato_id ? pegaContato(d.contato_id) : todosDest.length === 1 ? porEmail(para[0].email) : null;
  const modelo = d.modelo_id ? pegaModelo(d.modelo_id) : null; const pessoal = todosDest.length === 1;
  const vars = pessoal ? variaveis(contato || { nome: para[0].nome, email: para[0].email }, d.variaveis) : { ...d.variaveis };
  let assunto = linha(d.assunto || modelo?.assunto, 600); let html = String(d.html || '') || (modelo ? htmlDe(modelo, contato?.id || null) : ''); let texto = String(d.texto || '');
  const usaVars = modelo || d.personalizar; if (usaVars) { assunto = trocaAssunto(assunto, vars); html = troca(html, vars, true); texto = troca(texto, vars); }
  if (!html && !texto.trim()) throw new Falha('O e-mail está sem conteúdo.'); if (html.length + texto.length > 2e6) throw new Falha('O conteúdo passa de 2 MB.', 413);
  if (!assunto) throw new Falha('Escreva o assunto.');
  if (!html) html = textoParaHtml(texto);
  const ass = d.assinar ? assinaturaDe(de, Boolean(d.conversa_id)) : null; if (ass) { html = poeAssinatura(html, ass.html); if (texto) texto += `\n\n${ass.texto}`; }
  const cab = {}; const PROIB = /^(from|to|cc|bcc|subject|date|message-id|dkim-signature|content-.*|mime-version|return-path|received|sender|in-reply-to|references|reply-to)$/i;
  for (const [k, v] of Object.entries(d.cabecalhos || {})) { if (!/^[a-z0-9-]{1,60}$/i.test(k) || PROIB.test(k)) throw new Falha(`O cabeçalho "${linha(k, 60)}" não pode ser definido.`); cab[k] = linha(v, 900); }
  if (d.em_massa && contato) {
    const s = linkSair(contato, de.email); cab['List-Unsubscribe'] = s.lista; if (s.umClique) cab['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    if (!html.includes(esc(s.url))) { const r = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#6b717d;text-align:center;padding:4px 24px 20px"><a href="${esc(s.url)}" style="color:#6b717d;text-decoration:underline">Não quero mais receber</a></div>`; html = html.includes('<!--rodape-->') ? html.replace('<!--rodape-->', () => r) : /<\/body>/i.test(html) ? html.replace(/<\/body>/i, (m) => r + m) : html + r; }
    if (texto) texto += `\n\nNão quer mais receber? ${s.url}`;
  }
  const anexos = (d.anexos || []).slice(0, 20); let peso = 0; const aviso = d.origem === 'aviso';
  const id = novoId('msg'); const mid = `<${crypto.randomUUID()}@${de.email.split('@')[1]}>`;
  tudoOuNada(() => {
    if (!contato && pessoal && d.criar_contato) contato = criaContato({ nome: para[0].nome, email: para[0].email }, d.origem || 'painel');
    let conversa = d.conversa_id || null;
    const viva = Boolean(conversa || (d.abrir_conversa && contato)); // o que sai por API, fluxo ou teste aparece em Enviados sem virar conversa aberta
    if (!conversa && !aviso && !d.campanha_id && d.origem !== 'disparo') conversa = novaConversa({ contato_id: contato?.id, com_nome: contato?.nome || para[0].nome, com_email: contato?.email || para[0].email, remetente_id: de.remetente_id, conexao_id: con.id, assunto, estado: viva ? 'aberta' : 'fechada' }).id;
    roda(`INSERT INTO mensagens (id,direcao,conversa_id,contato_id,remetente_id,conexao_id,de,de_nome,para,cc,responder_a,assunto,html,texto,message_id,in_reply_to,refs,cabecalhos,origem,campanha_id,automacao_id,criada_em,agendada_para,variante,modelo_id)
      VALUES (?,'saida',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, conversa, contato?.id || null, de.remetente_id, con.id, de.email, de.nome, JSON.stringify(para), JSON.stringify(cc), d.responder_a ? lista(d.responder_a, 'Responder para').map((x) => x.email).join(', ') : '',
      assunto, html, texto, mid, d.in_reply_to || '', d.refs || '', JSON.stringify(cab), d.origem || 'painel', d.campanha_id || null, d.automacao_id || null, agora(), quando, d.variante || '', modelo?.id || null);
    for (const x of anexos) {
      let a; if (typeof x === 'string') { a = um('SELECT id,tamanho FROM anexos WHERE id=? AND mensagem_id IS NULL', x); if (!a) throw naoAchei('Anexo'); roda('UPDATE anexos SET mensagem_id=? WHERE id=?', id, x); } else a = guardaAnexo({ ...x, mensagem_id: id });
      peso += a.tamanho; if (peso > MAX_ANEXOS) throw new Falha('Os anexos somam mais de 20 MB.', 413);
    }
    for (const e of todosDest) {
      const bl = um('SELECT motivo FROM bloqueios WHERE email=?', e); const sim = con.tipo === 'teste' ? 1 : 0;
      roda('INSERT INTO entregas (id,mensagem_id,conexao_id,destinatario,estado,proxima_em,detalhe,simulada,concluida_em,criada_em) VALUES (?,?,?,?,?,?,?,?,?,?)', novoId('ent'), id, con.id, e, bl ? 'falhou' : quando ? 'programado' : 'fila', quando || agora(), bl ? `Não enviei: ${bl.motivo}` : '', sim, bl ? agora() : null, agora());
    }
    if (conversa && !aviso) roda("UPDATE conversas SET ultima_em=?, ultima_direcao='saida', nao_lidas=0, estado=? WHERE id=?", agora(), viva ? 'aberta' : 'fechada', conversa);
    if (contato && !d.campanha_id) anota(contato.id, 'email', `${quando ? 'E-mail programado' : aviso ? 'Resposta automática' : 'E-mail enviado'}: ${assunto}`);
  });
  if (aviso) return pegaMensagem(id); // só avisa que chegou: a conversa continua não lida e esperando você
  if (d.conversa_id) tiraSugestao(d.conversa_id);
  if (d.conversa_id) roda("UPDATE conversas SET pasta='entrada', pasta_antes='', lixeira_em=NULL WHERE id=? AND pasta<>'promocoes'", d.conversa_id);
  emite('email_criado', { mensagem_id: id }); return pegaMensagem(id);
}
const COLS = 'inscricao,id,direcao,conversa_id,contato_id,remetente_id,conexao_id,de,de_nome,para,cc,responder_a,assunto,html,texto,message_id,origem,campanha_id,automacao_id,autenticacao,criada_em,agendada_para';
export function pegaMensagem(id) {
  const m = um(`SELECT ${COLS} FROM mensagens WHERE id=?`, id); if (!m) throw naoAchei('E-mail');
  return { ...m, ...(m.direcao === 'saida' ? { rastro: resumoRastro(id) } : {}), para: json(m.para, []), cc: json(m.cc, []), inscricao: Boolean(m.inscricao), autenticacao: json(m.autenticacao, {}), entregas: todos('SELECT id,destinatario,estado,tentativas,proxima_em,detalhe,simulada,saiu_em,concluida_em FROM entregas WHERE mensagem_id=? ORDER BY criada_em', id), anexos: todos("SELECT id,nome,tipo,tamanho,cid,nivel,motivo FROM anexos WHERE mensagem_id=?", id) };
}

// ── Mexer na fila ──
export function mexeEntrega(id, acao, quando) {
  const e = um('SELECT * FROM entregas WHERE id=?', id); if (!e) throw naoAchei('Entrega');
  const troca = (estado, de, extra = '', ...a) => { if (!de.includes(e.estado) || !roda(`UPDATE entregas SET estado=?${extra} WHERE id=? AND estado=?`, estado, ...a, id, e.estado).changes) throw new Falha('Esse e-mail já mudou de situação. Atualize a tela.', 409); };
  if (acao === 'agora') troca('fila', ['programado', 'pausado', 'fila'], ', proxima_em=?', agora());
  else if (acao === 'pausar') troca('pausado', ['programado', 'fila']);
  else if (acao === 'cancelar') troca('cancelado', NA_FILA, ", concluida_em=?, detalhe='Cancelado por você'", agora());
  else if (acao === 'reenviar') { if (um('SELECT 1 x FROM bloqueios WHERE email=?', e.destinatario)) throw new Falha('Este endereço está bloqueado porque não existe. Corrija o e-mail do contato.', 409); troca('fila', ['falhou', 'voltou', 'incerto', 'cancelado'], ", proxima_em=?, tentativas=0, detalhe='', concluida_em=NULL", agora()); }
  else if (acao === 'programar') { const t = Date.parse(quando); if (!(t > Date.now())) throw new Falha('Escolha uma data no futuro.'); const iso = new Date(t).toISOString(); troca('programado', NA_FILA, ', proxima_em=?', iso); roda('UPDATE mensagens SET agendada_para=? WHERE id=?', iso, e.mensagem_id); }
  else throw new Falha('Ação desconhecida.');
  return um('SELECT * FROM entregas WHERE id=?', id);
}
export function mexeMensagem(id, acao, quando) { const m = pegaMensagem(id); const es = m.entregas.filter((e) => NA_FILA.includes(e.estado)); if (!es.length) throw new Falha('Este e-mail já saiu da fila.', 409); tudoOuNada(() => es.forEach((e) => mexeEntrega(e.id, acao, quando))); return pegaMensagem(id); }

const FILA = `SELECT e.*, m.assunto, m.de, m.origem, m.contato_id, m.campanha_id, m.agendada_para, c.nome contato, k.nome campanha, x.nome conexao FROM entregas e JOIN mensagens m ON m.id=e.mensagem_id JOIN conexoes x ON x.id=e.conexao_id LEFT JOIN contatos c ON c.id=m.contato_id LEFT JOIN campanhas k ON k.id=m.campanha_id`;
export const COLUNAS = {
  programado: "e.estado='programado'", pausado: "e.estado='pausado'", fila: "(e.estado='enviando' OR (e.estado='fila' AND e.tentativas=0))", tentando: "(e.estado='fila' AND e.tentativas>0)",
  // "enviado" = o provedor aceitou e daqui para frente é com ele. "entregue" = falei direto com o servidor do destino e ele aceitou.
  aceito: "e.estado='enviado'", destino: "e.estado='entregue'", rejeitado: "e.estado='falhou'", devolvido: "e.estado='voltou'", incerto: "e.estado='incerto'", cancelado: "e.estado='cancelado'" };
const FINAIS = ['aceito', 'destino', 'rejeitado', 'devolvido', 'incerto', 'cancelado'];
/** O cartão aberto: tudo o que aconteceu com esta entrega. */
export function pegaEntrega(id) {
  const e = um(`${FILA} WHERE e.id=?`, id); if (!e) throw naoAchei('Entrega'); const m = um("SELECT m.automacao_id,m.conversa_id,m.message_id,m.criada_em,a.nome automacao FROM mensagens m LEFT JOIN automacoes a ON a.id=m.automacao_id WHERE m.id=?", e.mensagem_id);
  return { ...e, ...m, criada_em: e.criada_em, conexao_tipo: um('SELECT tipo FROM conexoes WHERE id=?', e.conexao_id)?.tipo, historia: todos('SELECT t.em,t.estado,t.codigo,t.detalhe,x.nome conexao FROM tentativas t LEFT JOIN conexoes x ON x.id=t.conexao_id WHERE t.entrega_id=? ORDER BY t.em,t.id LIMIT 60', id), bloqueado: um('SELECT motivo FROM bloqueios WHERE email=?', e.destinatario)?.motivo || '' };
}
export function quadroFila({ busca = '', limite = 40 } = {}) {
  const b = `%${String(busca).slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`; const r = {};
  for (const [k, w] of Object.entries(COLUNAS)) {
    const f = busca ? " AND (e.destinatario LIKE ?1 ESCAPE '\\' OR m.assunto LIKE ?1 ESCAPE '\\' OR c.nome LIKE ?1 ESCAPE '\\')" : " AND ?1 IS NOT NULL"; const fim = FINAIS.includes(k);
    r[k] = { total: um(`SELECT count(*) n FROM entregas e JOIN mensagens m ON m.id=e.mensagem_id LEFT JOIN contatos c ON c.id=m.contato_id WHERE ${w}${f}`, b).n, itens: todos(`${FILA} WHERE ${w}${f} ORDER BY ${fim ? 'e.concluida_em DESC' : 'e.proxima_em'} LIMIT ?2`, b, Math.min(200, limite)) };
  }
  return r;
}
/** Quantos e-mails programados saem em cada um dos próximos 7 dias (hoje primeiro). */
export function semana() {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: ajuste('fuso', 'America/Sao_Paulo'), year: 'numeric', month: '2-digit', day: '2-digit' }); const mapa = new Map(Array.from({ length: 7 }, (_, i) => [f.format(Date.now() + i * 864e5), 0]));
  for (const r of todos("SELECT substr(proxima_em,1,16) q, count(*) n FROM entregas WHERE estado='programado' AND proxima_em<? GROUP BY q", new Date(Date.now() + 8 * 864e5).toISOString())) { const d = f.format(new Date(`${r.q}:00Z`)); if (mapa.has(d)) mapa.set(d, mapa.get(d) + r.n); }
  return [...mapa].map(([dia, n]) => ({ dia, n }));
}
// ── Conversas ──
/** Com `pagina` (a partir de 0) devolve também o total, para mostrar "1–50 de 271". */
export function listaConversas({ pagina, filtro = 'abertas', busca = '', limite = 200, conexao = '', marcador = '', responsavel = '', caixa = '' } = {}) {
  const w = marcador ? "v.pasta NOT IN ('spam','lixeira') AND EXISTS(SELECT 1 FROM conversa_marcadores k WHERE k.conversa_id=v.id AND k.marcador_id=?4)" : `${caixa ? PASTAS.abertas : PASTAS[filtro] || PASTAS.todas} AND ?4=''`; const b = `%${String(busca).slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`;
  const de = `FROM conversas v LEFT JOIN contatos c ON c.id=v.contato_id LEFT JOIN remetentes r ON r.id=v.remetente_id LEFT JOIN conexoes x ON x.id=v.conexao_id WHERE ${w} AND (?3='' OR v.conexao_id=?3 OR v.remetente_id=?3) AND (?5='' OR v.responsavel_id=?5) AND (?6='' OR v.caixa_id=?6)
    AND (?1='%%' OR c.nome LIKE ?1 ESCAPE '\\' OR v.com_nome LIKE ?1 ESCAPE '\\' OR v.com_email LIKE ?1 ESCAPE '\\' OR v.assunto LIKE ?1 ESCAPE '\\' OR EXISTS(SELECT 1 FROM mensagens m WHERE m.conversa_id=v.id AND m.texto LIKE ?1 ESCAPE '\\'))`;
  const lim = Math.min(5000, Math.max(1, Number(limite) || 200)); const p = Math.max(0, Math.floor(Number(pagina)) || 0); const val = [b, lim, String(conexao), String(marcador), String(responsavel), String(caixa)];
  const sai = !marcador && !caixa && filtro === 'enviados'; const MINHA = "m.direcao='saida' AND (m.agendada_para IS NULL OR m.agendada_para<=strftime('%Y-%m-%dT%H:%M:%fZ','now'))"; // em Enviados vale o que eu mandei, não a resposta que veio depois
  const quando = sai ? `(SELECT max(coalesce(m.agendada_para,m.criada_em)) FROM mensagens m WHERE m.conversa_id=v.id AND m.origem<>'aviso' AND ${MINHA})` : 'v.ultima_em';
  const l = todos(`SELECT v.*, ${quando} ultima_em, ${IMPORTANTE} e_importante, ${PORQUE} sinal, (SELECT nome FROM usuarios WHERE id=v.responsavel_id) responsavel, EXISTS(SELECT 1 FROM sugestoes g WHERE g.conversa_id=v.id) pronta, coalesce(c.nome, nullif(v.com_nome,''), v.com_email) contato, coalesce(c.email, v.com_email) email, c.empresa, r.email remetente, x.nome conta, (SELECT CASE WHEN m.texto<>'' THEN substr(m.texto,1,160) ELSE m.assunto END FROM mensagens m WHERE m.conversa_id=v.id AND m.origem<>'aviso'${sai ? ` AND ${MINHA}` : ''} ORDER BY m.criada_em DESC LIMIT 1) trecho,
    (SELECT group_concat(marcador_id) FROM conversa_marcadores WHERE conversa_id=v.id) marcadores, EXISTS(SELECT 1 FROM anexos a JOIN mensagens m ON m.id=a.mensagem_id WHERE m.conversa_id=v.id AND a.uso='anexo') tem_anexo
    ${de} ORDER BY ${quando} DESC, v.id LIMIT ?2 OFFSET ?7`, ...val, p * lim).map(({ sinal, ...v }) => ({ ...v, importante: v.importante, porque: v.e_importante ? json(sinal, []).find((x) => ['urgente', 'reclamacao', 'fechar'].includes(x)) || '' : '', marcadores: v.marcadores ? v.marcadores.split(',') : [], ...(pagina !== undefined && v.tem_anexo ? { anexos: todos("SELECT a.nome,a.tipo FROM anexos a JOIN mensagens m ON m.id=a.mensagem_id WHERE m.conversa_id=? AND a.uso='anexo' ORDER BY m.criada_em DESC LIMIT 4", v.id) } : {}) }));
  return pagina === undefined ? l : { itens: l, pagina: p, total: um(`SELECT count(*) n ${de} AND ?2=?2`, ...val).n };
}
export function pegaConversa(id) {
  const v = um('SELECT * FROM conversas WHERE id=?', id); if (!v) throw naoAchei('Conversa');
  return { ...v, notas: notasDe(id), sugestao: pegaSugestao(id) || null, leitura: leitura(id), contato: v.contato_id ? pegaContato(v.contato_id) : null, marcadores: todos('SELECT marcador_id id FROM conversa_marcadores WHERE conversa_id=?', id).map((x) => x.id), mensagens: todos('SELECT id FROM (SELECT id,criada_em FROM mensagens WHERE conversa_id=? ORDER BY criada_em DESC LIMIT 300) ORDER BY criada_em', id).map((m) => pegaMensagem(m.id)) };
}
export function respondeConversa(id, d) {
  const v = pegaConversa(id); const quem = v.contato ? { nome: v.contato.nome, email: v.contato.email } : { nome: v.com_nome, email: v.com_email }; if (!quem.email) throw new Falha('Este contato está sem e-mail.');
  const ult = [...v.mensagens].reverse().find((m) => m.direcao === 'entrada') || v.mensagens.at(-1);
  const base = ult ? um('SELECT message_id,refs,responder_a FROM mensagens WHERE id=?', ult.id) : null; const refs = [...`${base?.refs || ''} ${base?.message_id || ''}`.matchAll(/<[^<>\s]{1,300}>/g)].map((m) => m[0]).slice(-15).join(' ');
  // Responde sempre para o e-mail do contato. O Reply-To veio de fora e só é usado se a pessoa escolher.
  const m = criaMensagem({ ...d, para: [quem], contato_id: v.contato?.id, conversa_id: id, remetente_id: d.remetente_id || (v.remetente_id && um('SELECT id FROM remetentes WHERE id=?', v.remetente_id) ? v.remetente_id : undefined), assunto: d.assunto || (/^re:/i.test(v.assunto) ? v.assunto : `Re: ${v.assunto}`), in_reply_to: base?.message_id || '', refs, texto: d.texto || (d.html ? htmlParaTexto(d.html) : '') });
  if ((!d.automacao_id || d.origem === 'ia') && d.origem !== 'aviso') try { entendeSaida({ mensagem_id: m.id, conversa_id: id, contato_id: v.contato?.id, corpo: m.texto, em: m.agendada_para }); } catch (e) { console.error('[cérebro]', e.message); } // um lembrete que falha não pode parecer que o e-mail falhou
  return m;
}

// ── Números ──
export function numeros(dias = 14) {
  dias = Math.min(90, Math.max(1, Number(dias) || 14)); const fuso = ajuste('fuso', 'America/Sao_Paulo'); const f = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' });
  const mapa = new Map(); for (let i = dias - 1; i >= 0; i--) mapa.set(f.format(Date.now() - i * 864e5), { chegou: 0, falhou: 0, recebidos: 0 });
  const desde = new Date(Date.now() - (dias + 1) * 864e5).toISOString(); const dia = (h) => mapa.get(f.format(new Date(`${h}:00:00Z`)));
  for (const r of todos("SELECT substr(concluida_em,1,13) h, estado, count(*) n FROM entregas WHERE concluida_em>=? AND simulada=0 AND estado<>'cancelado' GROUP BY h, estado", desde)) { const d = dia(r.h); if (d) d[['entregue', 'enviado'].includes(r.estado) ? 'chegou' : 'falhou'] += r.n; }
  for (const r of todos("SELECT substr(m.criada_em,1,13) h, count(*) n FROM mensagens m JOIN conexoes c ON c.id=m.conexao_id WHERE m.direcao='entrada' AND c.tipo<>'teste' AND m.criada_em>=? AND NOT EXISTS(SELECT 1 FROM conversas v WHERE v.id=m.conversa_id AND v.pasta IN ('promocoes','spam')) GROUP BY h", desde)) { const d = dia(r.h); if (d) d.recebidos += r.n; }
  const serie = [...mapa].map(([d, v]) => ({ dia: d, ...v })); const soma = (k) => serie.reduce((a, d) => a + d[k], 0);
  const c = (w) => um(`SELECT count(*) n FROM entregas e WHERE ${w}`).n;
  return { fuso, serie, periodo: { chegou: soma('chegou'), falhou: soma('falhou'), recebidos: soma('recebidos') }, hoje: serie.at(-1),
    fila: c(COLUNAS.fila) + c(COLUNAS.tentando), tentando: c(COLUNAS.tentando), programados: c(COLUNAS.programado), pausados: c(COLUNAS.pausado),
    simulados: um("SELECT count(*) n FROM entregas WHERE simulada=1 AND estado='entregue' AND concluida_em>=?", desde).n, responder: um("SELECT count(*) n FROM conversas WHERE pasta='entrada' AND estado='aberta' AND ultima_direcao='entrada' AND (adiada_ate IS NULL OR adiada_ate<=?)", agora()).n, contatos: um('SELECT count(*) n FROM contatos').n,
    motivos: todos("SELECT detalhe, estado, count(*) n FROM entregas WHERE simulada=0 AND estado IN ('falhou','voltou','incerto') AND concluida_em>=? GROUP BY detalhe ORDER BY n DESC LIMIT 8", desde),
    destinos: todos("SELECT lower(substr(destinatario,instr(destinatario,'@')+1)) dominio, sum(estado IN ('entregue','enviado')) chegou, sum(estado IN ('falhou','voltou','incerto')) falhou FROM entregas WHERE simulada=0 AND estado IN ('entregue','enviado','falhou','voltou','incerto') AND concluida_em>=? GROUP BY dominio ORDER BY count(*) DESC LIMIT 8", desde) };
}
