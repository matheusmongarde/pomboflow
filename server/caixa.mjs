// A caixa de e-mail: em que pasta cada conversa mora, marcadores, favoritos, lixeira e rascunhos.
// O que vale também para a caixa do provedor passa por espelho.mjs.
import { anota } from './espelho.mjs';
import { um, todos, roda, novoId, agora, daqui, json, linha, texto, Falha, naoAchei, tudoOuNada } from './db.mjs';

export const VIVAS = "v.pasta NOT IN ('spam','lixeira')";
const ACORDADA = "(v.adiada_ate IS NULL OR v.adiada_ate<=strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
const SINAL = "(SELECT s.intencoes FROM sinais s WHERE s.mensagem_id=(SELECT m.id FROM mensagens m WHERE m.conversa_id=v.id AND m.direcao='entrada' ORDER BY m.criada_em DESC LIMIT 1))";
/** Importante: o que a pessoa marcou ou, sem marca, quem espera resposta com pressa, reclamando ou querendo fechar. */
export const IMPORTANTE = `(v.importante=1 OR (v.importante IS NULL AND v.pasta='entrada' AND v.estado='aberta' AND v.ultima_direcao='entrada' AND (coalesce(${SINAL},'') LIKE '%"urgente"%' OR coalesce(${SINAL},'') LIKE '%"reclamacao"%' OR coalesce(${SINAL},'') LIKE '%"fechar"%')))`;
export const PORQUE = SINAL;
export const PASTAS = {
  importantes: `${VIVAS} AND ${IMPORTANTE}`, social: "v.pasta='promocoes' AND v.estado='aberta' AND v.grupo='social'", atualizacoes: "v.pasta='promocoes' AND v.estado='aberta' AND v.grupo='atualizacoes'",
  adiadas: `v.pasta='entrada' AND v.estado='aberta' AND NOT ${ACORDADA}`,
  entrada: `v.pasta='entrada' AND v.estado='aberta' AND ${ACORDADA} AND (v.contato_id IS NOT NULL AND v.ultima_direcao='entrada' OR EXISTS(SELECT 1 FROM mensagens x WHERE x.conversa_id=v.id AND x.direcao='entrada'))`,
  responder: `v.pasta='entrada' AND v.estado='aberta' AND v.ultima_direcao='entrada' AND ${ACORDADA}`, abertas: "v.pasta='entrada' AND v.estado='aberta'",
  favoritos: "v.favorita=1 AND v.pasta<>'lixeira'", enviados: `${VIVAS} AND EXISTS(SELECT 1 FROM mensagens x WHERE x.conversa_id=v.id AND x.direcao='saida' AND x.origem<>'aviso' AND (x.agendada_para IS NULL OR x.agendada_para<=strftime('%Y-%m-%dT%H:%M:%fZ','now')))`,
  fechadas: `${VIVAS} AND v.estado='fechada' AND EXISTS(SELECT 1 FROM mensagens x WHERE x.conversa_id=v.id AND x.direcao='entrada')`, promocoes: "v.pasta='promocoes' AND v.estado='aberta' AND v.grupo=''", spam: "v.pasta='spam'", lixeira: "v.pasta='lixeira'", todas: VIVAS };

