// Negrito, itálico, lista e link no texto simples, sem trocar de editor: o que se escreve é o que fica no rascunho.
import type { KeyboardEvent, RefObject } from 'react'; import { Bold, Italic, Link2, List } from 'lucide-react'; import { Botao } from './base';
type Campo = RefObject<HTMLTextAreaElement | null>;
/** Troca o trecho escolhido como se a pessoa tivesse digitado: o desfazer do navegador continua valendo. */
function poe(c: HTMLTextAreaElement, de: number, ate: number, t: string, selDe: number, selAte: number) { c.focus(); c.setSelectionRange(de, ate); if (!document.execCommand('insertText', false, t)) { c.setRangeText(t, de, ate, 'end'); c.dispatchEvent(new Event('input', { bubbles: true })); } c.setSelectionRange(selDe, selAte); }
export function formata(c: HTMLTextAreaElement, como: 'negrito' | 'italico' | 'lista' | 'link') {
  let a = c.selectionStart; let b = c.selectionEnd; const v = c.value;
  if (como === 'lista') { const i = v.lastIndexOf('\n', a - 1) + 1; const f = b + (v.slice(b).indexOf('\n') < 0 ? v.length - b : v.slice(b).indexOf('\n')); const l = v.slice(i, f).split('\n'); const tem = l.every((x) => !x.trim() || x.startsWith('• ')); const t = l.map((x) => (tem ? x.replace(/^• /, '') : x.trim() || l.length === 1 ? `• ${x}` : x)).join('\n'); return poe(c, i, f, t, l.length === 1 ? i + t.length : i, i + t.length); }
  while (a < b && /\s/.test(v[a])) a++; while (b > a && /\s/.test(v[b - 1])) b--; const s = v.slice(a, b);
  if (como === 'link') { const eUrl = /^https?:\/\/\S+$/i.test(s); const r = eUrl ? 'texto' : s || 'texto'; const u = eUrl ? s : 'https://'; const t = `[${r}](${u})`; return eUrl || !s ? poe(c, a, b, t, a + 1, a + 1 + r.length) : poe(c, a, b, t, a + r.length + 3, a + r.length + 3 + u.length); }
  const m = como === 'negrito' ? '**' : '_'; const n = m.length; if (v.slice(a - n, a) === m && v.slice(b, b + n) === m) return poe(c, a - n, b + n, s, a - n, b - n); if (s.includes('\n')) { const t = s.split('\n').map((x) => (x.trim() ? `${m}${x.trim()}${m}` : x)).join('\n'); return poe(c, a, b, t, a, a + t.length); } poe(c, a, b, `${m}${s}${m}`, a + n, b + n);
}
/** ⌘B, ⌘I e ⌘K. Devolve true se cuidou da tecla. */
export function atalho(e: KeyboardEvent<HTMLTextAreaElement>) { if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return false; const k = ({ b: 'negrito', i: 'italico', k: 'link' } as const)[e.key.toLowerCase() as 'b']; if (!k) return false; e.preventDefault(); formata(e.currentTarget, k); return true; }
const BOTOES = [['negrito', Bold, 'Negrito (⌘B)'], ['italico', Italic, 'Itálico (⌘I)'], ['link', Link2, 'Link (⌘K)'], ['lista', List, 'Lista']] as const;
export const Formata = ({ campo }: { campo: Campo }) => <span className="formata" role="group" aria-label="Formatar o texto">{BOTOES.map(([k, I, n]) => <Botao key={k} tipo="liso" icone={I} aria-label={n} title={n} onMouseDown={(e) => e.preventDefault()} onClick={() => campo.current && formata(campo.current, k)} />)}</span>;
