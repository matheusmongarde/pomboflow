// Servidor próprio: chaves DKIM, os registros que a pessoa cola no DNS e a conferência de cada um.
import crypto from 'node:crypto';
import net from 'node:net';
import { spf } from 'mailauth/lib/spf';
import { um, todos, roda, novoId, agora, json, linha, ajuste, guardaAjuste, Falha, naoAchei } from './db.mjs';
import { fecha, abre } from './cofre.mjs';
import { rede, ehPublico } from './rede.mjs';

const DOM = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
export function dominioLimpo(v) { const d = String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '').replace(/\.$/, ''); if (!DOM.test(d)) throw new Falha(`Domínio inválido: "${linha(v, 80)}".`); return d; }

export const servidor = () => ({ host: '', ip: '', receber: false, porta: 2525, certificado: '', chave: '', ...ajuste('servidor', {}) });
export const conexaoPropria = () => um("SELECT * FROM conexoes WHERE tipo='proprio'");
export function salvaServidor(d) {
  const a = servidor(); const n = { ...a };
  if (d.host !== undefined) n.host = dominioLimpo(d.host);
  if (d.ip !== undefined) { n.ip = String(d.ip).trim(); if (!net.isIP(n.ip) || (!ehPublico(n.ip) && !rede.aceitaInterno)) throw new Falha('Use o IP público da VPS (não o IP da rede interna).'); }
  if (d.receber !== undefined) n.receber = Boolean(d.receber);
  if (d.porta !== undefined) { n.porta = Number(d.porta); if (!Number.isInteger(n.porta) || n.porta < 1 || n.porta > 65535) throw new Falha('Porta inválida.'); }
  if (d.certificado !== undefined) n.certificado = linha(d.certificado, 400);
  if (d.chave !== undefined) n.chave = linha(d.chave, 400);
  if (!n.host || !n.ip) throw new Falha('Preencha o nome do servidor e o IP público.');
  guardaAjuste('servidor', n);
  if (!conexaoPropria()) roda("INSERT INTO conexoes (id,nome,tipo,criada_em) VALUES (?,'Servidor próprio','proprio',?)", novoId('con'), agora());
  if (a.ip !== n.ip || a.host !== n.host) roda('UPDATE dominios SET pronto=0');
  return n;
}
const vivo = (d) => d && { ...d, dkim_privada: undefined, dns: json(d.dns, {}), pronto: Boolean(d.pronto) };
export const listaDominios = () => todos('SELECT * FROM dominios ORDER BY criado_em').map((d) => ({ ...vivo(d), registros: registros(d) }));
export function pegaDominio(id) { const d = um('SELECT * FROM dominios WHERE id=?1 OR dominio=?1', id); if (!d) throw naoAchei('Domínio'); return { ...vivo(d), registros: registros(d) }; }
export function criaDominio(nome) {
  const dominio = dominioLimpo(nome); const c = conexaoPropria();
  if (!c) throw new Falha('Primeiro configure o servidor próprio (nome e IP).');
  if (um('SELECT id FROM dominios WHERE dominio=?', dominio)) throw new Falha('Esse domínio já está cadastrado.', 409);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const id = novoId('dom');
  roda('INSERT INTO dominios (id,dominio,conexao_id,seletor,dkim_privada,dkim_publica,criado_em) VALUES (?,?,?,?,?,?,?)', id, dominio, c.id, `ct${crypto.randomBytes(3).toString('hex')}`, fecha(privateKey), publicKey.toString('base64'), agora());
  return pegaDominio(id);
}
export function apagaDominio(id) {
  const d = pegaDominio(id); if (todos('SELECT email FROM remetentes').some((r) => r.email.endsWith(`@${d.dominio}`))) throw new Falha('Apague antes os endereços deste domínio.', 409);
  roda('DELETE FROM dominios WHERE id=?', d.id);
}
export function dkimDe(dominio) { const d = um('SELECT * FROM dominios WHERE dominio=?', dominio); return d && { domainName: d.dominio, keySelector: d.seletor, privateKey: abre(d.dkim_privada) }; }

