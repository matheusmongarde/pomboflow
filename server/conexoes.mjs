// Por onde o e-mail sai: servidor próprio (direto no destino), SMTP de qualquer provedor, ou modo treino.
import { limpaAssinatura, textoAssinatura } from './assinatura.mjs';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { um, todos, roda, novoId, agora, json, linha, texto, email, Falha, naoAchei, tudoOuNada } from './db.mjs';
import { fecha, abre } from './cofre.mjs';

export const PROVEDORES = [
  { id: 'gmail', nome: 'Gmail', smtp: ['smtp.gmail.com', 465], imap: ['imap.gmail.com', 993], ajuda: 'O Gmail não aceita a senha normal aqui. Crie uma senha de app de 16 letras e cole abaixo.', link: ['Criar senha de app', 'https://myaccount.google.com/apppasswords'] },
  { id: 'hostinger', nome: 'Hostinger', smtp: ['smtp.hostinger.com', 465], imap: ['imap.hostinger.com', 993], ajuda: 'O usuário é o e-mail completo e a senha é a da caixa de e-mail.' },
  { id: 'zoho', nome: 'Zoho Mail', smtp: ['smtp.zoho.com', 465], imap: ['imap.zoho.com', 993], ajuda: 'Com verificação em duas etapas ligada, crie uma senha específica de aplicativo.' },
  { id: 'titan', nome: 'Titan', smtp: ['smtp.titan.email', 465], imap: ['imap.titan.email', 993], ajuda: 'Libere o acesso de aplicativos de terceiros no painel do Titan.' },
  { id: 'brevo', nome: 'Brevo', smtp: ['smtp-relay.brevo.com', 587], imap: null, ajuda: 'Só envia. A senha é a chave SMTP, não a senha da conta.' },
  { id: 'resend', nome: 'Resend', smtp: ['smtp.resend.com', 465], imap: null, ajuda: 'Só envia. O usuário é "resend" e a senha é a chave da API.' },
  { id: 'outro', nome: 'Outro SMTP', smtp: ['', 587], imap: null, ajuda: 'Peça ao provedor o servidor, a porta, o usuário e a senha.' },
];
const vivo = (c) => c && { ...c, config: json(c.config, {}), imap_estado: json(c.imap_estado, {}), segredo: undefined, tem_senha: Boolean(c.segredo), ativa: Boolean(c.ativa) };
export const listaConexoes = () => todos('SELECT * FROM conexoes ORDER BY criada_em').map(vivo);
export function pegaConexao(id) { const c = vivo(um('SELECT * FROM conexoes WHERE id=?', id)); if (!c) throw naoAchei('Conexão'); return c; }
export const senhaDe = (id) => abre(um('SELECT segredo FROM conexoes WHERE id=?', id)?.segredo || '');
const porta = (v, p) => { const n = Number(v || p); if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Falha('Porta inválida.'); return n; };
const DE_CASA = /^(localhost|127\.0\.0\.1|::1)$/;

