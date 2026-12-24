// Senhas de SMTP e chaves DKIM ficam cifradas no banco (AES-256-GCM). A chave mora em data/.chave.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PASTA } from './db.mjs';

const arquivo = path.join(PASTA, '.chave');
if (!fs.existsSync(arquivo)) fs.writeFileSync(arquivo, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
const chave = Buffer.from(fs.readFileSync(arquivo, 'utf8').trim(), 'hex');

export function fecha(claro) {
  if (!claro) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chave, iv);
  const corpo = Buffer.concat([c.update(String(claro), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corpo]).toString('base64');
}
export function abre(cifrado) {
  if (!cifrado) return '';
  const b = Buffer.from(cifrado, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', chave, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
export const assina = (t) => crypto.createHmac('sha256', chave).update(t).digest('base64url').slice(0, 27);
export const confere = (t, s) => { const a = Buffer.from(assina(t)); const b = Buffer.from(String(s)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
export const digere = (t) => crypto.createHash('sha256').update(t).digest('hex');
