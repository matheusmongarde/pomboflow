import { LOCAL, idioma } from './idioma'; import { useCallback, useEffect, useRef, useState } from 'react';
export class ErroApi extends Error { status: number; nome: string; constructor(m: string, s: number, n = '') { super(m); this.status = s; this.nome = n; } }
export async function api<T = any>(caminho: string, metodo = 'GET', corpo?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api${caminho}`, { method: metodo, headers: { 'X-Idioma': idioma, ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: corpo !== undefined ? JSON.stringify(corpo) : undefined }); }
  catch { throw new ErroApi('Sem conexão com o servidor. Ele está ligado?', 0); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && !caminho.startsWith('/conta')) window.dispatchEvent(new Event('saiu')); throw new ErroApi(j.message || 'Não deu certo.', r.status, j.name); }
  return j;
}
export async function sobe(f: File, uso: 'anexo' | 'modelo' = 'anexo') { const r = await fetch(`/api/anexos?uso=${uso}`, { method: 'POST', headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Nome': encodeURIComponent(f.name), 'X-Idioma': idioma }, body: f }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.message || 'O arquivo não subiu.'); return j as { id: string; nome: string; tamanho: number }; }
/** O que já foi aberto aparece na hora e é conferido por trás. Só conversas: um formulário não pode nascer com dado velho. */
const guarda = new Map<string, any>(); const cabe = (c: string | null) => Boolean(c?.startsWith('/conversas')); const lembra = (c: string, d: any) => { if (!cabe(c)) return; guarda.delete(c); guarda.set(c, d); if (guarda.size > 80) guarda.delete(guarda.keys().next().value!); }; const tem = (c: string | null) => (c && cabe(c) ? guarda.get(c) ?? null : null);
for (const e of ['saiu', 'troca-conta']) addEventListener(e, () => guarda.clear());
/** Deixa o e-mail pronto quando o mouse para em cima dele. `espia` não marca como lido. */
export const adianta = (id: string) => { const c = `/conversas/${id}`; if (!guarda.has(c)) api(`${c}?espia=1`).then((d) => { if (!guarda.has(c)) lembra(c, d); }).catch(() => {}); };
/** Busca e, se pedir, atualiza sozinho enquanto a aba está visível. */
export function useDados<T = any>(caminho: string | null, cadaMs = 0) {
  const [dados, poe] = useState<T | null>(() => tem(caminho)); const [erro, setErro] = useState(''); const atual = useRef(caminho); atual.current = caminho; const visto = useRef(''); const vez = useRef(0); const setDados: typeof poe = useCallback((x) => { visto.current = ''; poe(x); }, []);
  const busca = useCallback(async () => { const c = atual.current; if (!c) return; const n = ++vez.current; try { const d = await api<T>(c); if (atual.current !== c || n !== vez.current) return; lembra(c, d); const s = c + JSON.stringify(d); if (s !== visto.current) { visto.current = s; poe(d); } setErro(''); } catch (e: any) { if (atual.current === c && n === vez.current) setErro(e.message); } }, []); // nada mudou: não redesenha
  useEffect(() => { setErro(''); const g = tem(caminho); if (g) { visto.current = ''; poe(g); } busca(); if (!cadaMs) return; const t = setInterval(() => { if (!document.hidden) busca(); }, cadaMs); const volta = () => { if (!document.hidden) busca(); }; addEventListener('vivo', busca); document.addEventListener('visibilitychange', volta); return () => { clearInterval(t); removeEventListener('vivo', busca); document.removeEventListener('visibilitychange', volta); }; }, [caminho, cadaMs, busca]);
  return { dados, erro, busca, setDados };
}
const dt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCAL, o); const H = dt({ hour: '2-digit', minute: '2-digit' }); const D = dt({ day: '2-digit', month: 'short' }); const DA = dt({ day: '2-digit', month: '2-digit', year: '2-digit' });
export const mesmoDia = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export function quando(iso?: string | null) { if (!iso) return ''; const d = new Date(iso); const h = new Date(); const am = new Date(h.getTime() + 864e5); const on = new Date(h.getTime() - 864e5); if (mesmoDia(d, h)) return H.format(d); if (mesmoDia(d, am)) return `amanhã, ${H.format(d)}`; if (mesmoDia(d, on)) return `ontem, ${H.format(d)}`; return d.getFullYear() === h.getFullYear() ? `${D.format(d).replace('.', '')}, ${H.format(d)}` : DA.format(d); }
export const hora = (iso: string) => H.format(new Date(iso));
export const real = (c: number) => (c / 100).toLocaleString(LOCAL, { style: 'currency', currency: 'BRL', maximumFractionDigits: c % 100 ? 2 : 0 });
export const num = (n: number) => n.toLocaleString(LOCAL); export const plural = (n: number, um: string, mais: string) => `${num(n)} ${n === 1 ? um : mais}`;
export const paraCampo = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); export const doCampo = (v: string) => (v ? new Date(v).toISOString() : undefined);
export const tamanho = (b: number) => (b > 1048576 ? `${(b / 1048576).toLocaleString(LOCAL, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const semMarca = (t = '') => t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1 ($2)');
export const vai = (r: string) => { location.hash = `#/${r}`; };
export type Tom = 'neutro' | 'ok' | 'alerta' | 'erro' | 'info' | 'roxo' | 'sol' | 'rosa' | 'escuro';
export const ESTADO: Record<string, [string, Tom]> = { programado: ['Programado', 'roxo'], pausado: ['Pausado', 'sol'], fila: ['Na fila', 'info'], enviando: ['Saindo agora', 'info'], entregue: ['Entregue', 'ok'], enviado: ['Aceito pelo provedor', 'ok'], falhou: ['Não saiu', 'erro'], voltou: ['Voltou', 'erro'], incerto: ['Incerto', 'alerta'], cancelado: ['Cancelado', 'neutro'] };