export function novaConversa(d) {
  const id = novoId('cnv');
  roda('INSERT INTO conversas (id,contato_id,remetente_id,conexao_id,com_nome,com_email,assunto,estado,ultima_em,ultima_direcao,pasta,grupo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', id, d.contato_id || null, d.remetente_id || null, d.conexao_id || null, linha(d.com_nome, 120), String(d.com_email || '').toLowerCase(), d.assunto, d.estado || 'aberta', d.em || agora(), d.direcao || 'saida', d.pasta || 'entrada', d.pasta === 'promocoes' ? d.grupo || '' : '');
  return um('SELECT * FROM conversas WHERE id=?', id);
}
/** Todo e-mail avulso que saiu tem conversa, senão não aparece em Enviados. Conserta os que saíram antes dessa regra. Disparo fica na tela dele até a pessoa responder. */
export function arrumaEnviados() {
  const l = todos("SELECT id,contato_id,remetente_id,conexao_id,para,assunto,criada_em FROM mensagens WHERE direcao='saida' AND conversa_id IS NULL AND campanha_id IS NULL AND origem NOT IN ('aviso','disparo')");
  if (l.length) tudoOuNada(() => { for (const m of l) { const p = json(m.para, [])[0]; if (!p?.email) continue; roda('UPDATE mensagens SET conversa_id=? WHERE id=?', novaConversa({ contato_id: m.contato_id, com_nome: p.nome, com_email: p.email, remetente_id: m.remetente_id, conexao_id: m.conexao_id, assunto: m.assunto, estado: 'fechada', em: m.criada_em }).id, m.id); } });
  return l.length;
}
/** Onde cai o que chegou. A escolha da pessoa vale mais que tudo; depois, conversa que já existe; depois, os sinais do e-mail. */
export function destino({ endereco, robo, spam, temFio, contato }) {
  const r = um('SELECT pasta FROM regras WHERE email=?', endereco); if (r) return r.pasta; if (temFio) return 'entrada';
  const conhecido = contato && um("SELECT 1 x FROM mensagens WHERE contato_id=? AND direcao='saida' AND origem<>'aviso' LIMIT 1", contato.id);
  if (spam) return conhecido ? 'entrada' : 'spam'; return robo ? 'promocoes' : 'entrada';
}