/** Junta o nosso IP num SPF que já existe, em vez de mandar criar um segundo (dois SPF anulam os dois). */
export function juntaSpf(existente, ip) {
  const m = `${net.isIPv6(ip) ? 'ip6' : 'ip4'}:${ip}`;
  if (!existente) return `v=spf1 ${m} -all`;
  const p = existente.trim().split(/\s+/); if (p.includes(m)) return existente.trim();
  const i = p.findIndex((x) => /^([-~?+]?all$|redirect=)/i.test(x)); p.splice(i < 0 ? p.length : i, 0, m); return p.join(' ');
}
function registros(d) {
  const s = servidor(); const st = json(d.dns, {}); const curto = (n) => (n === d.dominio ? '@' : n.endsWith(`.${d.dominio}`) ? n.slice(0, -d.dominio.length - 1) : n);
  const l = [
    { id: 'spf', tipo: 'TXT', nome: d.dominio, valor: juntaSpf(st.spf?.atual, s.ip), para: 'Diz que o seu servidor pode mandar e-mail por este domínio.', obrigatorio: true },
    { id: 'dkim', tipo: 'TXT', nome: `${d.seletor}._domainkey.${d.dominio}`, valor: `v=DKIM1; k=rsa; p=${d.dkim_publica}`, para: 'Assinatura que prova que o e-mail não foi mexido no caminho.', obrigatorio: true },
    { id: 'dmarc', tipo: 'TXT', nome: `_dmarc.${d.dominio}`, valor: st.dmarc?.atual || 'v=DMARC1; p=none', para: 'Diz ao Gmail e ao Outlook o que fazer com quem finge ser você.', obrigatorio: true },
    { id: 'a', tipo: s.ip.includes(':') ? 'AAAA' : 'A', nome: s.host, valor: s.ip, para: 'O endereço do servidor. No Cloudflare, deixe a nuvem cinza.', obrigatorio: true },
    { id: 'mx', tipo: 'MX', nome: d.dominio, valor: s.host, prioridade: 10, para: 'Só para receber. Troca quem recebe os e-mails do domínio: não mexa se você já usa outro provedor de caixa de entrada.', obrigatorio: false },
    { id: 'ptr', tipo: 'PTR', nome: s.ip, valor: s.host, para: 'Não é no DNS do domínio: é no painel da VPS, no campo "DNS reverso".', obrigatorio: false },
  ];
  return l.map((r) => ({ ...r, curto: r.id === 'ptr' ? r.nome : curto(r.nome), ...(st[r.id] || { ok: null, achado: '' }) }));
}
const chaveP = (t) => /(?:^|;)\s*p=([^;]*)/.exec(t)?.[1].replace(/\s+/g, '') || '';
export async function confereDominio(id) {
  const d = um('SELECT * FROM dominios WHERE id=?1 OR dominio=?1', id); if (!d) throw naoAchei('Domínio'); const s = servidor();
  const tenta = async (fn) => { try { return await fn(); } catch (e) { return { ok: null, achado: '', dica: `Não consegui consultar o DNS agora (${e.code || 'erro'}). Tente de novo.` }; } };
  const [rspf, dkim, dmarc, a, mx, ptr] = await Promise.all([
    tenta(async () => {
      const t = (await rede.txt(d.dominio)).filter((x) => /^v=spf1(\s|$)/i.test(x));
      if (!t.length) return { ok: false, achado: '', dica: 'Ainda não existe. Crie o registro.' };
      if (t.length > 1) return { ok: false, achado: t.join('  |  '), atual: t[0], dica: 'Existem dois SPF. Apague um: com dois, nenhum vale.' };
      const resolver = async (n, tipo) => { const v = tipo === 'TXT' ? (await rede.txt(n)).map((x) => [x]) : tipo === 'MX' ? await rede.mx(n) : tipo === 'PTR' ? await rede.ptr(n) : (await rede.a(n)).filter((x) => net.isIP(x) === (tipo === 'AAAA' ? 6 : 4)); if (!v.length) throw Object.assign(new Error('vazio'), { code: 'ENOTFOUND' }); return v; };
      const r = await spf({ sender: `teste@${d.dominio}`, ip: s.ip, helo: s.host, mta: s.host, resolver });
      const ok = r?.status?.result === 'pass'; return { ok, achado: t[0], atual: t[0], dica: ok ? '' : 'Existe, mas não autoriza o IP do seu servidor. Edite para o valor abaixo.' };
    }),
    tenta(async () => { const n = `${d.seletor}._domainkey.${d.dominio}`; const t = (await rede.txt(n)).find((x) => /p=/.test(x)) || '';
      if (!t && (await rede.txt(`${n}.${d.dominio}`)).length) return { ok: false, achado: '', dica: `O domínio ficou repetido no nome. No seu painel, escreva só "${d.seletor}._domainkey".` };
      const ok = chaveP(t) === d.dkim_publica; return { ok, achado: t, dica: ok ? '' : t ? 'A chave está diferente. Copie de novo, inteira.' : 'Ainda não existe. Crie o registro.' }; }),
    tenta(async () => { const t = (await rede.txt(`_dmarc.${d.dominio}`)).filter((x) => /^v=DMARC1/i.test(x)); return { ok: t.length === 1, achado: t.join('  |  '), atual: t[0], dica: t.length > 1 ? 'Existem dois DMARC. Deixe só um.' : t.length ? '' : 'Ainda não existe. Crie o registro.' }; }),
    tenta(async () => { const t = await rede.a(s.host); const ok = t.includes(s.ip); return { ok, achado: t.join(', '), dica: ok ? '' : t.length ? 'Aponta para outro IP. No Cloudflare, confira se a nuvem está cinza.' : 'Ainda não existe. Crie o registro.' }; }),
    tenta(async () => { const t = (await rede.mx(d.dominio)).sort((x, y) => x.priority - y.priority); const alvo = t[0]?.exchange?.toLowerCase().replace(/\.$/, ''); const ok = alvo === s.host || Boolean(alvo && (await rede.a(alvo).catch(() => [])).includes(s.ip)); return { ok, achado: t.map((x) => `${x.priority} ${x.exchange}`).join(', '), dica: ok ? '' : t.length ? 'Hoje outro servidor recebe os e-mails deste domínio.' : 'Sem MX, ninguém consegue te responder neste domínio.' }; }),
    tenta(async () => { const t = await rede.ptr(s.ip); const ok = t.some((x) => x.toLowerCase().replace(/\.$/, '') === s.host); return { ok, achado: t.join(', '), dica: ok ? '' : 'Peça ou ajuste no painel da VPS. Sem isso, Gmail e Outlook desconfiam mais.' }; }),
  ]);
  const st = { spf: rspf, dkim, dmarc, a, mx, ptr }; const pronto = Boolean(rspf.ok && dkim.ok && dmarc.ok && a.ok);
  roda('UPDATE dominios SET dns=?, pronto=?, conferido_em=? WHERE id=?', JSON.stringify(st), pronto ? 1 : 0, agora(), d.id);
  return pegaDominio(d.id);
}
/** A maioria das VPS nasce com a saída na porta 25 fechada. Aqui a pessoa descobre antes de tentar enviar. */
export function testaPorta25(host = 'gmail-smtp-in.l.google.com') {
  return new Promise((ok) => {
    const s = net.connect({ host, port: 25 }); const fim = (r) => { s.destroy(); ok(r); };
    s.setTimeout(8000, () => fim({ ok: false, dica: 'A saída pela porta 25 está fechada. Peça a liberação ao suporte da VPS, ou use uma conexão SMTP.' }));
    s.once('data', (b) => fim({ ok: /^220/.test(b), dica: '' })); s.once('error', () => fim({ ok: false, dica: 'A saída pela porta 25 está fechada nesta máquina. Internet de casa quase sempre bloqueia; teste na VPS.' }));
  });
}
