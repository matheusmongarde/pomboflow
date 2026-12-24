// Cópia de segurança sozinha, uma vez por dia. Cada cópia é uma pasta completa: banco, anexos e a chave que abre as senhas guardadas.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process'; import { DatabaseSync } from 'node:sqlite';
import { PASTA, ANEXOS, db, ajuste, guardaAjuste, Falha, naoAchei } from './db.mjs';

export const ONDE = path.resolve(process.env.PASTA_COPIAS || path.join(PASTA, 'copias')); const NOME = /^\d{4}-\d{2}-\d{2}-\d{6}$/; const DIA = 864e5;
const cfg = () => ({ ligada: true, dias: 7, semanas: 4, erro: '', ...ajuste('copias', {}) }); const guarda = (d) => guardaAjuste('copias', { ...cfg(), ...d });
const quando = (n) => Date.parse(`${n.slice(0, 10)}T${n.slice(11, 13)}:${n.slice(13, 15)}:${n.slice(15, 17)}Z`);
const lista = () => { try { return fs.readdirSync(ONDE).filter((n) => NOME.test(n) && fs.existsSync(path.join(ONDE, n, 'copia.json'))).sort().reverse(); } catch { return []; } };
const sobre = (n) => { try { return JSON.parse(fs.readFileSync(path.join(ONDE, n, 'copia.json'), 'utf8')); } catch { return {}; } };
export const situacao = () => { const c = cfg(); return { ligada: c.ligada, dias: c.dias, semanas: c.semanas, erro: c.erro, onde: ONDE, mesmo_disco: mesmoDisco(), copias: lista().map((n) => ({ nome: n, em: new Date(quando(n)).toISOString(), ...sobre(n) })) }; };
const mesmoDisco = () => { try { let p = ONDE; while (!fs.existsSync(p)) p = path.dirname(p); return fs.statSync(p).dev === fs.statSync(PASTA).dev; } catch { return true; } };
export function salvaCopias(d) { const c = {}; if (d.ligada !== undefined) c.ligada = Boolean(d.ligada); for (const [k, min, max] of [['dias', 1, 60], ['semanas', 0, 52]]) if (d[k] !== undefined) { const n = Number(d[k]); if (!Number.isInteger(n) || n < min || n > max) throw new Falha(`Use um número de ${min} a ${max}.`); c[k] = n; } guarda(c); return situacao(); }

