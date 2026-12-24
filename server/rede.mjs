// Consultas de DNS e a trava de endereço.
import dns from 'node:dns';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';

const r = new dns.promises.Resolver({ timeout: 4000, tries: 2 });
r.setServers(['1.1.1.1', '8.8.8.8']);
const VAZIO = new Set(['ENOTFOUND', 'ENODATA']);
const ou = (p, v) => p.catch((e) => { if (VAZIO.has(e.code)) return v; throw e; });

export const rede = {
  mx: (d) => ou(r.resolveMx(d), []),
  a: async (h) => (net.isIP(h) ? [h] : [...(await ou(r.resolve4(h), [])), ...(await ou(r.resolve6(h), []))]),
  txt: async (n) => (await ou(r.resolveTxt(n), [])).map((p) => p.join('')),
  ptr: (ip) => ou(r.reverse(ip), []),
  portaSaida: 25,
  aceitaInterno: false,
};

const PROIBIDOS = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]
  .forEach(([a, b]) => PROIBIDOS.addSubnet(a, b, 'ipv4'));
[['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2001:db8::', 32], ['64:ff9b::', 96], ['::', 96], ['64:ff9b:1::', 48], ['2001::', 23], ['2002::', 16], ['fec0::', 10], ['100::', 64]].forEach(([a, b]) => PROIBIDOS.addSubnet(a, b, 'ipv6'));
export function ehPublico(ip) {
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); if (m) ip = m[1];
  const v = net.isIP(ip); return v !== 0 && !PROIBIDOS.check(ip, v === 4 ? 'ipv4' : 'ipv6');
}
/** Endereço de metadados de nuvem: nunca, nem quando a rede interna é permitida. */
const METADADOS = new net.BlockList(); METADADOS.addSubnet('169.254.0.0', 16, 'ipv4'); METADADOS.addAddress('100.100.100.200', 'ipv4'); METADADOS.addSubnet('fe80::', 10, 'ipv6'); METADADOS.addAddress('fd00:ec2::254', 'ipv6'); METADADOS.addSubnet('64:ff9b::a9fe:0', 112, 'ipv6'); METADADOS.addSubnet('::a9fe:0', 112, 'ipv6'); METADADOS.addSubnet('2002:a9fe::', 32, 'ipv6');
export const ehMetadados = (ip) => { const v = net.isIP(ip); return v !== 0 && METADADOS.check(ip, v === 4 ? 'ipv4' : 'ipv6'); }; // a lista entende 169.254 escrito como IPv6

// Atrás do Cloudflare, quem bate na porta é sempre ele. O endereço de verdade vem num cabeçalho, que só vale se o pedido veio mesmo das faixas dele (cloudflare.com/ips).
const CLOUDFLARE = new net.BlockList();
['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22', '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32']
  .forEach((x) => { const [a, n] = x.split('/'); CLOUDFLARE.addSubnet(a, Number(n), a.includes(':') ? 'ipv6' : 'ipv4'); });
/** Quem está do outro lado, para contar tentativas. Em IPv6 conta a rede /64: uma pessoa só tem trilhões de endereços. */
export function quemPede(req) {
  let ip = String(req.ip || ''); const v = net.isIP(ip); const c = String(req.headers['cf-connecting-ip'] || ''); if (v && net.isIP(c) && CLOUDFLARE.check(ip, v === 4 ? 'ipv4' : 'ipv6')) ip = c;
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); if (m) return m[1]; if (net.isIP(ip) !== 6) return ip;
  const [a, b] = ip.split('%')[0].split('::'); const p = a ? a.split(':') : []; const r = b ? b.split(':') : []; if (b !== undefined) while (p.length + r.length < 8) p.push('0'); return `${[...p, ...r].slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(':')}::/64`;
}

/** POST com JSON, sem seguir redirecionamento e com tempo e tamanho limitados. */
export async function chama(url, { metodo = 'POST', corpo, cabecalhos = {}, ms = 10000 } = {}) {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Use um endereço http ou https.');
  const h = u.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(h) ? [h] : (await dns.promises.lookup(h, { all: true })).map((x) => x.address);
  if (ips.some(ehMetadados)) throw new Error('Endereço não permitido.');
  const res = await fetch(u, { method: metodo, redirect: 'manual', signal: AbortSignal.timeout(ms), headers: { ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...cabecalhos }, body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo) });
  const partes = []; let n = 0;
  if (res.body) for await (const p of res.body) { n += p.length; if (n > 20 * 1024 * 1024) throw new Error('Resposta grande demais.'); partes.push(p); }
  const t = Buffer.concat(partes).toString('utf8');
  let j = null; try { j = JSON.parse(t); } catch {}
  return { status: res.status, ok: res.ok, json: j, texto: t };
}

/** Pedido para um endereço escrito por quem usa o painel. A conferência é feita na hora de conectar, então não dá para trocar o DNS no meio e chegar na rede interna. */
export function pede(url, { metodo = 'GET', corpo, cabecalhos = {}, ms = 15000, max = 1024 * 1024, interno = false, so_status = false } = {}) {
  const u = new URL(url); if (!['http:', 'https:'].includes(u.protocol) || u.username) throw new Error('Use um endereço http ou https, sem usuário e senha.');
  const livre = interno || rede.aceitaInterno; const serve = (ip) => !ehMetadados(ip) && (livre || ehPublico(ip)); const h = u.hostname.replace(/^\[|\]$/g, ''); const nega = () => new Error('Esse endereço fica na rede interna. O dono pode liberar em Ajustes.');
  if (net.isIP(h) && !serve(h)) throw nega();
  const lookup = (n, op, ok) => dns.lookup(n, { all: true }, (e, l) => { if (e) return ok(e); if (!l.every((x) => serve(x.address))) return ok(nega()); op.all ? ok(null, l) : ok(null, l[0].address, l[0].family); });
  return new Promise((sim, nao) => {
    const b = corpo === undefined ? null : Buffer.from(corpo); const q = (u.protocol === 'https:' ? https : http).request(u, { method: metodo, lookup, signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'PomboFlow', Accept: 'application/json', ...(b ? { 'Content-Type': 'application/json', 'Content-Length': b.length } : {}), ...cabecalhos } }, (s) => {
      if (so_status) { s.on('error', () => {}); sim({ status: s.statusCode }); return s.destroy(); } const p = []; let t = 0; s.on('data', (d) => { t += d.length; if (t > max) s.destroy(new Error('Resposta grande demais.')); else p.push(d); }); s.on('error', nao);
      s.on('end', () => { const texto = Buffer.concat(p).toString('utf8'); let json = null; try { json = JSON.parse(texto); } catch {} sim({ status: s.statusCode, ok: s.statusCode >= 200 && s.statusCode < 300, json, texto, cabecalhos: s.headers }); });
    }); q.on('error', nao); q.end(b || undefined);
  });
}
