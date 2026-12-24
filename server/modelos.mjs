// Monta o HTML do e-mail a partir de blocos. Tabela e estilo na linha: é o que Gmail e Outlook entendem.
import { um, todos, roda, novoId, agora, json, linha, texto, ajuste, Falha, naoAchei } from './db.mjs';
import { assina } from './cofre.mjs';
import { limpaFiltro, bate } from './campos.mjs';

export const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const TEMA = { cor: '#111318', fundo: '#eef0f3', cartao: '#ffffff', letra: '#2b2f38', alinhar: 'left', rodape: '' };
const cor = (v, p) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : p);
const lado = (v, p = 'left') => (['left', 'center', 'right'].includes(v) ? v : p);
export function urlSegura(u) { const t = String(u || '').trim(); return /^(https?:\/\/|mailto:|tel:)/i.test(t) || /^\{\{\s*[a-z_]+\s*\}\}$/i.test(t) ? t : ''; }
function contraste(hex) { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? '#111318' : '#ffffff'; }
export function rico(t, c) {
  return esc(t)
    .replace(/\[([^\]\n]{1,200})\]\(([^)\s]{1,1000})\)/g, (_m, r, u) => { const s = urlSegura(u.replace(/&amp;/g, '&')); return s ? `<a href="${esc(s)}" style="color:${c};text-decoration:underline">${r}</a>` : r; })
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,!?])/g, '$1<em>$2</em>').replace(/\n/g, '<br>');
}
export const TIPOS = ['titulo', 'texto', 'lista', 'botao', 'imagem', 'divisor', 'espaco'];
function bloco(b, t) {
  const al = lado(b.alinhar, t.alinhar);
  const cel = (c, pad = '0 32px 18px') => `<tr><td align="${al}" style="padding:${pad};text-align:${al};color:${t.letra}" class="pf-t">${c}</td></tr>`;
  switch (b.tipo) {
    case 'titulo': return cel(`<h1 style="margin:0;font-size:26px;line-height:1.25;font-weight:700;color:${t.letra}">${rico(b.texto, t.cor)}</h1>`, '8px 32px 14px');
    case 'texto': return cel(`<p style="margin:0;font-size:16px;line-height:1.6">${rico(b.texto, t.cor)}</p>`);
    case 'lista': return cel(`<ul style="margin:0;padding:0 0 0 20px;font-size:16px;line-height:1.7;text-align:left">${String(b.texto || '').split('\n').filter((x) => x.trim()).map((x) => `<li>${rico(x.trim(), t.cor)}</li>`).join('')}</ul>`);
    case 'botao': { const u = urlSegura(b.url); return cel(`<a href="${esc(u || '#')}" class="${contraste(t.cor) === '#ffffff' ? 'pf-b' : 'pf-k'}" style="display:inline-block;padding:14px 26px;border-radius:12px;background:${t.cor};color:${contraste(t.cor)};font-size:16px;font-weight:700;text-decoration:none">${esc(b.texto || 'Clique aqui')}</a>`, '6px 32px 24px'); }
    case 'imagem': { const s = /^anx_[a-f0-9]{18}$/.test(b.anexo || '') ? `cid:${b.anexo}` : /^https?:/i.test(b.url || '') ? b.url : ''; return s ? cel(`<img src="${esc(s)}" alt="${esc(b.alt || '')}" width="536" style="display:block;width:100%;max-width:536px;height:auto;border:0;border-radius:12px;margin:0 auto">`) : ''; }
    case 'divisor': return `<tr><td style="padding:6px 32px 24px"><div style="border-top:1px solid #dfe2e8;font-size:0;line-height:0">&nbsp;</div></td></tr>`;
    case 'espaco': return `<tr><td style="height:${Math.min(80, Math.max(8, Number(b.altura) || 24))}px;font-size:0;line-height:0">&nbsp;</td></tr>`;
    default: return '';
  }
}
/** Cores para quem lê no escuro. Apple Mail e Outlook seguem; o Gmail decide sozinho. */
const ESCURO = '@media (prefers-color-scheme:dark){.pf-f{background:#121317!important}.pf-c{background:#1d1f25!important}.pf-t,.pf-t h1,.pf-t p,.pf-t li{color:#e9ebef!important}.pf-t a{color:#b9c6ff!important}.pf-t a.pf-b{background:#f2f4f8!important;color:#111318!important}.pf-t a.pf-k{color:#111318!important}.pf-r,.pf-r a{color:#a4aab5!important}}';
export const mostraEscuro = (h) => h.replace(/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)/gi, '@media all');
/** Bloco com condição só entra para quem ela vale; o "senão" entra para os outros. Sem dizer quem é (undefined), mostra como se valesse. */
export function blocosPara(blocos, contato) {
  let ant = null; return blocos.filter((b) => { if (b.se?.regras?.length) { ant = contato === undefined ? true : Boolean(contato && bate(b.se, contato)); return ant; } if (b.senao) return ant === null || !ant; ant = null; return true; });
}
export function montaHtml({ blocos = [], tema = {}, previa = '' }, contato) {
  const t = { cor: cor(tema.cor, TEMA.cor), fundo: cor(tema.fundo, TEMA.fundo), cartao: cor(tema.cartao, TEMA.cartao), letra: cor(tema.letra, TEMA.letra), alinhar: lado(tema.alinhar) };
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title></title><style>${ESCURO}</style></head><body class="pf-f" style="margin:0;padding:0;background:${t.fundo}">${previa ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(previa)}</div>` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pf-f" style="background:${t.fundo}"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pf-c" style="max-width:600px;background:${t.cartao};border-radius:20px;font-family:Arial,Helvetica,sans-serif"><tr><td style="height:28px;font-size:0;line-height:0">&nbsp;</td></tr>${blocosPara(blocos, contato).map((b) => bloco(b, t)).join('')}<tr><td style="height:12px;font-size:0;line-height:0">&nbsp;</td></tr></table>${tema.rodape ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;font-family:Arial,Helvetica,sans-serif"><tr><td align="center" class="pf-r" style="padding:18px 24px;font-size:13px;line-height:1.5;color:#6b717d;text-align:center">${rico(tema.rodape, '#6b717d')}</td></tr></table>` : ''}<!--rodape--></td></tr></table></body></html>`;
}
export function textoParaHtml(t) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#2b2f38">${rico(t, '#2258c9')}</div>`;
}
/** HTML → texto em passada única, sem árvore: não tem como travar com HTML aninhado de propósito. */
export function htmlParaTexto(h) {
  let s = String(h || '').slice(0, 400000); let sai = ''; let i = 0; let pula = '';
  const baixo = s.toLowerCase();
  while (i < s.length) {
    const a = s.indexOf('<', i);
    if (a < 0) { if (!pula) sai += s.slice(i); break; }
    if (!pula) sai += s.slice(i, a);
    if (s.startsWith('<!--', a)) { const f = s.indexOf('-->', a); i = f < 0 ? s.length : f + 3; continue; }
    const f = s.indexOf('>', a); if (f < 0) break;
    const m = /^<(\/?)([a-z0-9]+)/.exec(baixo.slice(a, Math.min(f, a + 30)));
    if (m) {
      const [, fecha, tag] = m;
      if (pula) { if (fecha && tag === pula) pula = ''; }
      else if (!fecha && ['style', 'script', 'head', 'title'].includes(tag)) pula = tag;
      else if (tag === 'br' || (fecha && ['p', 'div', 'tr', 'h1', 'h2', 'h3', 'li', 'ul', 'table'].includes(tag))) sai += '\n';
      else if (tag === 'li') sai += '- ';
      else if (tag === 'a' && !fecha) { const u = /href\s*=\s*["']?(https?:[^"'\s>]{1,500})/i.exec(s.slice(a, f)); if (u) sai += `(${u[1]}) `; }
    }
    i = f + 1;
  }
  const ent = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
  return sai.replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_m, e) => ent[e]).replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Endereço onde a pessoa escolhe o horário da reunião. Só existe quando o painel tem endereço público. */
export const linkAgenda = (id) => { const b = String(ajuste('url_publica', '') || '').replace(/\/+$/, ''); return b ? `${b}/marcar/${id}.${assina(`marcar:${id}`)}` : ''; };
export function variaveis(contato, extra = {}) {
  const nome = contato?.nome || ''; const ok = nome && !nome.includes('@');
  return { nome: ok ? nome : '', primeiro_nome: ok ? nome.split(/\s+/)[0] : '', email: contato?.email || '', empresa: contato?.empresa || '', telefone: contato?.telefone || '', link_agenda: contato?.id ? linkAgenda(contato.id) : '', ...extra };
}
/** {{nome}} ou {{nome|cliente}} (o que vem depois da barra vale quando o campo está vazio). */
/** {{se empresa}} … {{senao}} … {{fim}}: o trecho só fica quando o campo está preenchido. Aceita um dentro do outro. */
function condiciona(t, vars) {
  if (!/\{\{\s*se\s/i.test(t)) return t; const pilha = [{ sai: '', vale: true }]; for (const x of t.split(/(\{\{\s{0,5}(?:se\s{1,5}[a-z_]{1,40}|sen[aã]o|fim)\s{0,5}\}\})/i)) {
    const m = /^\{\{\s*(se\s+([a-z_]+)|sen[aã]o|fim)\s*\}\}$/i.exec(x); const c = pilha.at(-1); if (!m) { if (c.vale) c.sai += x; } else if (m[2]) { if (pilha.length > 20) continue; pilha.push({ sai: '', vale: Boolean(vars[m[2].toLowerCase()]) }); } else if (/^fim$/i.test(m[1])) { if (pilha.length > 1) { pilha.pop(); if (pilha.at(-1).vale) pilha.at(-1).sai += c.sai; } } else if (pilha.length > 1) c.vale = !c.vale;
  } while (pilha.length > 1) { const c = pilha.pop(); if (pilha.at(-1).vale) pilha.at(-1).sai += c.sai; } return pilha[0].sai;
}
export function troca(t, vars, html = false) {
  return condiciona(String(t || ''), vars).replace(/\{\{\s*([a-z_]{1,40})\s*(?:\|([^{}]{0,80}))?\}\}/gi, (_m, k, pad) => { const v = String(vars[k.toLowerCase()] || pad?.trim() || ''); return html ? esc(v) : v; });
}
/** Assunto sem nome não pode começar com vírgula: "{{primeiro_nome}}, olha isso" vira "Olha isso". */
export const trocaAssunto = (t, vars) => { const x = troca(t, vars).trim(); if (!/\{\{/.test(t)) return x; const s = (/^\s*\{\{/.test(t) ? x.replace(/^[\s,;:!.-]+(?=[\p{L}\p{N}])/u, '') : x).replace(/ +([,;:!?])/g, '$1'); return x === s || !/^\s*\{\{/.test(t) ? s : s.charAt(0).toUpperCase() + s.slice(1); };

const limpa = (b) => {
  if (!TIPOS.includes(b?.tipo)) throw new Falha(`Bloco desconhecido: ${linha(b?.tipo, 30)}. Use: ${TIPOS.join(', ')}.`);
  return { id: linha(b.id, 40) || novoId('b'), tipo: b.tipo, texto: texto(b.texto, 8000), url: linha(b.url, 1000), anexo: linha(b.anexo, 40), alt: linha(b.alt, 200), altura: Number(b.altura) || 24, alinhar: b.alinhar ? lado(b.alinhar) : '', ...(b.se?.regras?.length ? { se: limpaFiltro(b.se) } : b.senao ? { senao: true } : {}) };
};
export function vivo(m) { return m && { ...m, blocos: json(m.blocos, []), tema: { ...TEMA, ...json(m.tema, {}) } }; }
export const htmlDe = (m, contato) => (m.modo === 'html' ? m.html : montaHtml(m, contato));
/** Traz um arquivo .html pronto. Tira o que não funciona em e-mail e diz o que pode dar problema. */
export function importaHtml({ nome, html }) {
  let h = String(html || '').replace(/^\uFEFF/, ''); if (!/<[a-z][\s\S]*>/i.test(h)) throw new Falha('Esse arquivo não parece HTML.'); if (h.length > 1.5e6) throw new Falha('O arquivo passa de 1,5 MB.', 413); const avisos = [];
  const tira = (re, t) => { const n = h.replace(re, ''); if (n !== h) avisos.push(t); h = n; };
  tira(/<script\b[\s\S]*?(<\/script\s*>|$)/gi, 'Tirei os scripts: nenhum programa de e-mail roda.'); tira(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, 'Tirei ações de clique em código: não funcionam em e-mail.'); tira(/<(iframe|object|embed)\b[\s\S]*?(<\/\1\s*>|>)/gi, 'Tirei vídeos e quadros embutidos: não abrem em e-mail.'); tira(/<link\b[^>]*>/gi, 'Tirei folhas de estilo e fontes de fora. Confira a prévia.');
  h = h.replace(/(href|src|action)\s*=\s*(["']?)\s*javascript:[^"'>\s]*\2/gi, '$1=$2#$2'); if (/<form\b/i.test(h)) avisos.push('Tem formulário. Muitos leitores bloqueiam: prefira um botão com link.');
  const img = [...h.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => m[1]); const soltas = img.filter((u) => !/^(https:|data:|cid:|\{\{)/i.test(u)); if (soltas.length) avisos.push(`${soltas.length} ${soltas.length === 1 ? 'imagem não vai' : 'imagens não vão'} aparecer, porque ${soltas.length === 1 ? 'aponta' : 'apontam'} para o seu computador ou para um site sem https: ${soltas.slice(0, 3).map((u) => linha(u, 60)).join(', ')}.`);
  if (img.some((u) => /^data:/i.test(u))) avisos.push('Tem imagem dentro do próprio HTML. O Gmail não mostra: use imagem com endereço https.'); if (Buffer.byteLength(h) > 100 * 1024) avisos.push(`O HTML tem ${Math.round(Buffer.byteLength(h) / 1024)} KB. O Gmail corta depois de uns 102 KB.`);
  const t = linha(htmlParaTexto(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(h)?.[1] || ''), 200); if (!t) avisos.push('O arquivo não tem título: escreva o assunto antes de mandar.');
  const m = salvaModelo({ nome: linha(nome, 120).replace(/\.html?$/i, '') || t || 'Modelo importado', assunto: t, html: h, modo: 'html' }); return { ...m, avisos };
}
export const listaModelos = () => todos('SELECT * FROM modelos ORDER BY atualizado_em DESC').map(vivo);
export function pegaModelo(id) { const m = vivo(um('SELECT * FROM modelos WHERE id=?', id)); if (!m) throw naoAchei('Modelo'); return m; }
const CAMPOS_V = ['nome', 'assunto', 'previa', 'modo', 'blocos', 'html', 'tema']; const miolo = (m) => JSON.stringify(Object.fromEntries(CAMPOS_V.map((k) => [k, m[k]])));
const guardaVersao = (id, m, autor, em) => { roda('INSERT INTO modelo_versoes (id,modelo_id,dados,autor,em) VALUES (?,?,?,?,?)', novoId('ver'), id, miolo(m), linha(autor, 80), em); roda('DELETE FROM modelo_versoes WHERE modelo_id=? AND id NOT IN (SELECT id FROM modelo_versoes WHERE modelo_id=? ORDER BY em DESC, rowid DESC LIMIT 50)', id, id); };
export function salvaModelo(d, id, autor = '') {
  const a = id ? pegaModelo(id) : { nome: '', assunto: '', previa: '', modo: 'blocos', blocos: [], html: '', tema: TEMA };
  const n = { nome: d.nome !== undefined ? linha(d.nome, 120) : a.nome, assunto: d.assunto !== undefined ? linha(d.assunto, 300) : a.assunto, previa: d.previa !== undefined ? linha(d.previa, 200) : a.previa,
    modo: d.modo === undefined ? a.modo : d.modo === 'html' ? 'html' : 'blocos', html: d.html !== undefined ? String(d.html).slice(0, 500000) : a.html,
    blocos: d.blocos !== undefined ? (Array.isArray(d.blocos) ? d.blocos : []).slice(0, 80).map(limpa) : a.blocos, tema: { ...a.tema, ...(d.tema && typeof d.tema === 'object' ? { cor: cor(d.tema.cor, a.tema.cor), fundo: cor(d.tema.fundo, a.tema.fundo), cartao: cor(d.tema.cartao, a.tema.cartao), letra: cor(d.tema.letra, a.tema.letra), alinhar: lado(d.tema.alinhar, a.tema.alinhar), rodape: d.tema.rodape !== undefined ? texto(d.tema.rodape, 1000) : a.tema.rodape } : {}) } };
  if (!n.nome) throw new Falha('Dê um nome para o modelo.');
  const mudou = !id || miolo(a) !== miolo(n); if (id && mudou && !um('SELECT 1 x FROM modelo_versoes WHERE modelo_id=?', id)) guardaVersao(id, a, '', a.atualizado_em);
  if (id) roda('UPDATE modelos SET nome=?,assunto=?,previa=?,modo=?,blocos=?,html=?,tema=?,atualizado_em=? WHERE id=?', n.nome, n.assunto, n.previa, n.modo, JSON.stringify(n.blocos), n.html, JSON.stringify(n.tema), agora(), id);
  else { id = novoId('mod'); roda('INSERT INTO modelos VALUES (?,?,?,?,?,?,?,?,?,?)', id, n.nome, n.assunto, n.previa, n.modo, JSON.stringify(n.blocos), n.html, JSON.stringify(n.tema), agora(), agora()); }
  if (mudou) guardaVersao(id, n, autor, agora()); return pegaModelo(id);
}
export function apagaModelo(id) {
  pegaModelo(id);
  if (um("SELECT id FROM campanhas WHERE modelo_id=? AND estado IN ('agendada','saindo')", id)) throw new Falha('Tem disparo programado usando este modelo.', 409);
  if (todos('SELECT passos FROM automacoes').some((a) => a.passos.includes(id))) throw new Falha('Tem automação usando este modelo.', 409);
  roda('DELETE FROM modelos WHERE id=?', id);
}
// ── Histórico do modelo ──
const pegaVersao = (id, v) => { const x = um('SELECT * FROM modelo_versoes WHERE id=? AND modelo_id=?', v, id); if (!x) throw naoAchei('Versão'); return { ...x, dados: json(x.dados, {}) }; };
const NOMES = { nome: 'nome', assunto: 'assunto', previa: 'prévia', modo: 'formato', blocos: 'conteúdo', html: 'HTML', tema: 'aparência' };
export function versoes(id) { pegaModelo(id); const l = todos('SELECT id,autor,em,dados FROM modelo_versoes WHERE modelo_id=? ORDER BY em DESC, rowid DESC', id).map((v) => ({ ...v, dados: json(v.dados, {}) })); return l.map(({ dados, ...v }, i) => ({ ...v, atual: !i, mudou: l[i + 1] ? CAMPOS_V.filter((k) => JSON.stringify(dados[k]) !== JSON.stringify(l[i + 1].dados[k])).map((k) => NOMES[k]) : [] })); }
export const voltaVersao = (id, v, autor) => salvaModelo(pegaVersao(id, v).dados, id, autor);
const linhasDe = (m) => [`Assunto: ${m.assunto}`, ...(m.previa ? [`Prévia: ${m.previa}`] : []), ...htmlParaTexto(htmlDe(m)).split('\n').filter((x) => x.trim())].slice(0, 400);
/** O que saiu e o que entrou, linha por linha. */
export function comparaVersao(id, v) {
  const x = pegaVersao(id, v); const m = pegaModelo(id); const A = linhasDe(x.dados); const B = linhasDe(m); const T = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1)); for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) T[i][j] = A[i] === B[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
  const l = []; let i = 0; let j = 0; while (i < A.length || j < B.length) if (i < A.length && j < B.length && A[i] === B[j]) { l.push({ t: 'igual', texto: A[i++] }); j++; } else if (j >= B.length || (i < A.length && T[i + 1][j] >= T[i][j + 1])) l.push({ t: 'saiu', texto: A[i++] }); else l.push({ t: 'entrou', texto: B[j++] });
  return { id: v, em: x.em, autor: x.autor, linhas: l, antes: { assunto: x.dados.assunto, html: htmlDe(x.dados) }, agora: { assunto: m.assunto, html: htmlDe(m) } };
}
// ── Blocos prontos para usar de novo ──
export const listaBlocos = () => todos('SELECT * FROM blocos_salvos ORDER BY nome').map((b) => ({ ...b, blocos: json(b.blocos, []) }));
export function salvaBloco({ nome, blocos }) { const n = linha(nome, 80); if (!n) throw new Falha('Dê um nome para o bloco.'); const l = (Array.isArray(blocos) ? blocos : []).slice(0, 20).map(limpa); if (!l.length) throw new Falha('Escolha o que guardar.'); const id = novoId('blc'); roda('INSERT INTO blocos_salvos VALUES (?,?,?,?)', id, n, JSON.stringify(l), agora()); return { id, nome: n, blocos: l }; }
export const apagaBloco = (id) => { if (!roda('DELETE FROM blocos_salvos WHERE id=?', id).changes) throw naoAchei('Bloco'); };
// ── Conferência antes de mandar ──
const FALTA = { nome: "(nome='' OR instr(nome,'@')>0)", primeiro_nome: "(nome='' OR instr(nome,'@')>0)", empresa: "empresa=''", telefone: "telefone=''", email: "coalesce(email,'')=''" };
export const linksDe = (h) => [...new Set([...String(h).matchAll(/<a\b[^>]{0,2000}?\bhref\s*=\s*(?:"([^"]{0,2000})"|'([^']{0,2000})'|([^\s>"']{1,2000}))/gi)].map((m) => (m[1] ?? m[2] ?? m[3] ?? '').replace(/&amp;/g, '&').trim()))];
export function confereModelo(m) {
  const l = []; const diz = (nivel, tipo, t) => l.push({ nivel, tipo, texto: t }); const html = htmlDe(m); const tudo = `${m.assunto}\n${m.previa}\n${html}${(m.blocos || []).filter((b) => b.senao).map((b) => b.texto).join('\n')}`; const existe = variaveis({ id: 'x' }); const vistos = new Set();
  if (!String(m.assunto || '').trim()) diz('erro', 'assunto', 'Falta o assunto.'); if (!htmlParaTexto(html) && !/<img/i.test(html)) diz('erro', 'vazio', 'O e-mail está sem conteúdo.');
  const dentro = new Set([...tudo.matchAll(/\{\{\s{0,5}se\s{1,5}([a-z_]{1,40})\s{0,5}\}\}/gi)].map((x) => x[1].toLowerCase())); const poe = (k) => { if (!Object.hasOwn(existe, k) && !vistos.has(k)) { vistos.add(k); diz('erro', 'variavel', `{{${k}}} não existe e sairia em branco. Use: ${Object.keys(existe).join(', ')}.`); } }; dentro.forEach(poe);
  for (const x of tudo.matchAll(/\{\{\s{0,5}([^{}|]{1,60}?)\s{0,5}(?:\|([^{}]{0,80}))?\}\}/g)) { const k = x[1].toLowerCase(); if (/^(fim|sen[aã]o)$|^se\s/.test(k)) continue; poe(k); if (x[2]?.trim() || vistos.has(k) || dentro.has(k)) continue; vistos.add(k); if (k === 'link_agenda') { if (!ajuste('url_publica', '')) diz('erro', 'variavel', '{{link_agenda}} precisa do endereço público, em Ajustes, Empresa.'); continue; } const n = FALTA[k] ? um(`SELECT count(*) n FROM contatos WHERE situacao='ativo' AND ${FALTA[k]}`).n : 0; if (n) diz('aviso', 'variavel', `{{${k}}} está vazio em ${n} ${n === 1 ? 'cliente' : 'clientes'}. Ponha uma alternativa: {{${k}|texto}}.`); }
  const abre = (tudo.match(/\{\{\s{0,5}se\s/gi) || []).length; const fecha = (tudo.match(/\{\{\s{0,5}fim\s{0,5}\}\}/gi) || []).length; if (abre !== fecha) diz('erro', 'condicao', `Tem ${abre} {{se …}} e ${fecha} {{fim}}. Cada um precisa do seu par.`); (m.blocos || []).forEach((b, i) => { if (b.senao && !m.blocos.slice(0, i).some((x) => x.se?.regras?.length)) diz('aviso', 'condicao', `O bloco ${i + 1} está como "para os outros", mas não há condição antes dele.`); });
  for (const u of linksDe(html)) { if (/^\{\{/.test(u)) continue; if (!u || u === '#' || /^https?:\/\/?$/i.test(u) || !urlSegura(u)) diz('erro', 'link', u && u !== '#' ? `Link incompleto: ${linha(u, 80)}` : 'Tem um botão ou link sem endereço.'); else if (/^https?:\/\/(localhost|127\.|10\.|192\.168\.|\[)/i.test(u)) diz('erro', 'link', `Este link só abre no seu computador: ${linha(u, 80)}`); else if (/^http:/i.test(u)) diz('aviso', 'link', `Link sem https: ${linha(u, 80)}`); }
  const sem = (html.match(/<img\b[^>]{0,3000}>/gi) || []).filter((x) => !/\balt\s*=\s*["'][^"']+["']/i.test(x)).length; if (sem) diz('aviso', 'imagem', `${sem} ${sem === 1 ? 'imagem sem descrição' : 'imagens sem descrição'}. Muita gente lê com imagem desligada.`); if (Buffer.byteLength(html) > 100 * 1024) diz('aviso', 'tamanho', `Tem ${Math.round(Buffer.byteLength(html) / 1024)} KB. O Gmail corta depois de uns 102 KB.`);
  if (m.modo === 'html' && !/prefers-color-scheme/i.test(html)) diz('aviso', 'escuro', 'O HTML não tem cores para modo escuro. Confira a prévia escura.'); return l;
}
if (!um('SELECT id FROM modelos LIMIT 1')) {
  salvaModelo({ nome: 'Boas-vindas', assunto: 'Que bom ter você aqui, {{primeiro_nome|tudo bem}}?', previa: 'Um oi rápido e o próximo passo.', blocos: [
    { tipo: 'titulo', texto: 'Oi, {{primeiro_nome|tudo bem}}!' }, { tipo: 'texto', texto: 'Recebi seu contato e já deixei tudo separado por aqui.\n\nSe tiver qualquer dúvida, **é só responder este e-mail**. Eu leio todos.' }] });
  salvaModelo({ nome: 'Retomar conversa', assunto: '{{primeiro_nome|Oi}}, ficou alguma dúvida?', previa: 'Posso ajudar em algo?', blocos: [
    { tipo: 'texto', texto: 'Oi, {{primeiro_nome|tudo bem}}!\n\nPassei para saber se ficou alguma dúvida sobre o que conversamos. Se preferir falar outro dia, me diga quando fica melhor.' }] });
}