/** Anexo nunca muda depois de guardado, então a cópia no mesmo disco aponta para o mesmo conteúdo e não ocupa de novo. */
async function levaAnexos(para, anterior) {
  await fs.promises.mkdir(para, { mode: 0o700 }); let n = 0; let bytes = 0;
  for (const x of await fs.promises.readdir(ANEXOS)) {
    const de = path.join(ANEXOS, x); const la = path.join(para, x); const st = await fs.promises.stat(de).catch(() => null); if (!st?.isFile()) continue;
    const velha = anterior && path.join(anterior, 'anexos', x); const igual = velha && (await fs.promises.stat(velha).catch(() => null))?.size === st.size;
    try { await fs.promises.link(igual ? velha : de, la); } catch { try { await fs.promises.copyFile(de, la); } catch (e) { if (e.code === 'ENOENT') continue; throw e; } } n++; bytes += st.size;
  }
  return { n, bytes };
}
let fazendo = null;
/** Só aparece na lista depois de pronta e conferida. */
export const fazCopia = (modo = 'sozinha') => (fazendo ||= copia(modo).finally(() => { fazendo = null; }));
async function copia(modo) {
  const nome = new Date().toISOString().slice(0, 19).replace('T', '-').replace(/:/g, ''); const meio = path.join(ONDE, `.fazendo-${crypto.randomBytes(4).toString('hex')}`);
  try {
    fs.mkdirSync(meio, { recursive: true, mode: 0o700 }); const tam = db.prepare('SELECT page_count*page_size n FROM pragma_page_count,pragma_page_size').get().n; const f = fs.statfsSync(ONDE); if (f.bavail * f.bsize < tam * 2 + 200e6) throw new Falha('Não cabe: falta espaço no disco para a cópia.', 507);
    const banco = path.join(meio, 'pomboflow.sqlite'); db.prepare('VACUUM INTO ?').run(banco); fs.chmodSync(banco, 0o600);
    const c = new DatabaseSync(banco, { readOnly: true }); let ok; try { ok = c.prepare('PRAGMA quick_check').get().quick_check; } finally { c.close(); } if (ok !== 'ok') throw new Falha('A cópia saiu com defeito e foi descartada. Tente de novo.', 500);
    const ult = lista()[0]; const a = await levaAnexos(path.join(meio, 'anexos'), ult && path.join(ONDE, ult)); fs.copyFileSync(path.join(PASTA, '.chave'), path.join(meio, '.chave')); fs.chmodSync(path.join(meio, '.chave'), 0o600);
    fs.writeFileSync(path.join(meio, 'copia.json'), JSON.stringify({ modo, bytes: fs.statSync(banco).size + a.bytes, anexos: a.n }), { mode: 0o600 }); fs.renameSync(meio, path.join(ONDE, nome)); guarda({ erro: '' }); arruma(); return { nome };
  } catch (e) { fs.rmSync(meio, { recursive: true, force: true }); const m = e instanceof Falha ? e.message : e.code === 'EACCES' || e.code === 'EPERM' ? 'Não posso escrever na pasta das cópias.' : e.code === 'ENOSPC' ? 'Não cabe: falta espaço no disco para a cópia.' : 'A cópia não deu certo. Veja o terminal do servidor.'; if (!(e instanceof Falha)) console.error('[cópia]', e.message); guarda({ erro: m }); throw new Falha(m, e.status || 500); }
}
/** Fica a mais nova de cada dia, nos últimos dias, e uma por semana antes disso. A mais nova nunca sai. */
export function sobram(nomes, { dias, semanas }, t = Date.now()) {
  const fica = new Set(nomes.slice(0, 1)); const d = new Set(); const s = new Set(); const uma = (g, k, max, n) => { if (!g.has(k) && g.size < max) { g.add(k); fica.add(n); } };
  for (const n of nomes) { const x = quando(n); if (t - x < DIA && nomes.indexOf(n) < 5) fica.add(n); uma(d, n.slice(0, 10), dias, n); uma(s, Math.floor((x / DIA + 3) / 7), semanas, n); } return fica;
}
function arruma() { const l = lista(); const fica = sobram(l, cfg()); for (const n of l) if (!fica.has(n)) fs.rmSync(path.join(ONDE, n), { recursive: true, force: true }); for (const n of fs.readdirSync(ONDE)) if (n.startsWith('.fazendo-') && Date.now() - fs.statSync(path.join(ONDE, n)).mtimeMs > DIA) fs.rmSync(path.join(ONDE, n), { recursive: true, force: true }); }
export function apagaCopia(n) { if (!NOME.test(n) || !lista().includes(n)) throw naoAchei('Cópia'); fs.rmSync(path.join(ONDE, n), { recursive: true, force: true }); return situacao(); }
let olhou = Date.now() - 36e5 + 60e3; // um minuto depois de ligar, e de hora em hora
export function passadaCopias(forca = false) { if (!forca && Date.now() - olhou < 36e5) return null; olhou = Date.now(); const u = lista()[0]; if (!cfg().ligada || fazendo || (u && Date.now() - quando(u) < DIA - 30 * 60e3)) return null; return fazCopia(); }
export const esperaCopia = () => fazendo?.catch(() => {});

// ── Baixar: a página pede com a senha e ganha um passe de um uso, que vale um minuto. ──
const passes = new Map();
export function passe(nome, usuario) { if (!lista().includes(nome)) throw naoAchei('Cópia'); for (const [k, p] of passes) if (p.fim < Date.now()) passes.delete(k); const t = crypto.randomBytes(24).toString('base64url'); passes.set(t, { nome, usuario, fim: Date.now() + 60e3 }); return { url: `/api/copias/baixar/${t}` }; }
export function baixa(t, usuario, res) {
  const p = passes.get(t); passes.delete(t); if (!p || p.fim < Date.now() || p.usuario !== usuario || !lista().includes(p.nome)) throw new Falha('Este link já foi usado ou venceu. Peça outro.', 410);
  const tar = spawn('tar', ['-czf', '-', '-C', ONDE, p.nome], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, COPYFILE_DISABLE: '1' } }); tar.on('error', () => { if (!res.headersSent) res.status(500).json({ message: 'Este servidor não tem o programa tar. Copie a pasta direto.' }); else res.destroy(); });
  tar.on('spawn', () => { res.set({ 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="pomboflow-${p.nome}.tgz"` }); tar.stdout.pipe(res, { end: false }); }); tar.on('close', (c) => (c === 0 ? res.end() : res.destroy())); res.on('close', () => tar.kill());
}