export function salvaSmtp(d, id) {
  const a = id ? pegaConexao(id) : null;
  if (a && a.tipo !== 'smtp') throw new Falha('Só dá para editar conexão SMTP por aqui.');
  const x = { ...a?.config, ...d.config };
  const c = { host: linha(x.host, 200).toLowerCase(), porta: porta(x.porta, 587), seguro: ['tls', 'starttls', 'nenhum'].includes(x.seguro) ? x.seguro : Number(x.porta) === 465 ? 'tls' : 'starttls', usuario: linha(x.usuario, 200), provedor: linha(x.provedor, 30),
    imap: x.imap?.host ? { host: linha(x.imap.host, 200).toLowerCase(), porta: porta(x.imap.porta, 993), seguro: x.imap.seguro === 'nenhum' ? 'nenhum' : 'tls', usuario: linha(x.imap.usuario, 200) } : null };
  if (!c.host || /[\s/@]/.test(c.host)) throw new Falha('Diga o servidor SMTP (ex.: smtp.seuprovedor.com).');
  for (const p of [c, c.imap]) if (p?.seguro === 'nenhum' && !DE_CASA.test(p.host)) throw new Falha('Sem criptografia só vale para servidor nesta mesma máquina. Use TLS ou STARTTLS.');
  // Trocar o servidor sem digitar a senha de novo entregaria a senha guardada para outro lugar.
  if (a?.tem_senha && !d.senha && (a.config.host !== c.host || (c.imap && a.config.imap?.host !== c.imap.host))) throw new Falha('Você mudou o servidor: digite a senha de novo.');
  const nome = linha(d.nome ?? a?.nome, 80) || c.host; const lim = d.por_hora === undefined ? a?.por_hora ?? null : Number(d.por_hora) > 0 ? Math.floor(Number(d.por_hora)) : null;
  if (id) roda("UPDATE conexoes SET nome=?,config=?,segredo=CASE WHEN ?3='' THEN segredo ELSE ?3 END,por_hora=?,testada_em=NULL,erro='' WHERE id=?", nome, JSON.stringify(c), fecha(d.senha), lim, id);
  else { id = novoId('con'); roda("INSERT INTO conexoes (id,nome,tipo,config,segredo,por_hora,criada_em) VALUES (?,?,'smtp',?,?,?,?)", id, nome, JSON.stringify(c), fecha(d.senha), lim, agora()); }
  // O erro de leitura era da configuração antiga. Caixa diferente recomeça do zero; a mesma caixa continua de onde parou.
  if (a) { const mesma = a.config.imap?.host === c.imap?.host && (a.config.imap?.usuario || a.config.usuario) === (c.imap?.usuario || c.usuario); roda('UPDATE conexoes SET imap_estado=? WHERE id=?', JSON.stringify(mesma ? { ...a.imap_estado, erro: '' } : {}), id); }
  esquece(id); return pegaConexao(id);
}
export function mudaConexao(id, d) {
  pegaConexao(id);
  if (d.ativa !== undefined) roda('UPDATE conexoes SET ativa=? WHERE id=?', d.ativa ? 1 : 0, id);
  if (d.por_hora !== undefined) roda('UPDATE conexoes SET por_hora=? WHERE id=?', Number(d.por_hora) > 0 ? Math.floor(Number(d.por_hora)) : null, id);
  return pegaConexao(id);
}
export function apagaConexao(id) {
  const c = pegaConexao(id); if (c.tipo === 'teste') throw new Falha('O modo treino fica sempre disponível.');
  const n = um("SELECT count(*) n FROM entregas WHERE conexao_id=? AND estado IN ('fila','programado','pausado','enviando')", id).n;
  if (n) throw new Falha(`Tem ${n} e-mail(s) esperando para sair por aqui. Cancele ou espere saírem.`, 409);
  tudoOuNada(() => { roda('DELETE FROM conexoes WHERE id=?', id); garantePadrao(); }); esquece(id);
}
const canos = new Map();
const esquece = (id) => { canos.get(id)?.close(); canos.delete(id); };
export function opcoesSmtp(c) {
  const s = senhaDe(c.id); const g = c.config;
  return { host: g.host, port: g.porta, secure: g.seguro === 'tls', requireTLS: g.seguro === 'starttls', ignoreTLS: g.seguro === 'nenhum', auth: g.usuario ? { user: g.usuario, pass: s } : undefined, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 60000, disableFileAccess: true, disableUrlAccess: true };
}
export function canoSmtp(c) { let t = canos.get(c.id); if (!t) { t = nodemailer.createTransport({ ...opcoesSmtp(c), pool: true, maxConnections: 3, maxMessages: 100 }); canos.set(c.id, t); } return t; }
export const fechaCanos = () => { for (const id of [...canos.keys()]) esquece(id); };
export function clienteImap(c, mais = {}) {
  const i = c.config.imap; const cli = new ImapFlow({ host: i.host, port: i.porta, secure: i.seguro === 'tls', doSTARTTLS: i.seguro === 'nenhum' ? false : undefined, auth: { user: i.usuario || c.config.usuario, pass: senhaDe(c.id) }, logger: false, socketTimeout: 60000, greetingTimeout: 15000, ...mais });
  cli.on('error', () => {}); return cli;
}
export const erroLegivel = (e) => {
  const t = linha(e?.responseText || e?.response || e?.message || 'Falhou', 300);
  if (e?.code === 'EAUTH' || e?.authenticationFailed) return `Usuário ou senha recusados pelo servidor. ${t}`;
  if (/^\* OK|IMAP4rev1|^\+OK/i.test(t)) return 'Essa porta é de receber e-mail, não de enviar. Para o SMTP use 465 (TLS) ou 587 (STARTTLS); a 993 é do IMAP.';
  if (/greeting|GREETING_TIMEOUT|wrong version number/i.test(`${e?.code} ${t}`)) return 'O servidor não respondeu como esperado nessa porta. Confira se a porta e a segurança estão certas (saída 465 ou 587, entrada 993).';
  if (/ECONNREFUSED/.test(`${e?.code} ${t}`)) return 'O servidor recusou a conexão nessa porta. Confira o endereço e a porta.';
  if (/ENOTFOUND|EAI_AGAIN|EDNS/.test(`${e?.code} ${t}`)) return 'Não achei esse servidor. Confira se o endereço está certo.';
  if (['ETIMEDOUT', 'ECONNECTION'].includes(e?.code)) return `O servidor não respondeu. Confira endereço, porta e se a rede libera a saída. ${t}`;
  if (['ENOTFOUND', 'EDNS'].includes(e?.code)) return `Não achei esse servidor. Confira o endereço. ${t}`;
  if (e?.code === 'ECONNREFUSED') return `O servidor recusou a conexão nessa porta. ${t}`;
  return t;
};
export async function testaConexao(id) {
  const c = pegaConexao(id); const r = { envio: null, recebimento: null };
  if (c.tipo !== 'smtp') throw new Falha('Este teste é para conexões SMTP.');
  const t = nodemailer.createTransport(opcoesSmtp(c));
  try { await t.verify(); r.envio = { ok: true }; } catch (e) { r.envio = { ok: false, erro: erroLegivel(e) }; } finally { t.close(); }
  if (c.config.imap) { const i = clienteImap(c); try { await i.connect(); await i.logout(); r.recebimento = { ok: true }; } catch (e) { r.recebimento = { ok: false, erro: erroLegivel(e) }; i.close(); } }
  const erro = [r.envio, r.recebimento].filter((x) => x && !x.ok).map((x) => x.erro).join(' · ');
  roda('UPDATE conexoes SET testada_em=?, erro=? WHERE id=?', agora(), erro, id);
  if (r.recebimento?.ok) roda("UPDATE conexoes SET imap_estado=json_set(imap_estado,'$.erro','') WHERE id=?", id);
  return r;
}

