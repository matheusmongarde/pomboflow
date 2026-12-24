// Repete na caixa do provedor o que a pessoa faz aqui: arquivar, excluir, spam, e a cópia do que foi enviado.
// Só move entre pastas. Nunca apaga de vez: quem esvazia a lixeira de lá é o provedor ou a própria pessoa.
import { um, todos, roda, agora, daqui, linha, ajuste, guardaAjuste, Falha } from './db.mjs';
import { clienteImap, pegaConexao, erroLegivel } from './conexoes.mjs';
import { achaCaixa } from './historico.mjs';
import { regras } from './regras.mjs';

const ESPERA = 12e3; // dá tempo de clicar em Desfazer antes de mexer lá
const TENTA = [60e3, 5 * 60e3, 30 * 60e3, 2 * 36e5, 12 * 36e5];
const JA_GUARDA = /(^|\.)(gmail|googlemail|office365|outlook|hotmail)\.com$/i; // estes já põem sozinhos em Enviados
const temImap = (c) => c?.tipo === 'smtp' && c.config.imap;
const erro = (id, t) => guardaAjuste(`espelho_erro_${id}`, t ? linha(t, 300) : '');
export const erroEspelho = (id) => (regras().espelho ? ajuste(`espelho_erro_${id}`, '') : '');

const DESTINO = { arquivar: 'arquivo', lixeira: 'lixeira', spam: 'spam', entrada: 'entrada', promocoes: 'entrada', desarquivar: 'volta', restaurar: 'volta' };
/** `l`: as conversas como estavam antes da ação. */
export function anota(l, acao) {
  const destino = DESTINO[acao]; if (!destino || !regras().espelho) return; const cons = new Map(); const vale = (id) => { if (!cons.has(id)) { let c; try { c = pegaConexao(id); } catch {} cons.set(id, Boolean(temImap(c))); } return cons.get(id); };
  for (const v of l) {
    if (destino === 'entrada' && !['spam', 'lixeira'].includes(v.pasta)) continue; // Promoções só existe aqui: lá continua na entrada
    for (const m of todos("SELECT message_id,conexao_id FROM mensagens WHERE conversa_id=? AND direcao='entrada' AND conexao_id IS NOT NULL AND message_id NOT LIKE '%@sem-id>'", v.id)) {
      if (!vale(m.conexao_id)) continue; const quando = daqui(ESPERA);
      if (destino === 'volta') { roda("DELETE FROM espelho WHERE conexao_id=? AND message_id=? AND tipo='lugar' AND estado<>'indo' AND veio=''", m.conexao_id, m.message_id); roda("UPDATE espelho SET destino='volta', estado='espera', tentativas=0, proxima_em=? WHERE conexao_id=? AND message_id=? AND tipo='lugar'", quando, m.conexao_id, m.message_id); }
      else roda("INSERT INTO espelho (conexao_id,message_id,tipo,destino,proxima_em) VALUES (?,?,'lugar',?,?) ON CONFLICT DO UPDATE SET destino=excluded.destino, estado='espera', tentativas=0, proxima_em=excluded.proxima_em", m.conexao_id, m.message_id, destino, quando);
    }
  }
}
/** Conversa de pessoa para pessoa ganha cópia em Enviados. Disparo e automação não: lotariam a caixa. */
export function anotaCopia(con, m, bytes) {
  if (!regras().espelho || !temImap(con) || m.campanha_id || m.automacao_id || m.origem === 'aviso' || JA_GUARDA.test(con.config.host)) return;
  roda("INSERT OR IGNORE INTO espelho (conexao_id,message_id,tipo,destino,proxima_em,bruta) VALUES (?,?,'copia','enviados',?,?)", con.id, m.message_id, daqui(ESPERA), bytes);
}

