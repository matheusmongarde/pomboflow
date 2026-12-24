// Separa o que a pessoa escreveu agora da conversa antiga que o programa dela colou embaixo.
const ABRE = /^\s*(em|on|el|le|am|il)\b.{4,220}(escreveu|wrote|escribi[óo]|a écrit|schrieb|ha scritto)\s*:\s*$/i; const ORIGINAL = /^\s*-{2,}\s*(mensagem original|original message|mensaje original)\s*-{2,}\s*$/i;
export function separaTexto(t: string): { novo: string; velho: string } {
  const l = t.split(/\r?\n/); let i = -1; for (let k = 0; k < l.length && k < 4000 && i < 0; k++) { if (!l[k].trim()) continue; if (ORIGINAL.test(l[k]) || ABRE.test(l[k]) || (/^\s*(em|on|el|le)\b/i.test(l[k]) && l[k].length < 300 && (ABRE.test(`${l[k]} ${l[k + 1] || ''}`) || ABRE.test(`${l[k]} ${l[k + 1] || ''} ${l[k + 2] || ''}`)))) i = k; else if (l[k].startsWith('>') && l.slice(k).every((x) => !x.trim() || x.startsWith('>'))) i = k; }
  const novo = i > 0 ? l.slice(0, i).join('\n').trimEnd() : ''; if (!novo.trim()) return { novo: t, velho: '' }; const resto = l.slice(i + 1).filter((x) => x.trim()); const p = resto.findIndex((x) => x.startsWith('>'));
  return p >= 0 && resto.slice(p).some((x) => !x.startsWith('>')) ? { novo: t, velho: '' } : { novo, velho: l.slice(i).join('\n') }; // respondeu no meio da citação: esconder perderia a resposta
}
const CITA = '.gmail_quote_container,.gmail_quote,blockquote[type="cite" i],.yahoo_quoted,.moz-cite-prefix,#divRplyFwdMsg,#appendonsend,#x_divRplyFwdMsg'; const VISTO = 'img,table,hr,picture';
const temAlgo = (n: Node) => Boolean(n.textContent?.trim()) || (n instanceof Element && (n.matches(VISTO) || Boolean(n.querySelector(VISTO))));
/** Devolve o e-mail sem a citação do fim. Encaminhada não é citação, e resposta escrita no meio fica inteira. */
export function separaHtml(html: string): { novo: string; tem: boolean } {
  const d = new DOMParser().parseFromString(html, 'text/html'); const q = d.querySelector(CITA); const tudo = { novo: html, tem: false }; if (!q || /(forwarded message|mensagem encaminhada|mensaje reenviado)/i.test((q.textContent || '').slice(0, 300))) return tudo;
  const solta = q.matches('.moz-cite-prefix,[id*="divRplyFwdMsg"],#appendonsend'); // nestes, a conversa antiga vem depois, como irmã
  if (!solta) for (let n: Node | null = q; n && n !== d.body; n = n.parentNode) for (let s = n.nextSibling; s; s = s.nextSibling) if (temAlgo(s) && !(s instanceof Element && (s.matches(CITA) || s.matches('style')))) return tudo;
  const r = d.createRange(); r.setStartBefore(q); r.setEndAfter(d.body.lastChild!); r.deleteContents(); d.querySelectorAll('br').forEach((b) => { let n: Node | null = b; while (n && n !== d.body && !n.nextSibling) n = n.parentNode; if (n === d.body) b.remove(); }); const c = d.body.cloneNode(true) as HTMLElement; c.querySelectorAll('style').forEach((s) => s.remove());
  return temAlgo(c) ? { novo: d.body.innerHTML, tem: true } : tudo;
}
const SIMPLES = new Set(['DIV', 'P', 'BR', 'SPAN', 'A', 'WBR', 'FONT']);
/** Um recado sem desenho (é o que sai do celular) vira texto normal na bolha. Qualquer dúvida, devolve null e ele aparece como veio. */
export function soTexto(html: string): string | null {
  if (html.length > 60000) return null; const b = new DOMParser().parseFromString(html, 'text/html').body; let t = ''; const linha = () => { if (t && !t.endsWith('\n')) t += '\n'; };
  const anda = (n: Node): boolean => { for (const k of n.childNodes) { if (k.nodeType === 3) { t += (k.textContent || '').replace(/[ \t\r\n]+/g, ' ').replace(/^ /, t && !/\s$/.test(t) ? ' ' : ''); continue; } if (!(k instanceof Element)) continue; if (!SIMPLES.has(k.tagName) || /(background|display\s*:\s*none|font-size\s*:\s*0|opacity|visibility|position)/i.test(k.getAttribute('style') || '')) return false;
    if (k.tagName === 'A') { const u = (k.getAttribute('title') || k.getAttribute('href') || '').replace(/^mailto:/i, ''); const x = (k.textContent || '').trim(); const igual = (y: string) => y.toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, ''); if (x && igual(x) !== igual(u)) return false; } // o texto do link diz uma coisa e leva a outra: mostra o original
    if (k.tagName === 'BR') { t += '\n'; continue; } const bloco = k.tagName === 'DIV' || k.tagName === 'P'; if (bloco) linha(); if (!anda(k)) return false; if (bloco) { const soBr = k.tagName === 'DIV' && k.childNodes.length === 1 && k.firstChild?.nodeName === 'BR'; if (!soBr) linha(); if (k.tagName === 'P') t += '\n'; } } return true; };
  if (!anda(b)) return null; return t.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() || null;
}
