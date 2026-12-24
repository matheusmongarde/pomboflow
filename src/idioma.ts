// Idioma da tela. O código é todo em português: na hora de montar, cada texto vira _t('texto') e aqui ele é trocado pelo do dicionário.
import { Fragment, createElement, type ReactNode } from 'react';
export const IDIOMAS = [['pt-BR', 'Português'], ['en', 'English'], ['es', 'Español']] as const; export type Idioma = (typeof IDIOMAS)[number][0]; const vale = (l: any): l is Idioma => IDIOMAS.some(([k]) => k === l);
const le = () => { try { return localStorage.getItem('idioma'); } catch { return null; } }; const salvo = le(); export const idioma: Idioma = vale(salvo) ? salvo : 'pt-BR';
/** Para data, número e dinheiro. */
export const LOCAL = { 'pt-BR': 'pt-BR', en: 'en-US', es: 'es-419' }[idioma]; let livro: Record<string, string> = {}; document.documentElement.lang = idioma;
export async function carregaIdioma() { try { if (idioma === 'en') livro = (await import('../idiomas/en.json')).default as any; else if (idioma === 'es') livro = (await import('../idiomas/es.json')).default as any; } catch { /* sem o dicionário, segue em português */ } }
/** Troca e abre a tela de novo: os textos fixos são lidos uma vez só, quando a página abre. */
export function trocaIdioma(l: string) { if (!vale(l) || l === idioma) return false; try { localStorage.setItem('idioma', l); if (localStorage.getItem('idioma') !== l) return false; } catch { return false; } location.reload(); return true; }
const acha = (k: string) => livro[k] ?? k;
export const _t = (k: string, v?: any[], antes = '', depois = '') => antes + (v ? acha(k).replace(/\{(\d+)\}/g, (x, i) => (i in v ? String(v[i]) : x)) : acha(k)) + depois;
export const _j = (k: string, v: ReactNode[], antes = '', depois = '') => createElement(Fragment, null, antes, ...acha(k).split(/(\{\d+\})/).map((x) => { const m = /^\{(\d+)\}$/.exec(x); return m ? v[Number(m[1])] : x; }), depois);
