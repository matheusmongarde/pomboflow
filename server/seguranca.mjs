// Login por cookie para o painel; chave Bearer só para a API e o MCP. Um não abre a porta do outro.
import crypto from 'node:crypto'; import express from 'express'; import { passe } from './copias.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { PASTA, MARCA, um, todos, roda, novoId, agora, daqui, email, linha, Falha, tudoOuNada } from './db.mjs';
import { digere, assina, confere } from './cofre.mjs';
import { quemPede } from './rede.mjs'; import * as ET from './etapas.mjs'; import { idiomaDe, guardaIdioma } from './idioma.mjs';

const COOKIE = 'carteiro'; const porta = (req) => { const p = req.socket.localPort; return p === 4280 ? '' : `-${p}`; }; // o navegador divide os cookies de localhost entre as portas: sem isto, uma segunda instalação derruba a sessão da primeira
const nomeCookie = (req) => (req.secure ? '__Host-pomboflow' : COOKIE + porta(req)); // com HTTPS, "__Host-" impede outro subdomínio de plantar uma sessão aqui
const DIAS = 14 * 864e5;

const scrypt = (s, sal) => new Promise((ok, ruim) => crypto.scrypt(s, sal, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? ruim(e) : ok(k))));
export async function cifraSenha(s) {
  if (typeof s !== 'string' || s.length < 10 || s.length > 200) throw new Falha('A senha precisa ter pelo menos 10 caracteres.');
  const sal = crypto.randomBytes(16);
  return `${sal.toString('hex')}:${(await scrypt(s, sal)).toString('hex')}`;
}
async function confereSenha(s, guardada) {
  const [sal, h] = guardada.split(':');
  return crypto.timingSafeEqual(await scrypt(String(s).slice(0, 200), Buffer.from(sal, 'hex')), Buffer.from(h, 'hex'));
}
const FANTASMA = `${'00'.repeat(16)}:${'00'.repeat(64)}`;

// ── Ritmo por origem ──
const baldes = new Map();
export function ritmo(nome, max, ms, chaveDe = quemPede) {
  return (req, res, next) => {
    const k = `${nome}:${chaveDe(req)}`; const t = Date.now();
    let b = baldes.get(k);
    if (!b || b.fim < t) { b = { n: 0, fim: t + ms }; baldes.set(k, b); }
    if (++b.n > max) {
      res.set('Retry-After', String(Math.ceil((b.fim - t) / 1000)));
      return res.status(429).json({ statusCode: 429, name: 'rate_limit_exceeded', message: 'Muitas chamadas seguidas. Espere um pouco e tente de novo.' });
    }
    next();
  };
}
setInterval(() => { const t = Date.now(); for (const m of [baldes, erros]) for (const [k, b] of m) if (b.fim < t) m.delete(k); }, 60e3).unref();

// ── Código da primeira conta: num servidor aberto, só quem instalou consegue criar o dono ──
const arqCodigo = path.join(PASTA, 'codigo-instalacao.txt');
export function codigoInstalacao() {
  if (um('SELECT id FROM usuarios LIMIT 1')) { fs.rmSync(arqCodigo, { force: true }); return null; }
  if (!fs.existsSync(arqCodigo)) fs.writeFileSync(arqCodigo, crypto.randomBytes(5).toString('hex').toUpperCase(), { mode: 0o600 });
  return fs.readFileSync(arqCodigo, 'utf8').trim();
}
const deCasa = (req) => !process.env.ATRAS_DE_PROXY && !['x-real-ip', 'cf-connecting-ip', 'via', 'x-forwarded-host', 'x-forwarded-proto'].some((h) => req.headers[h]) && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.headers['x-forwarded-for'] && !req.headers.forwarded
  && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '');

// ── Esqueci a senha: o código aparece só na máquina onde o programa roda. Por e-mail não serve: a equipe e a IA leem a caixa. ──
const arqSenha = path.join(PASTA, 'codigo-senha.txt'); let pedido = null; fs.rmSync(arqSenha, { force: true });
const largaPedido = () => { pedido = null; fs.rmSync(arqSenha, { force: true }); };
function pedeCodigo(req) {
  if (!pedido || pedido.fim < Date.now()) {
    const codigo = crypto.randomBytes(5).toString('hex').toUpperCase(); pedido = { hash: digere(codigo), fim: Date.now() + 15 * 60e3, n: 0 };
    fs.writeFileSync(arqSenha, `Código para criar uma senha nova: ${codigo}\n\nVale por 15 minutos. Se não foi você que pediu, ignore.\n`, { mode: 0o600 }); console.log(`  Código para criar uma senha nova (15 minutos): ${codigo}`);
  }
  const mostra = process.platform === 'darwin' && process.env.NODE_ENV !== 'test' && !process.env.NODE_TEST_CONTEXT && deCasa(req); if (mostra) execFile('open', ['-t', arqSenha], () => {}); return { ok: true, abriu: mostra };
}
function usaCodigo(c) { const certo = pedido && pedido.fim > Date.now() && digere(texto2(c)) === pedido.hash; if (!certo) { if (pedido && ++pedido.n >= 20) largaPedido(); throw new Falha('Código errado ou vencido. Peça outro.', 403); } }