const PENDENTE = "EXISTS(SELECT 1 FROM entregas e JOIN mensagens m ON m.id=e.mensagem_id WHERE m.conversa_id=conversas.id AND e.estado IN ('programado','pausado','fila','enviando'))";
function apaga(ids) {
  for (const id of ids) { roda("INSERT OR IGNORE INTO apagadas SELECT message_id, direcao, conexao_id, ? FROM mensagens WHERE conversa_id=? AND conexao_id IS NOT NULL", agora(), id); roda('DELETE FROM conversas WHERE id=?', id); }
}
/** Faz a ação em várias conversas e devolve como estavam, para dar para desfazer. */
export function mexe(ids, acao, valor) {
  ids = [...new Set((Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string'))].slice(0, 5000); if (!ids.length) throw new Falha('Escolha pelo menos uma conversa.');
  const l = ids.map((id) => um('SELECT id,pasta,pasta_antes,lixeira_em,estado,favorita,nao_lidas,com_email,grupo,importante FROM conversas WHERE id=?', id)).filter(Boolean); if (!l.length) throw naoAchei('Conversa');
  const muda = (sql, ...a) => l.forEach((v) => roda(`UPDATE conversas SET ${sql} WHERE id=?`, ...a, v.id));
  const lembra = (pasta, grupo = '', bloq = 0) => l.forEach((v) => v.com_email && roda('INSERT INTO regras (email,pasta,em,grupo,bloqueado) VALUES (?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET pasta=excluded.pasta, em=excluded.em, grupo=excluded.grupo, bloqueado=excluded.bloqueado', v.com_email, pasta, agora(), grupo, bloq));
  tudoOuNada(() => {
    if (acao === 'arquivar') muda("estado='fechada', nao_lidas=0"); else if (acao === 'desarquivar') muda("estado='aberta', poupada=1");
    else if (acao === 'lixeira') l.filter((v) => v.pasta !== 'lixeira').forEach((v) => roda("UPDATE conversas SET pasta_antes=pasta, pasta='lixeira', lixeira_em=?, nao_lidas=0 WHERE id=?", agora(), v.id));
    else if (acao === 'restaurar') muda("pasta=CASE WHEN pasta_antes='' THEN 'entrada' ELSE pasta_antes END, pasta_antes='', lixeira_em=NULL, poupada=1"); // trouxe de volta: a limpeza não leva de novo
    else if (['spam', 'promocoes', 'social', 'atualizacoes', 'entrada', 'bloquear'].includes(acao)) { const g = ['social', 'atualizacoes'].includes(acao) ? acao : ''; const p = g ? 'promocoes' : acao === 'bloquear' ? 'spam' : acao; lembra(p, g, acao === 'bloquear' ? 1 : 0); muda("pasta=?, grupo=?, pasta_antes='', lixeira_em=NULL, estado='aberta'", p, g); if (p === 'spam') muda('nao_lidas=0'); }
    else if (acao === 'importante') muda('importante=1'); else if (acao === 'comum') muda('importante=0');
    else if (acao === 'adiar') { const t = Date.parse(valor); if (!(t > Date.now())) throw new Falha('Escolha uma data no futuro.'); muda('adiada_ate=?', new Date(t).toISOString()); } else if (acao === 'acordar') muda('adiada_ate=NULL');
    else if (acao === 'responsavel') { if (valor && !um('SELECT 1 x FROM usuarios WHERE id=?', String(valor))) throw naoAchei('Pessoa'); muda('responsavel_id=?', valor || null); }
    else if (acao === 'favoritar') muda('favorita=1'); else if (acao === 'desfavoritar') muda('favorita=0'); else if (acao === 'lida') muda('nao_lidas=0'); else if (acao === 'nao_lida') muda('nao_lidas=max(1,nao_lidas)');
    else if (['marcar', 'desmarcar'].includes(acao)) { if (!um('SELECT id FROM marcadores WHERE id=?', String(valor))) throw naoAchei('Marcador'); l.forEach((v) => (acao === 'marcar' ? roda('INSERT OR IGNORE INTO conversa_marcadores VALUES (?,?)', v.id, valor) : roda('DELETE FROM conversa_marcadores WHERE conversa_id=? AND marcador_id=?', v.id, valor))); }
    else if (acao === 'apagar') {
      if (l.some((v) => v.pasta !== 'lixeira')) throw new Falha('Mande para a lixeira antes de apagar para sempre.', 409);
      if (l.some((v) => um(`SELECT 1 x FROM conversas WHERE id=? AND ${PENDENTE}`, v.id))) throw new Falha('Uma dessas conversas tem e-mail esperando para sair. Cancele na Fila antes de apagar.', 409); apaga(l.map((v) => v.id));
    } else throw new Falha('Ação desconhecida.');
    if (!['adiar', 'acordar', 'responsavel'].includes(acao)) anota(l, { bloquear: 'spam', social: 'promocoes', atualizacoes: 'promocoes' }[acao] || acao);
  });
  return { n: l.length, antes: acao === 'apagar' ? [] : l };
}
export function volta(antes) {
  tudoOuNada(() => { for (const v of (Array.isArray(antes) ? antes : []).slice(0, 5000)) { if (!['entrada', 'promocoes', 'spam', 'lixeira'].includes(v?.pasta)) continue;
    const a = um('SELECT com_email,importante FROM conversas WHERE id=?', String(v.id)); if (!a) continue; roda('DELETE FROM regras WHERE email=? AND em>?', a.com_email, daqui(-12e4));
    roda('UPDATE conversas SET pasta=?, pasta_antes=?, lixeira_em=?, estado=?, favorita=?, nao_lidas=?, grupo=coalesce(?,grupo), importante=? WHERE id=?', v.pasta, ['entrada', 'promocoes', 'spam'].includes(v.pasta_antes) ? v.pasta_antes : '', v.pasta === 'lixeira' ? agora() : null, v.estado === 'fechada' ? 'fechada' : 'aberta', v.favorita ? 1 : 0, Math.max(0, Math.floor(Number(v.nao_lidas)) || 0), ['', 'social', 'atualizacoes'].includes(v.grupo) ? v.grupo : null, v.importante === undefined ? a.importante : v.importante === null ? null : v.importante ? 1 : 0, v.id); anota([v], 'restaurar'); } });
}
export const DIAS_LIXEIRA = 30;
export function esvaziaLixeira() { const l = todos(`SELECT id FROM conversas WHERE pasta='lixeira' AND NOT ${PENDENTE}`).map((v) => v.id); tudoOuNada(() => apaga(l)); return l.length; }
/** Lixeira e spam somem sozinhos depois de 30 dias. */
export function varreCaixa() { const t = daqui(-DIAS_LIXEIRA * 864e5); const l = todos(`SELECT id FROM conversas WHERE ((pasta='lixeira' AND lixeira_em<?1) OR (pasta='spam' AND favorita=0 AND ultima_em<?1)) AND NOT ${PENDENTE} LIMIT 2000`, t).map((v) => v.id); if (l.length) tudoOuNada(() => apaga(l)); }
export const foiApagada = (mid, direcao, con) => um('SELECT 1 x FROM apagadas WHERE message_id=? AND direcao=? AND conexao_id=?', mid, direcao, con);

const ABAS = { entrada: PASTAS.entrada, promocoes: PASTAS.promocoes, social: PASTAS.social, atualizacoes: PASTAS.atualizacoes };
/** Guarda que a pessoa abriu a aba agora e devolve quando tinha sido a última vez: é o que separa "novo" de "não lido". */
export function viu(usuario, aba) {
  if (!ABAS[aba]) throw new Falha('Aba desconhecida.'); const v = um('SELECT em,antes FROM abas_vistas WHERE usuario_id=? AND aba=?', usuario, aba);
  const antes = !v ? daqui(-864e5) : v.em > daqui(-9e5) ? v.antes : v.em; // atualizar a página ou ir e voltar em 15 minutos é a mesma visita
  roda('INSERT INTO abas_vistas VALUES (?,?,?,?) ON CONFLICT(usuario_id,aba) DO UPDATE SET em=excluded.em, antes=excluded.antes', usuario, aba, agora(), antes); return { antes };
}
const abasDe = (conexao, usuario) => Object.fromEntries(Object.entries(ABAS).map(([k, w]) => { const visto = um('SELECT em FROM abas_vistas WHERE usuario_id=? AND aba=?', usuario, k)?.em || daqui(-864e5); const f = `FROM conversas v LEFT JOIN contatos c ON c.id=v.contato_id WHERE ${w} AND v.nao_lidas>0 AND v.ultima_em>?1 AND (?2='' OR v.conexao_id=?2 OR v.remetente_id=?2)`; const u = um(`SELECT coalesce(c.nome,nullif(v.com_nome,''),v.com_email) quem, v.assunto ${f} ORDER BY v.ultima_em DESC LIMIT 1`, visto, conexao); return [k, { novos: u ? um(`SELECT count(*) n ${f}`, visto, conexao).n : 0, ultimo: u ? `${u.quem} — ${u.assunto}` : '' }]; }));

/** Números do menu: não lidas nas pastas de chegada, total nas outras. */
export function menu(conexao = '', usuario = '') {
  const c = (w) => um(`SELECT count(*) n FROM conversas v WHERE ${w} AND (?1='' OR v.conexao_id=?1 OR v.remetente_id=?1)`, conexao).n;
  return { abas: abasDe(conexao, usuario), importantes: c(`${VIVAS} AND v.nao_lidas>0 AND ${IMPORTANTE}`), entrada: c("v.pasta='entrada' AND v.nao_lidas>0"), responder: c(PASTAS.responder), promocoes: c("v.pasta='promocoes' AND v.estado='aberta' AND v.nao_lidas>0"), spam: c("v.pasta='spam' AND v.nao_lidas>0"), rascunhos: um('SELECT count(*) n FROM rascunhos').n, lixeira: c("v.pasta='lixeira'"), adiadas: c(PASTAS.adiadas),
    marcadores: todos(`SELECT k.*, (SELECT count(*) FROM conversa_marcadores x JOIN conversas v ON v.id=x.conversa_id WHERE x.marcador_id=k.id AND ${VIVAS} AND (?1='' OR v.conexao_id=?1 OR v.remetente_id=?1)) n FROM marcadores k ORDER BY k.nome COLLATE NOCASE`, conexao),
    caixas: todos("SELECT k.id,k.nome,k.cor,(SELECT count(*) FROM conversas v WHERE v.caixa_id=k.id AND v.pasta='entrada' AND v.estado='aberta' AND v.ultima_direcao='entrada' AND (?1='' OR v.conexao_id=?1 OR v.remetente_id=?1)) n FROM caixas_trabalho k ORDER BY k.ordem,k.criada_em", conexao), piloto: um("SELECT count(*) n FROM piloto_acoes WHERE estado IN ('precisa','pronta','erro')").n,
    enderecos: todos("SELECT r.id,r.email,r.conexao_id,(SELECT count(*) FROM conversas v WHERE v.remetente_id=r.id AND v.pasta='entrada' AND v.nao_lidas>0) n FROM remetentes r JOIN conexoes c ON c.id=r.conexao_id WHERE c.tipo<>'teste' ORDER BY r.padrao DESC, r.email"),
    contas: todos("SELECT c.id,c.nome,c.tipo,(SELECT count(*) FROM conversas v WHERE v.conexao_id=c.id AND v.pasta='entrada' AND v.nao_lidas>0) n FROM conexoes c ORDER BY c.tipo='teste', c.criada_em") };
}
const CORES = ['lima', 'lilas', 'ciano', 'coral', 'verde', 'sol'];
export function salvaMarcador(d, id) {
  const nome = linha(d.nome, 40); if (!nome) throw new Falha('Dê um nome para o marcador.'); if (um('SELECT id FROM marcadores WHERE lower(nome)=lower(?) AND id<>?', nome, id || '')) throw new Falha('Já existe um marcador com esse nome.', 409);
  const cor = CORES.includes(d.cor) ? d.cor : 'lilas'; if (id) { if (!roda('UPDATE marcadores SET nome=?,cor=? WHERE id=?', nome, cor, id).changes) throw naoAchei('Marcador'); } else { if (um('SELECT count(*) n FROM marcadores').n >= 100) throw new Falha('São até 100 marcadores.'); id = novoId('mar'); roda('INSERT INTO marcadores VALUES (?,?,?)', id, nome, cor); } return um('SELECT * FROM marcadores WHERE id=?', id);
}
export const apagaMarcador = (id) => roda('DELETE FROM marcadores WHERE id=?', id);

// ── Rascunhos: o que a pessoa começou a escrever não se perde ──
const RASC = (r) => r && { ...json(r.dados, {}), id: r.id, atualizado_em: r.atualizado_em };
export const listaRascunhos = (u) => todos('SELECT * FROM rascunhos WHERE usuario_id=? ORDER BY atualizado_em DESC LIMIT 200', u).map(RASC);
export function salvaRascunho(u, d, id) {
  const x = {}; for (const k of ['para', 'cc', 'cco', 'assunto', 'texto', 'modelo_id', 'remetente_id', 'quando']) x[k] = String(d[k] ?? '').slice(0, k === 'texto' ? 500000 : 2000); x.anexos = (Array.isArray(d.anexos) ? d.anexos : []).slice(0, 20).map((a) => ({ id: String(a.id), nome: linha(a.nome, 180), tamanho: Number(a.tamanho) || 0 }));
  if (id && roda('UPDATE rascunhos SET dados=?,atualizado_em=? WHERE id=? AND usuario_id=?', JSON.stringify(x), agora(), id, u).changes) return { id }; id = novoId('ras'); roda('INSERT INTO rascunhos VALUES (?,?,?,?)', id, u, JSON.stringify(x), agora()); return { id };
}
export const apagaRascunho = (u, id) => roda('DELETE FROM rascunhos WHERE id=? AND usuario_id=?', id, u);

// ── Trabalho em equipe ──
export const notasDe = (v) => todos('SELECT * FROM notas_internas WHERE conversa_id=? ORDER BY em', v);
export function criaNota(v, autor, t) { t = texto(t, 5000).trim(); if (!t) throw new Falha('Escreva a anotação.'); if (!um('SELECT 1 x FROM conversas WHERE id=?', v)) throw naoAchei('Conversa'); const id = novoId('ntc'); roda('INSERT INTO notas_internas VALUES (?,?,?,?,?)', id, v, autor, t, agora()); return um('SELECT * FROM notas_internas WHERE id=?', id); }
export const apagaNota = (id) => { if (!roda('DELETE FROM notas_internas WHERE id=?', id).changes) throw naoAchei('Anotação'); };
export const listaProntas = () => todos('SELECT * FROM respostas_prontas ORDER BY nome COLLATE NOCASE');
export function salvaPronta(d, id) { const nome = linha(d.nome, 80); const t = texto(d.texto, 20000).trim(); if (!nome || !t) throw new Falha('Dê um nome e escreva a resposta.'); if (id) { if (!roda('UPDATE respostas_prontas SET nome=?,texto=? WHERE id=?', nome, t, id).changes) throw naoAchei('Resposta'); } else roda('INSERT INTO respostas_prontas VALUES (?,?,?,?)', (id = novoId('rsp')), nome, t, agora()); return um('SELECT * FROM respostas_prontas WHERE id=?', id); }
export const apagaPronta = (id) => { if (!roda('DELETE FROM respostas_prontas WHERE id=?', id).changes) throw naoAchei('Resposta'); };