async function acha(i, caixa, mid) {
  if (!caixa) return []; await i.mailboxOpen(caixa); const uids = (await i.search({ header: { 'message-id': mid } }, { uid: true })) || []; if (!uids.length) return []; const certos = [];
  for await (const x of i.fetch(uids.slice(0, 20).join(','), { uid: true, envelope: true }, { uid: true })) if (x.envelope?.messageId === mid) certos.push(x.uid); return certos;
}
async function caixaDe(i, mapa, q) {
  if (q === 'entrada') return 'INBOX'; if (mapa[q] === undefined) mapa[q] = await achaCaixa(i, q);
  if (!mapa[q] && q === 'arquivo') { const r = await i.mailboxCreate('Archive'); mapa[q] = r.path; }
  if (!mapa[q]) throw new Falha(`Não achei a pasta de ${{ lixeira: 'lixeira', spam: 'spam', enviados: 'enviados' }[q]} no seu provedor.`); return mapa[q];
}
async function leva(i, mapa, e) {
  if (e.tipo === 'copia') { const cx = await caixaDe(i, mapa, 'enviados'); if ((await acha(i, cx, e.message_id)).length) return ''; if (!(await i.append(cx, Buffer.from(e.bruta), ['\\Seen']))) throw new Falha('O provedor não guardou a cópia em Enviados.'); return ''; }
  if (e.destino === 'volta' && !e.veio) return ''; const alvo = e.destino === 'volta' ? e.veio : await caixaDe(i, mapa, e.destino);
  for (const q of ['arquivo', 'spam', 'lixeira']) if (mapa[q] === undefined) mapa[q] = await achaCaixa(i, q);
  for (const cx of new Set(['INBOX', mapa.arquivo, mapa.spam, mapa.lixeira].filter(Boolean))) {
    if (cx === alvo) continue; const uids = await acha(i, cx, e.message_id); if (!uids.length) continue;
    // Sem um destes, mover exigiria uma limpeza que pode levar junto outros e-mails marcados pela pessoa.
    if (!i.capabilities.has('MOVE') && !i.capabilities.has('UIDPLUS')) throw new Falha('Seu provedor não deixa mover e-mails com segurança por aqui.');
    if (!(await i.messageMove(uids.join(','), alvo, { uid: true }))) throw new Falha('O provedor não moveu o e-mail.'); return cx;
  }
  return '';
}
const indo = new Set();
async function conta(id) {
  if (indo.has(id)) return; indo.add(id); let i;
  try {
    const l = todos("SELECT * FROM espelho WHERE conexao_id=? AND estado='espera' AND proxima_em<=? ORDER BY proxima_em LIMIT 200", id, agora()); if (!l.length) return; const chave = [id]; const mapa = {};
    const adia = (e, x) => { const k = e.tentativas; roda("UPDATE espelho SET estado=CASE WHEN ?1>=?2 THEN 'desistiu' ELSE 'espera' END, tentativas=tentativas+1, proxima_em=?3 WHERE conexao_id=?4 AND message_id=?5 AND tipo=?6 AND proxima_em=?7", k, TENTA.length, daqui(TENTA[Math.min(k, TENTA.length - 1)]), ...chave, e.message_id, e.tipo, e.proxima_em); erro(id, x instanceof Falha ? x.message : erroLegivel(x)); };
    const c = pegaConexao(id); if (!temImap(c)) return void roda("DELETE FROM espelho WHERE conexao_id=? AND estado='espera'", id); i = clienteImap(c);
    try { await i.connect(); } catch (x) { l.forEach((e) => adia(e, x)); return; }
    let ruim = false;
    for (const e of l) {
      if (!i.usable) break; if (!roda("UPDATE espelho SET estado='indo' WHERE conexao_id=? AND message_id=? AND tipo=? AND estado='espera' AND destino=?", id, e.message_id, e.tipo, e.destino).changes) continue;
      try { const veio = await leva(i, mapa, e); if (e.tipo === 'copia') roda("DELETE FROM espelho WHERE conexao_id=? AND message_id=? AND tipo='copia'", id, e.message_id);
        else roda("UPDATE espelho SET veio=CASE WHEN ?1='volta' THEN '' WHEN veio='' THEN ?2 ELSE veio END, estado=CASE WHEN destino=?1 AND estado='indo' THEN 'feito' ELSE 'espera' END WHERE conexao_id=?3 AND message_id=?4 AND tipo='lugar'", e.destino, veio, id, e.message_id); }
      catch (x) { ruim = true; adia(e, x); }
    }
    if (!ruim) erro(id, ''); await i.logout().catch(() => {});
  } finally { roda("UPDATE espelho SET estado='espera' WHERE conexao_id=? AND estado='indo'", id); i?.close(); indo.delete(id); }
}
/** Uma passada por conta com algo na vez. */
export function passadaEspelho() { if (!regras().espelho) return Promise.resolve([]); return Promise.all(todos("SELECT DISTINCT x.conexao_id id FROM espelho x JOIN conexoes c ON c.id=x.conexao_id WHERE x.estado='espera' AND x.proxima_em<=? AND c.ativa=1", agora()).map((x) => conta(x.id))); }
export const recuperaEspelho = () => { roda("UPDATE espelho SET estado='espera' WHERE estado='indo'"); };
export const esperaEspelho = async () => { const t = Date.now(); while (indo.size && Date.now() - t < 8000) await new Promise((r) => setTimeout(r, 50)); };
