// Assinatura de cada remetente: nome, cargo, contato e logo, montada num formato que Gmail, Outlook e celular mostram igual.
import { json, linha, texto, um, Falha } from './db.mjs';
import { esc, rico, urlSegura } from './modelos.mjs';

export const MARCO = '<!--assinatura-->'; // separa o que a pessoa escreveu da assinatura, para a conversa não mostrar as duas juntas
const VAZIA = { nome: '', cargo: '', empresa: '', telefone: '', site: '', livre: '', logo: '', cor: '#ff9d5c', novos: true, respostas: true };
/** Confere e limpa o que veio da tela. */
export function limpaAssinatura(d = {}) {
  const a = { ...VAZIA }; for (const [k, n] of [['nome', 120], ['cargo', 120], ['empresa', 120], ['telefone', 40], ['site', 300]]) a[k] = linha(d[k], n); a.livre = texto(d.livre, 3000).trim();
  if (a.site && !/^https?:\/\//i.test(a.site)) a.site = `https://${a.site}`; if (a.site) { let u; try { u = new URL(a.site); } catch { /* cai no erro */ } if (!u || !u.hostname.includes('.') || !urlSegura(a.site)) throw new Falha('O site da assinatura não parece um endereço. Exemplo: suaempresa.com.br'); }
  if (d.logo) { if (!/^anx_[a-f0-9]{18}$/.test(d.logo) || !um("SELECT 1 x FROM anexos WHERE id=? AND uso='modelo'", d.logo)) throw new Falha('A imagem da assinatura não está mais aqui. Escolha de novo.'); a.logo = d.logo; }
  if (/^#[0-9a-f]{6}$/i.test(d.cor || '')) a.cor = d.cor; a.novos = d.novos !== false; a.respostas = d.respostas !== false; return a;
}
const temAlgo = (a) => Boolean(a.nome || a.cargo || a.empresa || a.telefone || a.site || a.livre || a.logo);
const siteCurto = (u) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '');
export function textoAssinatura(a) { return [a.nome, [a.cargo, a.empresa].filter(Boolean).join(', '), [a.telefone, a.site && siteCurto(a.site)].filter(Boolean).join(' | '), a.livre].filter(Boolean).join('\n'); }
export function htmlAssinatura(a) {
  if (!temAlgo(a)) return ''; const l = (t, s = '') => (t ? `<div style="font-size:14px;line-height:1.5;color:#5b616d;${s}">${t}</div>` : '');
  const fone = a.telefone && `<a href="tel:${esc(a.telefone.replace(/[^\d+]/g, ''))}" style="color:#5b616d;text-decoration:none">${esc(a.telefone)}</a>`; const site = a.site && `<a href="${esc(a.site)}" style="color:#5b616d;text-decoration:underline">${esc(siteCurto(a.site))}</a>`;
  const dados = `${l(esc(a.nome), 'font-size:16px;font-weight:700;color:#2b2f38;')}${l([a.cargo, a.empresa].filter(Boolean).map(esc).join(', '))}${l([fone, site].filter(Boolean).join(' &nbsp;|&nbsp; '))}${l(a.livre && rico(a.livre, '#2258c9'), a.nome || a.cargo || a.empresa || fone || site ? 'padding-top:6px;' : '')}`;
  const logo = a.logo ? `<td valign="middle" style="padding:0 16px 0 0"><img src="cid:${a.logo}" width="76" alt="${esc(a.empresa || a.nome)}" style="display:block;width:76px;height:auto;border:0;border-radius:8px"></td>` : '';
  return `${MARCO}<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;border-collapse:collapse;font-family:Arial,Helvetica,sans-serif"><tr>${logo}${dados ? `<td valign="middle" style="border-left:3px solid ${a.cor};padding:2px 0 2px 16px">${dados}</td>` : ''}</tr></table>`;
}
/** O que entra num e-mail deste remetente. `resposta` diz se é continuação de conversa. Quem só tem o texto antigo continua com ele. */
export function assinaturaDe(r, resposta) {
  const d = json(r.assinatura_dados, null); if (d) { const a = { ...VAZIA, ...d }; if (resposta ? !a.respostas : !a.novos) return null; const html = htmlAssinatura(a); return html ? { html, texto: textoAssinatura(a) } : null; }
  return r.assinatura ? { html: `${MARCO}<br><div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#2b2f38">${rico(r.assinatura, '#2258c9')}</div>`, texto: r.assinatura } : null;
}
/** Num modelo inteiro, a assinatura entra antes de fechar a página. */
export const poeAssinatura = (html, a) => (/<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, (x) => a + x) : html + a);
/** Para a tela: quem nunca montou começa com o texto que já tinha. */
export const assinaturaDaTela = (r) => { const d = json(r.assinatura_dados, null); return d ? { ...VAZIA, ...d } : { ...VAZIA, nome: r.assinatura ? '' : r.nome, livre: r.assinatura || '' }; };
