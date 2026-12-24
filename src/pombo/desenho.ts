// O pombo do correio. Volume, olhar, piscada e pulo: Open Bot Avatar (MIT, Dominik Scholz).
// Aqui ficam o contorno, as cores e o que o motor não tem: bico, colar, asas, pés e carta.
import { avatarFrame, type AvatarDefinition, type RenderOptions } from './open-bot-avatar/index.ts';

const CORPO = 'M50 9C62 9 71 18 71 30C71 36 72 40 76 46C83 55 86 63 84 71C81 84 67 91 50 91C33 91 19 84 16 71C14 63 17 55 24 46C28 40 29 36 29 30C29 18 38 9 50 9Z';
export const POMBO: AvatarDefinition = { version: 1, id: 'pombo', name: 'Pombo', body: { path: CORPO }, eyes: { x: 50, y: 28, spacing: 20, scale: 0.92 } };
export type Pose = RenderOptions & { /** 0 fechada, 1 aberta */ asa?: number; carta?: boolean; bolsa?: boolean; pes?: boolean; dorme?: boolean };
const TINTA = '#15161c', PENA = '#8c93b8', ASA = '#6f769e', BICO = '#f0834a';
const m = (x: readonly number[]) => `matrix(${x.map((n) => n.toFixed(3)).join(' ')})`; const f2 = (n: number) => n.toFixed(2);
function olho(k: any, dorme?: boolean) {
  if (dorme) return `<path d="M${f2((k.x || 0) - 1.5)} ${f2((k.y || 0) + (k.height || 0) * 0.6)}q3.600 3.600 7.200 0" fill="none" stroke="${TINTA}" stroke-width="2" stroke-linecap="round"/>`;
  if (k.shape === 'path') return `<path d="${k.d}" fill="${TINTA}"/>`;
  if (k.shape === 'arc') return `<path d="${k.d}" fill="none" stroke="${TINTA}" stroke-width="${f2(k.strokeWidth)}" stroke-linecap="round"/>`;
  const cx = k.x + k.width / 2, cy = k.y + k.height / 2, rx = k.width * 0.82, ry = Math.max(0.9, k.height * 0.42);
  return `<ellipse cx="${f2(cx)}" cy="${f2(cy)}" rx="${f2(rx)}" ry="${f2(ry)}" fill="${TINTA}"/>${ry > 2.4 ? `<circle cx="${f2(cx + rx * 0.3)}" cy="${f2(cy - ry * 0.4)}" r="${f2(rx * 0.34)}" fill="#fff"/>` : ''}`;
}
/** Um quadro em SVG (viewBox -16 -4 132 106). `id` precisa ser único na página. */
export function quadro(id: string, o: Pose = {}) {
  const f = avatarFrame(POMBO, { ...o, color: PENA }); const olhos = f.shapes.filter((s) => s.kind === 'eye') as any[]; const face: number[] = olhos[0]?.matrix || [1, 0, 0, 1, 0, 0]; const a = o.asa || 0;
  const defs = f.paths.map((d) => `<path id="${id}${d.id}" d="${d.d}"${d.evenOdd ? ' fill-rule="evenodd"' : ''}/>`).join('');
  const corpo = f.shapes.map((s: any) => (s.kind === 'slice' ? `<use href="#${id}${s.path}" transform="${m(s.matrix)}"/>` : '')).join('');
  const lado = (s: 1 | -1) => `<g transform="translate(${50 + s * (28 - a * 5)} 51) rotate(${f2(-s * a * 96)}) scale(${f2(s * (1 + a * 0.12))} ${f2(1 + a * 0.3)})"><path d="M-3 -5C8 -4 14 7 13 21C12.500 27 10 31 7 32.500C6 35 3 37 0 36.500C-2 33 -2 30 -3 27C-7 16 -8 3 -3 -5Z" fill="${ASA}"/><path d="M1 28C4 25 6.500 20 7.500 14M-2 20C1 17 3 13 4 7" stroke="#565c82" stroke-width="2.1" stroke-linecap="round" fill="none"/></g>`;
  const asas = lado(-1) + lado(1); const abertas = a > 0.25;
  const barriga = `<g clip-path="url(#${id}c)"><path d="M50 58C63 58 71 65 71 74C71 84 61 90 50 90C39 90 29 84 29 74C29 65 37 58 50 58Z" fill="#a9b0cf"/><path d="M20 38C38 49 62 49 80 38V50C62 60 38 60 20 50Z" fill="#7a63d8"/><path d="M20 43C38 55 62 55 80 43" stroke="#55c795" stroke-width="3.200" fill="none"/>${o.bolsa ? `<path d="M24 44L70 74" stroke="${TINTA}" stroke-width="3"/>` : ''}</g>${o.bolsa ? `<g transform="translate(63 74) rotate(6)"><rect x="-12" y="-8" width="24" height="17" rx="4" fill="#ff9d5c"/><path d="M-12 -4C-6 3 6 3 12 -4" stroke="${TINTA}" stroke-width="1.800" fill="none"/></g>` : ''}`;
  const carta = o.carta ? `<g transform="translate(50 51) rotate(-5)"><rect x="-16" y="-5" width="32" height="21" rx="3" fill="#fff"/><path d="M-13.500 -2.500L0 7L13.500 -2.500" stroke="${TINTA}" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cy="7.500" r="3.300" fill="#f0645f"/></g>` : '';
  const pes = o.pes === false ? '' : `<path d="M41 87V96M36.500 97.500L41 94.500L45.500 97.500M59 87V96M54.500 97.500L59 94.500L63.500 97.500" stroke="${BICO}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
  return `<defs>${defs}<clipPath id="${id}c"><path d="${CORPO}"/></clipPath></defs>${pes}<g transform="${m(f.root)}" fill="${PENA}">${abertas ? asas : ''}${corpo}<g transform="${m(face)}">${barriga}</g>${abertas ? '' : asas}<g transform="${m(face)}">${carta}<path d="M44.300 36.500C46 34.800 54 34.800 55.700 36.500C56.200 40 53 45.500 50 46.500C47 45.500 43.800 40 44.300 36.500Z" fill="${BICO}"/><path d="M50 36.800C46.500 38 43.500 36.600 44 34C44.500 31.800 48 31.900 50 34C52 31.900 55.500 31.800 56 34C56.500 36.600 53.500 38 50 36.800Z" fill="#fff"/></g>${olhos.map((s) => `<g transform="${m(s.matrix)}">${olho(s.mark, o.dorme)}</g>`).join('')}</g>`;
}