function abreSessao(req, res, usuario) {
  const t = crypto.randomBytes(32).toString('base64url');
  roda('DELETE FROM sessoes WHERE expira_em < ?', agora());
  roda('INSERT INTO sessoes VALUES (?,?,?)', digere(t), usuario.id, daqui(DIAS));
  res.cookie(nomeCookie(req), t, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: DIAS, path: '/' });
}
const pegaCookie = (req, n) => (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${n}=`))?.slice(n.length + 1) || '';
const tokenDe = (req) => pegaCookie(req, nomeCookie(req));

// ── Senha errada demais na mesma conta, venha de onde vier. O aparelho que já entrou antes tem conta separada: ninguém tranca você para fora. ──
const APARELHO = (req) => (req.secure ? '__Host-aparelho' : `aparelho${porta(req)}`); const erros = new Map(); const MAX_ERROS = 20; const JANELA = 15 * 60e3;
const provaAparelho = (u) => assina(`aparelho:${u.id}:${digere(u.senha)}`); // trocar a senha faz todo aparelho ser desconhecido de novo
const conhecido = (req, u) => { const [id, s] = pegaCookie(req, APARELHO(req)).split('.'); return Boolean(u && id === u.id && s && confere(`aparelho:${u.id}:${digere(u.senha)}`, s)); };
function lembraAparelho(req, res, u) { res.cookie(APARELHO(req), `${u.id}.${provaAparelho(u)}`, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: 180 * 864e5, path: '/' }); }
const errou = (k) => { const t = Date.now(); let b = erros.get(k); if (!b || b.fim < t) { b = { n: 0, fim: t + JANELA }; erros.set(k, b); } b.n++; };
const demais = (k) => { const b = erros.get(k); return Boolean(b && b.fim > Date.now() && b.n >= MAX_ERROS); };
export function usuarioDe(req) {
  const t = tokenDe(req);
  return t ? um('SELECT u.id,u.nome,u.email,u.papel FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id WHERE s.hash=? AND s.expira_em>?', digere(t), agora()) : null;
}
/** Pedido que muda algo só vale vindo da própria página. */
export function mesmaOrigem(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const o = req.headers.origin;
  let ok = req.headers['sec-fetch-site'] ? ['same-origin', 'none'].includes(req.headers['sec-fetch-site']) : true;
  if (o) { try { ok = new URL(o).host === req.headers.host; } catch { ok = false; } }
  if (!ok) return res.status(403).json({ message: 'Pedido vindo de outro site foi bloqueado.' });
  next();
}
export function exigeLogin(req, res, next) {
  const u = usuarioDe(req);
  if (!u) return res.status(401).json({ message: 'Entre para continuar.' });
  req.usuario = u; next();
}
export const soDono = (req, res, next) => (req.usuario?.papel === 'dono' ? next() : res.status(403).json({ message: 'Só quem é dono da conta pode fazer isso.' }));

// ── Chaves ──
export function criaChave(nome, escopo = 'tudo') {
  nome = linha(nome, 80); if (!nome) throw new Falha('Dê um nome para a chave.');
  if (!['tudo', 'enviar', 'ler'].includes(escopo)) throw new Falha('Permissão inválida.');
  const crua = `ct_${crypto.randomBytes(24).toString('base64url')}`;
  const id = novoId('chv');
  roda('INSERT INTO chaves (id,nome,prefixo,hash,escopo,criada_em) VALUES (?,?,?,?,?,?)', id, nome, crua.slice(0, 9), digere(crua), escopo, agora());
  return { id, nome, escopo, chave: crua };
}
export function exigeChave(req, res, next) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  if (!m) return res.status(401).json({ statusCode: 401, name: 'missing_api_key', message: 'Envie Authorization: Bearer <sua chave>.' });
  const c = um('SELECT id,nome,escopo,usada_em FROM chaves WHERE hash=? AND ativa=1', digere(m[1]));
  if (!c) return res.status(401).json({ statusCode: 401, name: 'invalid_api_key', message: 'Chave inválida ou desligada.' });
  if (!c.usada_em || Date.now() - Date.parse(c.usada_em) > 60e3) roda('UPDATE chaves SET usada_em=? WHERE id=?', agora(), c.id);
  req.chave = c; next();
}
export function podeChave(chave, precisa) {
  if (chave.escopo === 'tudo' || chave.escopo === precisa) return;
  throw new Falha(`Esta chave só tem permissão de "${chave.escopo}".`, 403, 'restricted_api_key');
}

export function rotasDeConta(app) {
  const freio = ritmo('entrar', 10, 10 * 60e3);
  app.get('/api/conta', (req, res) => {
    const instalado = Boolean(um('SELECT id FROM usuarios LIMIT 1'));
    const u = usuarioDe(req); res.json({ marca: MARCA, instalado, precisaCodigo: !instalado && !deCasa(req), usuario: u, idioma: idiomaDe(u) });
  });
  app.post('/api/conta/criar', mesmaOrigem, freio, async (req, res) => {
    const codigo = codigoInstalacao();
    if (!codigo) throw new Falha('A conta principal já existe. Entre com ela.', 409);
    if (!deCasa(req) && texto2(req.body?.codigo) !== codigo) throw new Falha('Código de instalação errado. Ele aparece no terminal onde o programa foi ligado.', 403);
    const u = { id: novoId('usr'), nome: linha(req.body?.nome, 80), email: email(req.body?.email) };
    if (!u.nome) throw new Falha('Diga seu nome.');
    const senha = await cifraSenha(req.body?.senha);
    tudoOuNada(() => {
      if (um('SELECT id FROM usuarios LIMIT 1')) throw new Falha('A conta principal já existe.', 409);
      roda("INSERT INTO usuarios VALUES (?,?,?,?,'dono',?)", u.id, u.nome, u.email, senha, agora());
    });
    codigoInstalacao(); lembraAparelho(req, res, { ...u, senha }); abreSessao(req, res, u); res.json({ ok: true });
  });
  app.post('/api/conta/entrar', mesmaOrigem, freio, async (req, res) => {
    const u = um('SELECT * FROM usuarios WHERE email=?', String(req.body?.email || '').trim().toLowerCase());
    const k = `${conhecido(req, u) ? 'aparelho' : 'conta'}:${digere(String(req.body?.email || '').trim().toLowerCase())}`; if (demais(k)) throw new Falha('Muitas senhas erradas nesta conta. Espere 15 minutos ou entre por um aparelho que você já usou.', 429);
    errou(k); // conta antes de conferir: vinte pedidos ao mesmo tempo não furam o limite
    if (!(await confereSenha(req.body?.senha || '', u?.senha || FANTASMA)) || !u) throw new Falha('E-mail ou senha não conferem.', 401);
    if (ET.temEtapas(u.id)) { // a senha certa sozinha não abre a sessão nem zera a conta dos erros
      const ke = `etapa:${u.id}:${conhecido(req, u) ? 'aparelho' : 'conta'}`; if (!String(req.body?.codigo || '').trim()) { erros.get(k).n--; return res.json({ falta: 'codigo' }); } if (demais(ke)) throw new Falha('Muitos códigos errados. Espere 15 minutos.', 429);
      errou(ke); if (!ET.confereEtapa(u.id, req.body.codigo)) throw new Falha('Código errado ou já usado. Espere o próximo.', 401, 'codigo'); erros.delete(ke);
    }
    erros.delete(k); lembraAparelho(req, res, u); abreSessao(req, res, u); res.json({ ok: true });
  });
  app.post('/api/conta/esqueci', mesmaOrigem, freio, (req, res) => { if (!um('SELECT id FROM usuarios LIMIT 1')) throw new Falha('Ainda não existe conta aqui. Crie a primeira.', 409); res.json(pedeCodigo(req)); });
  app.post('/api/conta/redefinir', mesmaOrigem, freio, async (req, res) => {
    usaCodigo(req.body?.codigo); const u = um('SELECT * FROM usuarios WHERE email=?', String(req.body?.email || '').trim().toLowerCase()); if (!u) throw new Falha(`Não existe conta com esse e-mail. A principal é ${um("SELECT email FROM usuarios WHERE papel='dono' LIMIT 1").email}.`, 404); // quem tem o código já é dono da máquina
    const nova = await cifraSenha(req.body?.nova); usaCodigo(req.body?.codigo); largaPedido(); roda('UPDATE usuarios SET senha=? WHERE id=?', nova, u.id); roda('DELETE FROM sessoes WHERE usuario_id=?', u.id); erros.delete(`conta:${digere(u.email)}`);
    if (ET.temEtapas(u.id)) return res.json({ falta: 'codigo' }); // o código do computador troca a senha, mas não pula a segunda etapa
    lembraAparelho(req, res, { ...u, senha: nova }); abreSessao(req, res, u); res.json({ ok: true });
  });
  app.post('/api/conta/sair', mesmaOrigem, (req, res) => { roda('DELETE FROM sessoes WHERE hash=?', digere(tokenDe(req))); res.clearCookie(nomeCookie(req), { path: '/', secure: req.secure }); res.json({ ok: true }); });
  app.post('/api/conta/sair-dos-outros', mesmaOrigem, exigeLogin, (req, res) => res.json({ n: roda('DELETE FROM sessoes WHERE usuario_id=? AND hash<>?', req.usuario.id, digere(tokenDe(req))).changes }));
  app.post('/api/conta/senha', mesmaOrigem, exigeLogin, freio, async (req, res) => {
    const u = um('SELECT * FROM usuarios WHERE id=?', req.usuario.id);
    if (!(await confereSenha(req.body?.atual || '', u.senha))) throw new Falha('A senha atual não confere.', 403);
    const nova = await cifraSenha(req.body?.nova);
    roda('UPDATE usuarios SET senha=? WHERE id=?', nova, u.id); roda('DELETE FROM sessoes WHERE usuario_id=?', u.id);
    lembraAparelho(req, res, { ...u, senha: nova }); abreSessao(req, res, u); res.json({ ok: true });
  });
  app.put('/api/conta/idioma', mesmaOrigem, exigeLogin, (req, res) => res.json(guardaIdioma(req.usuario, req.body || {})));
  const provaSenha = async (req) => { const u = um('SELECT * FROM usuarios WHERE id=?', req.usuario.id); const k = `prova:${u.id}`; if (demais(k)) throw new Falha('Muitas senhas erradas. Espere 15 minutos.', 429); errou(k); if (!(await confereSenha(req.body?.senha || '', u.senha))) throw new Falha('A senha não confere.', 403); erros.delete(k); };
  const provaTudo = async (req) => { await provaSenha(req); const k = `etapa:${req.usuario.id}:dentro`; if (demais(k)) throw new Falha('Muitos códigos errados. Espere 15 minutos.', 429); errou(k); if (!ET.confereEtapa(req.usuario.id, req.body?.codigo)) throw new Falha('Código errado ou já usado. Espere o próximo.', 403); erros.delete(k); };
  app.get('/api/conta/etapas', exigeLogin, (req, res) => res.json(ET.situacao(req.usuario.id)));
  app.post('/api/conta/etapas/comeca', mesmaOrigem, exigeLogin, async (req, res) => { await provaSenha(req); res.json(ET.comeca(req.usuario)); });
  app.post('/api/conta/etapas/liga', mesmaOrigem, exigeLogin, (req, res) => { const k = `etapa:${req.usuario.id}:liga`; if (demais(k)) throw new Falha('Muitos códigos errados. Espere 15 minutos.', 429); errou(k); const r = ET.ligaEtapas(req.usuario.id, req.body?.codigo); erros.delete(k); roda('DELETE FROM sessoes WHERE usuario_id=? AND hash<>?', req.usuario.id, digere(tokenDe(req))); res.json(r); });
  app.post('/api/conta/etapas/reservas', mesmaOrigem, exigeLogin, async (req, res) => { await provaTudo(req); res.json(ET.trocaReservas(req.usuario.id)); });
  app.post('/api/conta/etapas/desliga', mesmaOrigem, exigeLogin, async (req, res) => { await provaTudo(req); res.json(ET.desligaEtapas(req.usuario.id)); });
  app.post('/api/copias/:nome/passe', mesmaOrigem, exigeLogin, soDono, express.json({ limit: '2kb' }), async (req, res) => { if (ET.temEtapas(req.usuario.id)) await provaTudo(req); else await provaSenha(req); res.json(passe(req.params.nome, req.usuario.id)); });
  app.get('/api/equipe', exigeLogin, (_q, res) => res.json(todos('SELECT id,nome,email,papel,criado_em FROM usuarios ORDER BY criado_em')));
  app.post('/api/equipe', mesmaOrigem, exigeLogin, soDono, async (req, res) => {
    const e = email(req.body?.email); const nome = linha(req.body?.nome, 80); if (!nome) throw new Falha('Diga o nome.');
    if (um('SELECT id FROM usuarios WHERE email=?', e)) throw new Falha('Já existe alguém com esse e-mail.', 409);
    roda("INSERT INTO usuarios VALUES (?,?,?,?,'equipe',?)", novoId('usr'), nome, e, await cifraSenha(req.body?.senha), agora()); res.json({ ok: true });
  });
  app.delete('/api/equipe/:id', mesmaOrigem, exigeLogin, soDono, (req, res) => {
    if (req.params.id === req.usuario.id) throw new Falha('Você não pode remover a própria conta.');
    roda("DELETE FROM usuarios WHERE id=? AND papel<>'dono'", req.params.id); res.json({ ok: true });
  });
}
const texto2 = (v) => String(v || '').trim().toUpperCase();
