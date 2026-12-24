// Entrar em duas etapas: além da senha, o código de 6 números do aplicativo autenticador (TOTP, RFC 6238). Opcional, cada pessoa liga a sua.
import crypto from 'node:crypto'; import { um, roda, agora, json, MARCA, Falha } from './db.mjs'; import { abre, fecha, digere } from './cofre.mjs'; import { qrCaminho } from './qr.mjs';
const ALFA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; const base32 = (b) => { let r = ''; let v = 0; let n = 0; for (const x of b) { v = (v << 8) | x; n += 8; while (n >= 5) { r += ALFA[(v >>> (n - 5)) & 31]; n -= 5; } v &= (1 << n) - 1; } return n ? r + ALFA[(v << (5 - n)) & 31] : r; };
export const codigoDe = (segredo, passo) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(passo)); const h = crypto.createHmac('sha1', segredo).update(c).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };
const passoAgora = () => Math.floor(Date.now() / 30e3); const igual = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** Aceita o relógio meio minuto fora. Devolve o passo usado, para o mesmo código não valer duas vezes. */
const bate = (segredo, codigo, depois = 0) => { for (const d of [0, -1, 1]) { const p = passoAgora() + d; if (p > depois && igual(codigoDe(segredo, p), codigo)) return p; } return 0; };
const novas = () => Array.from({ length: 10 }, () => { const s = base32(crypto.randomBytes(5)); return `${s.slice(0, 4)}-${s.slice(4)}`; }); const limpa = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
export const temEtapas = (id) => Boolean(um('SELECT 1 x FROM etapas_login WHERE usuario_id=?', id)); export const situacao = (id) => { const e = um('SELECT * FROM etapas_login WHERE usuario_id=?', id); return { ligada: Boolean(e), desde: e?.ligada_em || null, reservas: e ? json(e.reservas, []).length : 0 }; };
/** Código do aplicativo ou um dos de reserva, que só servem uma vez. */
export function confereEtapa(id, codigo) {
  const e = um('SELECT * FROM etapas_login WHERE usuario_id=?', id); if (!e) return true; const c = limpa(codigo);
  if (/^\d{6}$/.test(c)) { const p = bate(Buffer.from(abre(e.segredo), 'hex'), c, e.passo); return p > 0 && roda('UPDATE etapas_login SET passo=? WHERE usuario_id=? AND passo<?', p, id, p).changes === 1; }
  if (c.length !== 8) return false; const l = json(e.reservas, []); const h = digere(`${id}:${c}`); if (!l.includes(h)) return false; return roda('UPDATE etapas_login SET reservas=? WHERE usuario_id=? AND reservas=?', JSON.stringify(l.filter((x) => x !== h)), id, e.reservas).changes === 1;
}
const abertas = new Map();
export function comeca(u) { if (temEtapas(u.id)) throw new Falha('As duas etapas já estão ligadas.', 409); const s = crypto.randomBytes(20); abertas.set(u.id, { s, fim: Date.now() + 15 * 60e3 }); const chave = base32(s); const n = encodeURIComponent(MARCA.nome); return { chave: chave.match(/.{4}/g).join(' '), qr: qrCaminho(`otpauth://totp/${n}:${encodeURIComponent(u.email).slice(0, 90)}?secret=${chave}&issuer=${n}`) }; }
const guardaReservas = (id, l) => l.map((x) => digere(`${id}:${limpa(x)}`));
export function ligaEtapas(id, codigo) { const a = abertas.get(id); if (!a || a.fim < Date.now()) throw new Falha('Demorou demais. Comece de novo.', 410); const p = bate(a.s, limpa(codigo)); if (!p) throw new Falha('Código errado. Confira o aplicativo e a hora do celular.', 403); const r = novas(); roda('INSERT OR REPLACE INTO etapas_login (usuario_id,segredo,ligada_em,passo,reservas) VALUES (?,?,?,?,?)', id, fecha(a.s.toString('hex')), agora(), p, JSON.stringify(guardaReservas(id, r))); abertas.delete(id); return { reservas: r }; }
export function trocaReservas(id) { const r = novas(); if (!roda('UPDATE etapas_login SET reservas=? WHERE usuario_id=?', JSON.stringify(guardaReservas(id, r)), id).changes) throw new Falha('As duas etapas estão desligadas.', 409); return { reservas: r }; }
export const desligaEtapas = (id) => { roda('DELETE FROM etapas_login WHERE usuario_id=?', id); return situacao(id); };
