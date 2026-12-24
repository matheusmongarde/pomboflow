// Regras da empresa que a pessoa liga e muda em Ajustes.
import { ajuste, guardaAjuste, Falha } from './db.mjs';
import { feriado } from './feriados.mjs';
const PADRAO = { fotos: 'sempre', folga_disparo: 24, horario: true, hora_de: 8, hora_ate: 20, fim_de_semana: true, em_feriado: true, espelho: true, prazos: true, esfria: 14, rede_interna: false, rastreio: 'tudo' };
export const regras = () => ({ ...PADRAO, ...ajuste('regras', {}) });
export function salvaRegras(d) {
  const r = regras(); if (d.fotos !== undefined) r.fotos = d.fotos === 'perguntar' ? 'perguntar' : 'sempre'; const n = (v, min, max, nome) => { const x = Number(v); if (!Number.isInteger(x) || x < min || x > max) throw new Falha(`${nome}: use um número de ${min} a ${max}.`); return x; };
  if (d.folga_disparo !== undefined) r.folga_disparo = n(d.folga_disparo, 0, 720, 'Folga entre disparos'); if (d.horario !== undefined) r.horario = Boolean(d.horario); if (d.fim_de_semana !== undefined) r.fim_de_semana = Boolean(d.fim_de_semana);
  for (const k of ['espelho', 'prazos', 'rede_interna', 'em_feriado']) if (d[k] !== undefined) r[k] = Boolean(d[k]);
  if (d.rastreio !== undefined) r.rastreio = ['tudo', 'disparos', 'nada'].includes(d.rastreio) ? d.rastreio : 'tudo';
  if (d.esfria !== undefined) r.esfria = n(d.esfria, 0, 365, 'Dias para avisar que esfriou');
  if (d.hora_de !== undefined) r.hora_de = n(d.hora_de, 0, 23, 'Horário de início'); if (d.hora_ate !== undefined) r.hora_ate = n(d.hora_ate, 1, 24, 'Horário de fim'); if (r.hora_ate <= r.hora_de) throw new Falha('O fim do horário precisa ser depois do início.'); guardaAjuste('regras', r); return r;
}
/** Se agora não é hora de mandar, devolve quando será. Dentro do horário, devolve nada. */
export function proximoHorario(de = Date.now()) {
  const r = regras(); if (!r.horario) return undefined; const f = new Intl.DateTimeFormat('en-US', { timeZone: ajuste('fuso', 'America/Sao_Paulo'), year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', hourCycle: 'h23', weekday: 'short' });
  const pode = (t) => { const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value])); return Number(p.hour) >= r.hora_de && Number(p.hour) < r.hora_ate && (r.fim_de_semana || !['Sat', 'Sun'].includes(p.weekday)) && (r.em_feriado || !feriado(`${p.year}-${p.month}-${p.day}`)); };
  if (pode(de)) return undefined; let t = Math.ceil(de / 9e5) * 9e5; for (let k = 0; k < 1500 && !pode(t); k++) t += 9e5; return new Date(t).toISOString();
}