// ── Remetentes ──
export const listaRemetentes = () => todos('SELECT r.*, c.nome conexao, c.tipo tipo, c.ativa ativa FROM remetentes r JOIN conexoes c ON c.id=r.conexao_id ORDER BY r.padrao DESC, r.criado_em');
export function pegaRemetente(id) { const r = um('SELECT * FROM remetentes WHERE id=?', id); if (!r) throw naoAchei('Remetente'); return r; }
export const remetentePadrao = () => um('SELECT * FROM remetentes ORDER BY padrao DESC, criado_em DESC LIMIT 1');
function garantePadrao() { if (!um('SELECT id FROM remetentes WHERE padrao=1')) roda('UPDATE remetentes SET padrao=1 WHERE id=(SELECT id FROM remetentes ORDER BY criado_em DESC LIMIT 1)'); }
export function salvaRemetente(d, id) {
  const a = id ? pegaRemetente(id) : null; const e = d.email !== undefined || !a ? email(d.email) : a.email; const c = pegaConexao(d.conexao_id || a?.conexao_id);
  if (um('SELECT id FROM remetentes WHERE email=? AND id<>?', e, id || '')) throw new Falha('Esse remetente já existe.', 409);
  if (c.tipo === 'proprio' && !um('SELECT id FROM dominios WHERE dominio=? AND conexao_id=?', e.split('@')[1], c.id)) throw new Falha(`Cadastre o domínio ${e.split('@')[1]} antes de criar este endereço.`);
  const nome = linha(d.nome ?? a?.nome, 80) || e.split('@')[0]; let ass = d.assinatura !== undefined ? texto(d.assinatura, 3000) : a?.assinatura || ''; let dados = a?.assinatura_dados || '';
  if (d.assinatura_dados) { const x = limpaAssinatura(d.assinatura_dados); dados = JSON.stringify(x); ass = textoAssinatura(x); } else if (d.assinatura !== undefined && ass !== a?.assinatura) dados = ''; // só o texto, pela API: vale o que veio por último
  // O primeiro remetente de verdade assume o lugar do treino.
  const vira = d.padrao || (!a && c.tipo !== 'teste' && um("SELECT 1 x FROM remetentes r JOIN conexoes c ON c.id=r.conexao_id WHERE r.padrao=1 AND c.tipo='teste'"));
  tudoOuNada(() => {
    if (a) roda('UPDATE remetentes SET nome=?,email=?,conexao_id=?,assinatura=?,assinatura_dados=? WHERE id=?', nome, e, c.id, ass, dados, id);
    else { id = novoId('rem'); roda('INSERT INTO remetentes (id,nome,email,conexao_id,assinatura,assinatura_dados,criado_em) VALUES (?,?,?,?,?,?,?)', id, nome, e, c.id, ass, dados, agora()); }
    if (vira) { roda('UPDATE remetentes SET padrao=0'); roda('UPDATE remetentes SET padrao=1 WHERE id=?', id); }
    garantePadrao();
  });
  return pegaRemetente(id);
}
export function apagaRemetente(id) {
  pegaRemetente(id); if (um('SELECT count(*) n FROM remetentes').n < 2) throw new Falha('Deixe pelo menos um remetente.');
  if (um("SELECT id FROM campanhas WHERE remetente_id=? AND estado IN ('agendada','saindo')", id)) throw new Falha('Tem disparo programado com este remetente.', 409);
  tudoOuNada(() => { roda('DELETE FROM remetentes WHERE id=?', id); garantePadrao(); });
}
