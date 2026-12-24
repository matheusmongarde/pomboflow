import { useEffect, useId, useRef, useState } from 'react'; import { createAnimator, pointerGaze } from './open-bot-avatar/index.ts'; import { quadro } from './desenho';
const calmo = () => matchMedia('(prefers-reduced-motion: reduce)').matches; let mira: { x: number; y: number } | null = null; let ouvindo = false;
const ouve = () => { if (ouvindo) return; ouvindo = true; addEventListener('pointermove', (e) => { mira = { x: e.clientX, y: e.clientY }; }, { passive: true }); };
export type PropsPombo = { tamanho?: number; feliz?: boolean; carta?: boolean; bolsa?: boolean; voa?: boolean; dorme?: boolean; segue?: boolean; /** um desenho só, sem animação */ parado?: boolean; olha?: { x: number; y: number } | null; className?: string };
/** Pombo vivo: respira, pisca, segue o mouse e bate asa quando clicam. Fora da tela ou com "reduzir movimento", fica parado. */
export function Pombo({ tamanho = 140, feliz, carta, bolsa, voa, dorme, segue = true, parado, olha = null, className = '' }: PropsPombo) {
  const id = `p${useId().replace(/\W/g, '')}`; const r = useRef<SVGSVGElement>(null); const susto = useRef(0); const v = useRef({ feliz, carta, bolsa, voa, dorme, segue, olha }); v.current = { feliz, carta, bolsa, voa, dorme, segue, olha };
  useEffect(() => {
    const el = r.current!; const parar = parado || calmo(); const p0 = v.current; const base = { carta: p0.carta, bolsa: p0.bolsa, dorme: p0.dorme, pes: !p0.voa, mood: p0.feliz ? 'happy' as const : 'neutral' as const };
    if (parar) { el.innerHTML = quadro(id, { ...base, asa: p0.voa ? 0.8 : 0, reducedMotion: true, gaze: p0.olha || undefined }); return; }
    ouve(); const anim = createAnimator(); let f = 0, antes = 0, visivel = true, caixa = el.getBoundingClientRect(), medida = 0; const fase = Math.random() * 9;
    const passo = (t: number) => { f = requestAnimationFrame(passo); if (!visivel || t - antes < 30) return; antes = t; const p = v.current; if (t - medida > 500) { caixa = el.getBoundingClientRect(); medida = t; }
      const alvo = p.olha || (p.segue && !p.dorme && mira ? pointerGaze(mira, caixa, { x: 0.5, y: 0.3 }) : null); const s = t - susto.current; const pulo = susto.current && s < 1100; const mood = p.feliz || pulo ? 'happy' as const : 'neutral' as const; const a = anim.step({ now: t, mood, target: alvo, reducedMotion: false });
      const asa = p.voa ? 0.62 + 0.38 * Math.sin(t / 62) : pulo ? Math.max(0, Math.sin(s / 1100 * Math.PI)) * (0.7 + 0.3 * Math.sin(t / 48)) : 0;
      el.innerHTML = quadro(id, { ...a, time: t / 1000 + fase, mood, asa, carta: p.carta, bolsa: p.bolsa, dorme: p.dorme && !pulo, pes: !p.voa }); };
    const io = new IntersectionObserver((l) => { visivel = l[l.length - 1].isIntersecting; }); io.observe(el); f = requestAnimationFrame(passo); return () => { cancelAnimationFrame(f); io.disconnect(); };
  }, [id, parado, ...(parado ? [feliz, carta, bolsa, voa, dorme] : [])]);
  return <svg ref={r} className={`pombo ${className}`} viewBox="-16 -4 132 106" width={tamanho} height={Math.round((tamanho * 106) / 132)} aria-hidden="true" onClick={parado ? undefined : () => { susto.current = performance.now(); }} />;
}
/** Quando um e-mail sai, o pombo atravessa a tela com a carta. */
export const soltaPombo = () => dispatchEvent(new Event('pombo'));
export function Voo() { const [n, setN] = useState(0); useEffect(() => { let t: any; const f = () => { if (calmo()) return; setN((x) => x + 1); clearTimeout(t); t = setTimeout(() => setN(0), 2100); }; addEventListener('pombo', f); return () => { removeEventListener('pombo', f); clearTimeout(t); }; }, []); return n ? <div key={n} className="voo" aria-hidden="true"><Pombo tamanho={150} voa carta feliz olha={{ x: 0.7, y: -0.2 }} /></div> : null; }
/** Caminho do disparo: o pombo anda até a casa conforme as entregas terminam. */
export function Rota({ valor, rotulo }: { valor: number; rotulo: string }) { const v = Math.max(0, Math.min(1, valor)); const x = 34 + v * 210, y = 62 - Math.sin(v * Math.PI) * 30; return <svg className="rota" viewBox="0 0 320 92" role="img" aria-label={rotulo}><path d="M34 74Q150 14 266 74" pathLength={100} className="rota-t" /><path d="M34 74Q150 14 266 74" pathLength={100} className="rota-c" strokeDasharray={`${v * 100} 200`} /><circle cx="34" cy="74" r="6" className="rota-o" /><path d="M272 78V60L286 48L300 60V78Z" className="rota-casa" /><path d="M282 78V68H290V78" className="rota-porta" /><g transform={`translate(${x - 25} ${y - 32}) scale(.4)`} dangerouslySetInnerHTML={{ __html: QUIETO(v) }} /></svg>; }
let seq = 0; const QUIETO = (v: number) => quadro(`r${++seq}`, { reducedMotion: true, carta: v < 1, mood: v >= 1 ? 'happy' : 'neutral', asa: v > 0 && v < 1 ? 0.8 : 0, pes: !(v > 0 && v < 1) });
