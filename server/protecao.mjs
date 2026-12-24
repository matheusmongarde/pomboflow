// Cuidado com o que veio de fora: anexos, links e fotos.
import net from 'node:net'; import http from 'node:http'; import https from 'node:https'; import dns from 'node:dns';
import { linha } from './db.mjs';
import { ehPublico, rede } from './rede.mjs';

// ── Anexos ──
const PROGRAMA = /\.(exe|scr|com|pif|bat|cmd|js|jse|vbs|vbe|wsf|wsh|hta|msi|msp|mst|jar|ps1|psm1|lnk|url|reg|cpl|dll|sys|iso|img|vhdx?|apk|app|dmg|pkg|command|sh|desktop|chm|scf|gadget|application|appx|msix|xll|settingcontent-ms)$/i;
const MACRO = /\.(docm|dotm|xlsm|xltm|xlam|pptm|potm|ppam|ppsm)$/i;
/** Nomes dentro de um zip, lidos do índice do arquivo, sem descompactar nada. */
function dentroDoZip(b) {
  let f = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 65600); i--) if (b.readUInt32LE(i) === 0x06054b50) { f = i; break; } if (f < 0) return null;
  const nomes = []; let senha = false; let p = b.readUInt32LE(f + 16); const n = Math.min(b.readUInt16LE(f + 10), 5000);
  for (let k = 0; k < n && p + 46 <= b.length && b.readUInt32LE(p) === 0x02014b50; k++) { if (b.readUInt16LE(p + 8) & 1) senha = true; const t = b.readUInt16LE(p + 28); nomes.push(b.toString('utf8', p + 46, p + 46 + t)); p += 46 + t + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32); }
  return { nomes, senha };
}
const fim = (x) => { let k = x.length; while (k && (x[k - 1] === '.' || x[k - 1] === ' ')) k--; return x.slice(Math.max(0, k - 300), k); }; // só o final do nome diz o tipo
export function risco(nome, b) {
  const n = fim(String(nome || '').trim()); const m = b.subarray(0, 8); const perigo = (motivo) => ({ nivel: 'perigo', motivo }); const atencao = (motivo) => ({ nivel: 'atencao', motivo });
  if (/[\u202a-\u202e\u2066-\u2069]/.test(n)) return perigo('O nome foi disfarçado para esconder o tipo do arquivo.');
  if (PROGRAMA.test(n)) return perigo('É um programa. Se abrir, ele pode tomar conta do computador.');
  const mag = m.length >= 4 ? m.readUInt32BE(0) : 0; if ((m[0] === 0x4d && m[1] === 0x5a) || mag === 0x7f454c46 || [0xcafebabe, 0xfeedface, 0xfeedfacf, 0xcffaedfe, 0xcefaedfe].includes(mag) || (m[0] === 0x23 && m[1] === 0x21)) return perigo('É um programa disfarçado de outro tipo de arquivo.');
  if (mag === 0x504b0304 || mag === 0x504b0506) {
    const z = dentroDoZip(b); if (!z) return atencao('O arquivo compactado está estranho. Não deu para olhar dentro.');
    if (z.nomes.some((x) => PROGRAMA.test(fim(x)) && !/\.(docx|xlsx|pptx|odt|ods|odp)$/i.test(n))) return perigo('Tem um programa dentro deste arquivo compactado.');
    if (MACRO.test(n) || z.nomes.some((x) => /vbaProject\.bin$/i.test(x))) return atencao('Tem macros. Só abra se você esperava este arquivo, e não clique em "Habilitar conteúdo".');
    if (z.senha) return atencao('Compactado com senha: não dá para olhar dentro. É um truque comum para passar vírus.');
  } else if (mag === 0xd0cf11e0) { if (b.includes(Buffer.from('_VBA_PROJECT', 'utf16le'))) return atencao('Tem macros. Só abra se você esperava este arquivo, e não clique em "Habilitar conteúdo".'); }
  else if (mag === 0x52617221 || mag === 0x377abcaf || /\.(rar|7z|gz|tgz|bz2|xz|ace|cab)$/i.test(n)) return atencao('Compactado: não dá para olhar dentro por aqui.');
  if (/\.(s?html?|xhtml|svg|mht(ml)?)$/i.test(n)) return atencao('É uma página. Costuma ser usada para imitar telas de login. Não digite senha nela.');
  if (mag === 0x25504446 && /\/(JavaScript|JS|Launch|EmbeddedFile)\b/.test(b.toString('latin1'))) return atencao('Este PDF tenta executar algo ou traz outro arquivo dentro.');
  return { nivel: '', motivo: '' };
}
/** Antivírus de verdade, se a pessoa tiver o ClamAV: CLAMD=127.0.0.1:3310 ou CLAMD=/caminho/clamd.sock */
export function antivirus(b, onde = process.env.CLAMD) {
  if (!onde) return Promise.resolve(null); const m = /^(.+):(\d+)$/.exec(onde); const falhou = { nivel: 'atencao', motivo: 'O antivírus não respondeu, então este arquivo não foi conferido.' };
  return new Promise((ok) => {
    const s = m ? net.connect(Number(m[2]), m[1]) : net.connect(onde); let r = ''; s.setTimeout(30000, () => s.destroy(new Error('demorou'))); s.on('error', () => ok(falhou)); s.on('data', (d) => { r += d; });
    s.on('close', () => ok(/FOUND/.test(r) ? { nivel: 'perigo', motivo: `Vírus encontrado: ${linha(/stream: (.+) FOUND/.exec(r)?.[1], 100)}.` } : /stream: OK/.test(r) ? { nivel: '', motivo: '' } : falhou));
    s.on('connect', () => { s.write('zINSTREAM\0'); for (let i = 0; i < b.length; i += 65536) { const p = b.subarray(i, i + 65536); const t = Buffer.alloc(4); t.writeUInt32BE(p.length); s.write(t); s.write(p); } s.write(Buffer.alloc(4)); });
  });
}
export async function confereAnexo(nome, b) { const r = risco(nome, b); if (r.nivel === 'perigo') return r; const v = await antivirus(b); return v?.nivel ? v : r; }

