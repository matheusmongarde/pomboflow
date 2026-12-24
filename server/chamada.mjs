// "Chamar outro sistema": monta o pedido, testa na tela, tenta de novo quando é passageiro e diz o que fazer com cada resposta.
import { linha, texto, Falha } from './db.mjs';
import { pegaDado } from './campos.mjs';

export const FAZ = { seguir: 'Seguir como sucesso', tentar: 'Tentar de novo', erro: 'Tratar como erro', parar: 'Parar e me mostrar' };
export const SE_FALHAR = { seguir: 'Seguir o fluxo', caminho: 'Ir por outro caminho', parar: 'Parar e me mostrar o erro' };
const n = (v, min, max, pad) => Math.min(max, Math.max(min, Math.round(Number(v)) || pad));
export function limpaChamada(p) {
  const nome = (v) => { const g = linha(v, 40).toLowerCase(); if (g && !/^[a-z][a-z0-9_]*$/.test(g)) throw new Falha('O nome para guardar a resposta usa só letras, números e _.'); return g; };
  return { metodo: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(p.metodo) ? p.metodo : 'POST', url: linha(p.url, 1000), cabecalhos: (Array.isArray(p.cabecalhos) ? p.cabecalhos : []).slice(0, 20).map((h) => ({ nome: linha(h?.nome, 60), valor: linha(h?.valor, 1000) })).filter((h) => h.nome), corpo: texto(p.corpo, 20000), guardar: nome(p.guardar) || 'resposta',
    se_falhar: SE_FALHAR[p.se_falhar] ? p.se_falhar : 'seguir', tempo: n(p.tempo, 1, 60, 15), tentativas: n(p.tentativas, 1, 8, 1), intervalo: n(p.intervalo, 5, 3600, 30),
    codigos: (Array.isArray(p.codigos) ? p.codigos : []).slice(0, 20).map((c) => { const codigo = String(c?.codigo || '').toLowerCase().trim(); if (!/^([1-5]\d\d|[1-5]xx)$/.test(codigo)) throw new Falha('O código da resposta é um número como 404, ou uma família como 5xx.'); return { codigo, faz: FAZ[c.faz] ? c.faz : 'erro' }; }),
    pegar: (Array.isArray(p.pegar) ? p.pegar : []).slice(0, 30).map((c) => ({ nome: nome(c?.nome), caminho: linha(c?.caminho, 300) })).filter((c) => c.nome && c.caminho) };
}
/** O que fazer com aquela resposta. A regra exata (404) ganha da família (4xx), que ganha do costume. */
export function decide(p, r) {
  const s = String(r.status || 0); const regra = (p.codigos || []).find((c) => c.codigo === s) || (p.codigos || []).find((c) => c.codigo === `${s[0]}xx`);
  return regra?.faz || (r.ok ? 'seguir' : !r.status || r.status === 408 || r.status === 429 || r.status >= 500 ? 'tentar' : 'erro');
}
/** Quanto esperar antes da próxima: dobra a cada vez, com um pouco de sorteio. Se o outro sistema pediu um tempo, vale o dele. */
export function espera(p, tentativa, cab = {}) {
  const pediu = String(cab['retry-after'] ?? ''); const s = /^\d{1,6}$/.test(pediu) ? Number(pediu) : pediu ? (Date.parse(pediu) - Date.now()) / 1000 : 0; const nosso = (p.intervalo || 30) * 2 ** (tentativa - 1) * (0.9 + Math.random() * 0.2);
  return Math.min(6 * 3600, Math.max(1, s > 0 ? s : nosso)) * 1000;
}
const anda = (o, c) => String(c).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean).reduce((a, k) => (Array.isArray(a) ? a[Number(k)] : pegaDado(a, k)), o);
export const pega = (p, corpo) => Object.fromEntries((p.pegar || []).map((c) => [c.nome, anda(corpo, c.caminho)]).filter(([, v]) => v !== undefined));
