// Limpeza automática: o que enche a caixa (promoção, rede social, aviso) sai sozinho depois de um prazo.
// Nunca olha a Principal, e nada some na hora: vai para a lixeira, que guarda por 30 dias, ou para o arquivo.
import { um, todos, roda, novoId, agora, daqui, ajuste, guardaAjuste, json, email, Falha, naoAchei, tudoOuNada } from './db.mjs';
import { mexe, volta } from './caixa.mjs';
import { emite } from './eventos.mjs';

export const GRUPOS = { promocoes: 'Promoções', social: 'Social', atualizacoes: 'Atualizações' };
const ACOES = ['nada', 'arquivar', 'lixeira']; const PADRAO = { promocoes: { acao: 'nada', dias: 30 }, social: { acao: 'nada', dias: 30 }, atualizacoes: { acao: 'nada', dias: 90 }, so_lidas: false };
export const limpeza = () => { const c = ajuste('limpeza', {}); return Object.fromEntries(Object.entries(PADRAO).map(([k, v]) => [k, typeof v === 'object' ? { ...v, ...c[k] } : c[k] ?? v])); };
const prazo = (v, min = 1) => { const x = Number(v); if (!Number.isInteger(x) || x < min || x > 730) throw new Falha(`O prazo vai de ${min} a 730 dias.`); return x; };
function limpaCfg(d) { const c = limpeza(); for (const g of Object.keys(GRUPOS)) if (d[g]) { if (d[g].acao !== undefined) { if (!ACOES.includes(d[g].acao)) throw new Falha('Escolha arquivar, lixeira ou nada.'); c[g].acao = d[g].acao; } if (d[g].dias !== undefined) c[g].dias = prazo(d[g].dias); } if (d.so_lidas !== undefined) c.so_lidas = Boolean(d.so_lidas); return c; }

/** O que nunca sai sozinho: tudo em que a pessoa já mexeu, e o que tem arquivo dentro. */
const POUPA = `v.pasta='promocoes' AND v.estado='aberta' AND v.favorita=0 AND coalesce(v.importante,0)=0 AND v.poupada=0 AND v.responsavel_id IS NULL AND (v.adiada_ate IS NULL OR v.adiada_ate<?1)
  AND NOT EXISTS(SELECT 1 FROM conversa_marcadores x WHERE x.conversa_id=v.id) AND NOT EXISTS(SELECT 1 FROM notas_internas x WHERE x.conversa_id=v.id) AND NOT EXISTS(SELECT 1 FROM lembretes x WHERE x.conversa_id=v.id AND x.feito_em IS NULL)
  AND NOT EXISTS(SELECT 1 FROM mensagens x WHERE x.conversa_id=v.id AND (x.direcao='saida' OR EXISTS(SELECT 1 FROM anexos a WHERE a.mensagem_id=x.id AND a.uso='anexo')))`;
