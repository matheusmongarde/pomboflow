export type Hora = 'noite' | 'manha' | 'dia' | 'tarde'; export const qual = (h: number): Hora => (h < 5 || h >= 19 ? 'noite' : h < 8 ? 'manha' : h < 16.5 ? 'dia' : 'tarde');
export const agora = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
/** Vidro (padrão) ou sólido: fica guardado neste navegador. */
export const visual = () => { try { return localStorage.getItem('visual') === 'solido' ? 'solido' : 'vidro'; } catch { return 'vidro'; } };
export function mudaVisual(v: string) { try { localStorage.setItem('visual', v); } catch {} document.documentElement.dataset.visual = v; }
export const cor = () => { try { return localStorage.getItem('cor') || 'bico'; } catch { return 'bico'; } };
export function mudaCor(v: string) { try { localStorage.setItem('cor', v); } catch {} document.documentElement.dataset.cor = v; }
export function ligaCeu() { const r = document.documentElement; r.dataset.visual = visual(); r.dataset.cor = cor(); const f = () => { r.dataset.ceu = qual(agora()); }; f(); setInterval(f, 6e4); }