// ── Links ──
const DUPLOS = /^(com|net|org|gov|edu|co|eng|adv|med|blog|art|ind|jus|mil|ac|ltd)$/;
export const raiz = (h) => { const p = String(h).toLowerCase().replace(/^www\./, '').split('.'); return p.slice(p.length > 2 && p.at(-1).length === 2 && DUPLOS.test(p.at(-2)) ? -3 : -2).join('.'); };
const solta = (t) => String(t || '').replace(/&#x([\da-f]{1,6});/gi, (_, n) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, 16)))).replace(/&#(\d{1,7});/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n)))).replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
const igual = (a, b) => { const n = (x) => { try { return new URL(solta(x).trim()).href; } catch { return solta(x).trim(); } }; return n(a) === n(b); };
/** O endereço precisa estar mesmo naquele e-mail: assim ninguém usa esta rota para outra coisa. */
export function estaNoEmail(m, u) {
  const e = (x) => igual(x.trim().replace(/^\/\//, 'https://'), u);
  for (const x of m.html.matchAll(/(?:href|src|background)\s{0,20}=\s{0,20}(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) if (e(x[1] ?? x[2] ?? x[3] ?? '')) return true;
  const b = m.html.toLowerCase(); for (let i = b.indexOf('url('), f = -1; i >= 0; i = b.indexOf('url(', i + 4)) { if (f < i) f = b.indexOf(')', i); if (f < 0) break; if (f - i < 4000 && e(m.html.slice(i + 4, f).trim().replace(/^(&quot;|["'])|(&quot;|["'])$/gi, ''))) return true; }
  return solta(m.texto).includes(u);
}
/** Os links de um HTML em passada única. Com expressão regular, um e-mail feito para isso parava o programa. */
function* links(h) {
  const b = h.toLowerCase(); let i = 0; let fecha = -1;
  while ((i = b.indexOf('<a', i)) >= 0) {
    i += 2; if (!/[\s/]/.test(b[i] || '')) continue; let q = ''; let f = i; for (; f < h.length; f++) { const c = h[f]; if (q) { if (c === q) q = ''; } else if (c === '>') break; else if ((c === '"' || c === "'") && /=\s{0,20}$/.test(h.slice(Math.max(0, f - 21), f))) q = c; }
    if (f >= h.length) return; const x = /(?:^|[\s/"'])href\s{0,20}=\s{0,20}(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(h.slice(i, f)); i = f + 1; if (!x) continue;
    if (fecha < i) fecha = b.indexOf('</a', i); yield { href: x[1] ?? x[2] ?? x[3], dentro: h.slice(i, fecha < 0 ? i + 2000 : Math.min(fecha, i + 2000)) };
  }
}
export function avaliaLink(u, m, pasta) {
  let x; try { x = new URL(u); } catch { return ['Este endereço está quebrado.']; } if (!['http:', 'https:'].includes(x.protocol)) return ['Este link não abre uma página comum.']; const r = []; const h = x.hostname;
  if (pasta === 'spam') r.push('Este e-mail está no spam.'); if (m.autenticacao?.dmarc === 'fail') r.push('Quem enviou pode não ser quem diz.');
  if (net.isIP(h.replace(/^\[|\]$/g, ''))) r.push('O link leva para um número, não para um site com nome.'); if (/(^|\.)xn--/.test(h)) r.push('O nome do site usa letras parecidas com outras. É um truque para imitar sites conhecidos.');
  if (x.username || x.password) r.push('O link tem um nome falso antes do endereço verdadeiro.'); if (PROGRAMA.test(x.pathname) && !/\.(com|app|url)$/i.test(x.pathname)) r.push('O link baixa um programa.');
  if (/^(bit\.ly|tinyurl\.com|t\.ly|is\.gd|cutt\.ly|encurtador\.com\.br|rebrand\.ly|goo\.gl|ow\.ly|shorturl\.at)$/i.test(h)) r.push('É um link encurtado: não dá para saber aonde ele leva.');
  for (const a of links(m.html)) {
    if (!igual(a.href, u)) continue; const t = solta(a.dentro.replace(/<[^<>]*>/g, '')).trim(); const v = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/?#:]|$)/i.exec(t); if (v && raiz(v[1]) !== raiz(h)) { r.push(`O texto mostra ${v[1].toLowerCase()}, mas o link leva para ${h}.`); break; }
  }
  return r;
}

// ── Fotos que moram na internet: quem busca é o servidor, sem cookie nem dados de quem está lendo ──
const vaiPublico = (h, op, ok) => dns.lookup(h, { all: true }, (e, l) => { if (e) return ok(e); if (!rede.aceitaInterno && l.some((x) => !ehPublico(x.address))) return ok(new Error('Endereço não permitido.')); op.all ? ok(null, l) : ok(null, l[0].address, l[0].family); });
export async function buscaFoto(u, { max = 10 * 1024 * 1024, ms = 12000 } = {}) {
  for (let n = 0; n < 5; n++) {
    const x = new URL(u); if (!['http:', 'https:'].includes(x.protocol)) throw new Error('Endereço não permitido.'); const ip = x.hostname.replace(/^\[|\]$/g, ''); if (net.isIP(ip) && !rede.aceitaInterno && !ehPublico(ip)) throw new Error('Endereço não permitido.');
    const r = await new Promise((sim, nao) => {
      const q = (x.protocol === 'https:' ? https : http).get(x, { lookup: vaiPublico, signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'Mozilla/5.0 (image proxy)', Accept: 'image/*' } }, (s) => {
        if (s.statusCode >= 300 && s.statusCode < 400 && s.headers.location) { s.resume(); return sim({ vai: new URL(s.headers.location, x).href }); } const tipo = String(s.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (s.statusCode !== 200 || !/^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml|x-icon|vnd\.microsoft\.icon)$/.test(tipo)) { s.destroy(); return nao(new Error('Não é uma foto.')); }
        const p = []; let t = 0; s.on('data', (d) => { t += d.length; if (t > max) s.destroy(new Error('Foto grande demais.')); else p.push(d); }); s.on('end', () => sim({ tipo, corpo: Buffer.concat(p) })); s.on('error', nao);
      }); q.on('error', nao);
    });
    if (!r.vai) return r; u = r.vai;
  }
  throw new Error('Redirecionamentos demais.');
}