/** Quem sairia agora. A regra do remetente vale mais que a da aba. */
export function alvos(c = limpeza(), limite = 5000) {
  const r = { arquivar: [], lixeira: [] }; const t = agora(); const regras = todos('SELECT * FROM limpezas'); const cabe = () => limite - r.arquivar.length - r.lixeira.length;
  for (const x of regras) if (x.acao !== 'nada' && cabe() > 0) r[x.acao].push(...todos(`SELECT v.id FROM conversas v WHERE ${POUPA} AND v.com_email=?2 AND v.ultima_em<?3 ORDER BY v.ultima_em LIMIT ?4`, t, x.email, daqui(-x.dias * 864e5), cabe()).map((v) => v.id));
  for (const g of Object.keys(GRUPOS)) if (c[g].acao !== 'nada' && cabe() > 0) r[c[g].acao].push(...todos(`SELECT v.id FROM conversas v WHERE ${POUPA} AND v.grupo=?2 AND v.ultima_em<?3 AND (?4=0 OR v.nao_lidas=0) AND NOT EXISTS(SELECT 1 FROM limpezas x WHERE x.email=v.com_email) ORDER BY v.ultima_em LIMIT ?5`, t, g === 'promocoes' ? '' : g, daqui(-c[g].dias * 864e5), c.so_lidas ? 1 : 0, cabe()).map((v) => v.id));
  return r;
}
const POR_VEZ = 1000;
/** Uma limpeza. Guarda como estava, para desfazer inteira. */
export function limpaAgora(modo = 'sozinha', c = limpeza()) {
  const a = alvos(c, POR_VEZ); const n = a.arquivar.length + a.lixeira.length; if (!n) return { n: 0, id: null }; const id = novoId('lim'); const antes = [];
  tudoOuNada(() => { for (const acao of ['arquivar', 'lixeira']) if (a[acao].length) antes.push(...mexe(a[acao], acao).antes.map((v) => ({ ...v, foi: acao }))); roda('INSERT INTO limpeza_feitas (id,em,modo,arquivadas,lixeira,antes) VALUES (?,?,?,?,?,?)', id, agora(), modo, a.arquivar.length, a.lixeira.length, JSON.stringify(antes)); });
  emite('caixa_mudou', {}); return { n, id };
}
/** Só traz de volta o que ainda está onde a limpeza deixou. O que volta não sai de novo sozinho. */
export function desfazLimpeza(id) {
  const f = um('SELECT * FROM limpeza_feitas WHERE id=?', id); if (!f) throw naoAchei('Limpeza'); if (f.desfeita) throw new Falha('Esta limpeza já foi desfeita.', 409);
  const l = json(f.antes, []).filter((v) => { const x = um('SELECT pasta,estado FROM conversas WHERE id=?', v.id); return x && (v.foi === 'lixeira' ? x.pasta === 'lixeira' : x.pasta === 'promocoes' && x.estado === 'fechada'); });
  tudoOuNada(() => { if (l.length) volta(l); for (const v of l) roda('UPDATE conversas SET poupada=1 WHERE id=?', v.id); roda('UPDATE limpeza_feitas SET desfeita=1 WHERE id=?', id); }); emite('caixa_mudou', {}); return { n: l.length };
}
let limpou = 0;
/** De hora em hora. Também joga fora a anotação das limpezas que não dá mais para desfazer. */
export function passadaLimpeza(forca = false) { if (!forca && Date.now() - limpou < 36e5) return 0; limpou = Date.now(); roda('DELETE FROM limpeza_feitas WHERE em<?', daqui(-30 * 864e5)); return limpaAgora().n; }
export function salvaLimpeza(d) { guardaAjuste('limpeza', limpaCfg(d)); return situacao(); }
/** "Deste remetente, sempre": vale mesmo com a aba desligada. `nada` guarda o que vier dele. */
export function regraRemetente(d) {
  const e = email(d.email); if (!d.acao) roda('DELETE FROM limpezas WHERE email=?', e); else { if (!ACOES.includes(d.acao)) throw new Falha('Escolha arquivar, lixeira ou nada.'); roda('INSERT INTO limpezas (email,acao,dias,em) VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET acao=excluded.acao, dias=excluded.dias', e, d.acao, d.acao === 'nada' ? 0 : prazo(d.dias), agora()); } return um('SELECT * FROM limpezas WHERE email=?', e) || { email: e, acao: '' };
}
export function situacao(d) {
  const c = d ? limpaCfg(d) : limpeza(); const a = alvos(c); return { ...c, ligada: Object.keys(GRUPOS).some((g) => c[g].acao !== 'nada') || Boolean(um("SELECT 1 x FROM limpezas WHERE acao<>'nada'")), agora: { arquivar: a.arquivar.length, lixeira: a.lixeira.length },
    tem: Object.fromEntries(Object.keys(GRUPOS).map((g) => [g, um("SELECT count(*) n FROM conversas WHERE pasta='promocoes' AND estado='aberta' AND grupo=?", g === 'promocoes' ? '' : g).n])),
    remetentes: todos("SELECT l.*, coalesce((SELECT max(com_nome) FROM conversas v WHERE v.com_email=l.email),'') nome FROM limpezas l ORDER BY l.em DESC LIMIT 500"), feitas: todos('SELECT id,em,modo,arquivadas,lixeira,desfeita FROM limpeza_feitas ORDER BY em DESC LIMIT 10') };
}
