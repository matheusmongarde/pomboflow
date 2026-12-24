// Feriados calculados aqui, sem consultar ninguém: nacionais, do estado e os que a empresa cadastrar.
// Servem para a agenda, para "próximo dia útil" e para não mandar e-mail em dia parado.
import { ajuste, guardaAjuste, linha, Falha } from './db.mjs';

const p2 = (n) => String(n).padStart(2, '0'); const iso = (d) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
/** Domingo de Páscoa (conta de Meeus). Sexta-feira Santa, Carnaval e Corpus Christi saem dela. */
export function pascoa(a) { const b = a % 19; const c = Math.floor(a / 100); const d = a % 100; const e = Math.floor(c / 4); const f = c % 4; const g = Math.floor((c + 8) / 25); const h = Math.floor((c - g + 1) / 3); const i = (19 * b + c - e - h + 15) % 30; const k = Math.floor(d / 4); const l = d % 4; const m = (32 + 2 * f + 2 * k - i - l) % 7; const n = Math.floor((b + 11 * i + 22 * m) / 451); const x = i + m - 7 * n + 114; return Date.UTC(a, Math.floor(x / 31) - 1, (x % 31) + 1); }
const FIXOS = { '01-01': 'Confraternização Universal', '04-21': 'Tiradentes', '05-01': 'Dia do Trabalho', '09-07': 'Independência', '10-12': 'Nossa Senhora Aparecida', '11-02': 'Finados', '11-15': 'Proclamação da República', '11-20': 'Consciência Negra', '12-25': 'Natal' };
/** Datas estaduais mais conhecidas. Cada estado muda a lei de vez em quando: a pessoa confere e tira o que não vale. */
export const ESTADOS = { AC: ['Acre', { '06-15': 'Aniversário do Acre' }], AL: ['Alagoas', { '09-16': 'Emancipação de Alagoas' }], AP: ['Amapá', { '09-13': 'Criação do Amapá' }], AM: ['Amazonas', { '09-05': 'Elevação do Amazonas' }], BA: ['Bahia', { '07-02': 'Independência da Bahia' }], CE: ['Ceará', { '03-25': 'Data Magna do Ceará' }], DF: ['Distrito Federal', { '11-30': 'Dia do Evangélico' }], ES: ['Espírito Santo', {}], GO: ['Goiás', {}], MA: ['Maranhão', { '07-28': 'Adesão do Maranhão' }], MT: ['Mato Grosso', {}], MS: ['Mato Grosso do Sul', { '10-11': 'Criação do Estado' }], MG: ['Minas Gerais', {}], PA: ['Pará', { '08-15': 'Adesão do Pará' }], PB: ['Paraíba', { '08-05': 'Fundação da Paraíba' }], PR: ['Paraná', {}], PE: ['Pernambuco', { '03-06': 'Revolução Pernambucana' }], PI: ['Piauí', { '10-19': 'Dia do Piauí' }], RJ: ['Rio de Janeiro', { '04-23': 'São Jorge' }], RN: ['Rio Grande do Norte', { '10-03': 'Mártires de Cunhaú e Uruaçu' }], RS: ['Rio Grande do Sul', { '09-20': 'Revolução Farroupilha' }], RO: ['Rondônia', { '01-04': 'Criação do Estado' }], RR: ['Roraima', { '10-05': 'Criação do Estado' }], SC: ['Santa Catarina', {}], SP: ['São Paulo', { '07-09': 'Revolução Constitucionalista' }], SE: ['Sergipe', { '07-08': 'Emancipação de Sergipe' }], TO: ['Tocantins', { '10-05': 'Criação do Estado' }] };
const PADRAO = { nacionais: true, facultativos: false, estado: '', tirados: [], meus: [] };
export const cfgFeriados = () => ({ ...PADRAO, ...ajuste('feriados', {}) });
const DATA = /^(\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export function salvaFeriados(d) {
  const c = cfgFeriados(); for (const k of ['nacionais', 'facultativos']) if (d[k] !== undefined) c[k] = Boolean(d[k]);
  if (d.estado !== undefined) { if (d.estado && !ESTADOS[d.estado]) throw new Falha('Estado desconhecido.'); c.estado = d.estado || ''; }
  if (d.tirados !== undefined) c.tirados = [...new Set((Array.isArray(d.tirados) ? d.tirados : []).map((x) => linha(x, 80)))].filter(Boolean).slice(0, 100);
  if (d.meus !== undefined) c.meus = (Array.isArray(d.meus) ? d.meus : []).slice(0, 200).map((x) => { const data = String(x?.data || ''); if (!DATA.test(data)) throw new Falha('Data do feriado inválida.'); return { data, nome: linha(x.nome, 80) || 'Feriado' }; });
  guardaAjuste('feriados', c); return cfgFeriados();
}
const guardados = new Map(); let chave = '';
/** Todos os do ano, em ordem. `tirado` continua na lista para a pessoa poder trazer de volta. */
export function feriadosDe(ano) {
  const c = cfgFeriados(); const k = JSON.stringify(c); if (k !== chave) { guardados.clear(); chave = k; } if (guardados.has(ano)) return guardados.get(ano);
  const l = []; const poe = (data, nome, tipo) => l.push({ data, nome, tipo, tirado: tipo !== 'meu' && c.tirados.includes(nome) }); const P = pascoa(ano); const move = (n) => iso(new Date(P + n * 864e5));
  if (c.nacionais) { for (const [d, n] of Object.entries(FIXOS)) poe(`${ano}-${d}`, n, 'nacional'); poe(move(-2), 'Sexta-feira Santa', 'nacional'); }
  if (c.facultativos) { poe(move(-48), 'Segunda de Carnaval', 'facultativo'); poe(move(-47), 'Carnaval', 'facultativo'); poe(move(-46), 'Quarta de Cinzas', 'facultativo'); poe(move(60), 'Corpus Christi', 'facultativo'); }
  for (const [d, n] of Object.entries(ESTADOS[c.estado]?.[1] || {})) poe(`${ano}-${d}`, n, 'estadual');
  for (const m of c.meus) if (m.data.length === 5) poe(`${ano}-${m.data}`, m.nome, 'meu'); else if (m.data.startsWith(`${ano}-`)) poe(m.data, m.nome, 'meu');
  l.sort((a, b) => a.data.localeCompare(b.data)); guardados.set(ano, l); return l;
}
/** Nome do feriado daquele dia (AAAA-MM-DD), ou nada. */
export const feriado = (dia) => feriadosDe(Number(dia.slice(0, 4))).find((x) => x.data === dia && !x.tirado)?.nome || '';
/** Segunda a sexta, menos feriado. */
export const diaUtil = (dia) => { const s = new Date(`${dia}T00:00:00Z`).getUTCDay(); return s > 0 && s < 6 && !feriado(dia); };
