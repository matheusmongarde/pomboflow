import { um, todos, roda, novoId, agora, email, linha, texto, Falha, naoAchei, tudoOuNada } from './db.mjs';
import { emite } from './eventos.mjs';
import { limpaFiltro, faltaFiltro, bate, porque } from './campos.mjs';
import { esfriaHoras } from './funil.mjs';

const exigeDe = (e) => { let f; try { f = JSON.parse(e.exige || '[]'); } catch { f = null; } return f?.regras?.length ? f : null; };
export const etapas = () => todos('SELECT * FROM etapas ORDER BY ordem').map((e) => ({ ...e, exige: exigeDe(e), esfria_padrao: esfriaHoras({ ...e, esfria_horas: null }) }));
/** O que falta para entrar na etapa. Vazio = pode. */
export function faltaPara(id, etapa_id) { const f = exigeDe(um('SELECT exige FROM etapas WHERE id=?', etapa_id) || {}); if (!f || bate(f, id)) return []; return porque(f, id).filter((x) => !x.ok).map((x) => `${x.pede}${x.era ? ` (agora: ${x.era})` : ''}`); }
export const anota = (id, tipo, t) => roda('INSERT INTO historico (contato_id,tipo,texto,criado_em) VALUES (?,?,?,?)', id, tipo, linha(t, 400), agora());
const SEL = `SELECT c.*, e.nome etapa, (SELECT group_concat(nome, char(31)) FROM etiquetas WHERE contato_id=c.id) tags,
  (SELECT max(criada_em) FROM mensagens WHERE contato_id=c.id) ultimo_email, EXISTS(SELECT 1 FROM bloqueios b WHERE b.email=c.email) bloqueado FROM contatos c JOIN etapas e ON e.id=c.etapa_id`;
const vivo = (c) => c && { ...c, tags: c.tags ? c.tags.split('\x1f') : [], bloqueado: Boolean(c.bloqueado) };
export function pegaContato(id) { const c = vivo(um(`${SEL} WHERE c.id=?`, id)); if (!c) throw naoAchei('Contato'); return c; }
export const porEmail = (e) => vivo(um(`${SEL} WHERE c.email=?`, e));
export function listaContatos({ busca = '', etapa = '', tag = '', limite = 500, pular = 0 } = {}) {
  const b = `%${String(busca).slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`;
  return todos(`${SEL} WHERE (c.nome LIKE ?1 ESCAPE '\\' OR c.email LIKE ?1 ESCAPE '\\' OR c.empresa LIKE ?1 ESCAPE '\\' OR c.telefone LIKE ?1 ESCAPE '\\')
    AND (?2='' OR c.etapa_id=?2) AND (?3='' OR EXISTS(SELECT 1 FROM etiquetas t WHERE t.contato_id=c.id AND t.nome=?3)) ORDER BY e.ordem, c.ordem, c.criado_em DESC LIMIT ?4 OFFSET ?5`,
    b, String(etapa), String(tag), Math.min(5000, Math.max(1, Number(limite) || 500)), Math.max(0, Number(pular) || 0)).map(vivo);
}
export const contaContatos = () => um('SELECT count(*) n FROM contatos').n;
export const todasTags = () => todos('SELECT nome, count(*) n FROM etiquetas GROUP BY nome ORDER BY n DESC, nome');
function achaEtapa(v) {
  if (!v) return um('SELECT * FROM etapas ORDER BY ordem LIMIT 1');
  const e = um('SELECT * FROM etapas WHERE id=?1 OR lower(nome)=lower(?1)', String(v));
  if (!e) throw new Falha(`Etapa "${linha(v, 40)}" não existe. Use: ${etapas().map((x) => x.nome).join(', ')}.`);
  return e;
}
const limpaTags = (t) => [...new Set((Array.isArray(t) ? t : String(t || '').split(',')).map((x) => linha(x, 40).toLowerCase()).filter(Boolean))].slice(0, 30);
const centavos = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 ? Math.min(n, 1e13) : 0; };

/** E-mails que chegaram antes de a pessoa virar cliente passam a ser dela. */
function ligaConversas(id, e) { roda('UPDATE mensagens SET contato_id=? WHERE contato_id IS NULL AND conversa_id IN (SELECT id FROM conversas WHERE contato_id IS NULL AND com_email=?)', id, e); roda('UPDATE conversas SET contato_id=? WHERE contato_id IS NULL AND com_email=?', id, e); }
export function criaContato(d, origem = 'painel') {
  const e = d.email ? email(d.email) : null;
  const nome = linha(d.nome, 120) || e?.split('@')[0]; if (!nome) throw new Falha('Diga o nome ou o e-mail.');
  if (e && um('SELECT id FROM contatos WHERE email=?', e)) throw new Falha('Já existe um contato com esse e-mail.', 409, 'already_exists');
  const et = achaEtapa(d.etapa_id || d.etapa); const id = novoId('cto'); const tags = limpaTags(d.tags);
  tudoOuNada(() => {
    const topo = um('SELECT min(ordem) o FROM contatos WHERE etapa_id=?', et.id)?.o ?? 0;
    roda('INSERT INTO contatos (id,nome,email,telefone,empresa,etapa_id,ordem,valor,notas,origem,externo_id,criado_em,atualizado_em,etapa_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, nome, e, linha(d.telefone, 40), linha(d.empresa, 120), et.id, topo - 1, centavos(d.valor), texto(d.notas, 5000), origem, d.externo_id || null, agora(), agora(), agora());
    roda('INSERT INTO etapa_passagens (contato_id,etapa_id,em) VALUES (?,?,?)', id, et.id, agora());
    if (e && um('SELECT 1 x FROM saidas WHERE email=?', e)) roda("UPDATE contatos SET situacao='descadastrado' WHERE id=?", id); // quem pediu para sair continua fora, mesmo apagado e trazido de novo
    if (e) ligaConversas(id, e);
    for (const t of tags) roda('INSERT OR IGNORE INTO etiquetas VALUES (?,?)', id, t);
    anota(id, 'criado', `Entrou em ${et.nome} (${origem})`);
  });
  const c = pegaContato(id); emite('contato_criado', { contato: c }); for (const t of tags) emite('tag_adicionada', { contato: c, tag: t });
  return c;
}
export function mudaContato(id, d) {
  const a = pegaContato(id); const e = d.email === undefined ? a.email : d.email ? email(d.email) : null;
  if (e && um('SELECT id FROM contatos WHERE email=? AND id<>?', e, id)) throw new Falha('Outro contato já usa esse e-mail.', 409);
  const v = (k, m) => (d[k] === undefined ? a[k] : linha(d[k], m));
  const sit = ['ativo', 'descadastrado'].includes(d.situacao) ? d.situacao : a.situacao;
  tudoOuNada(() => {
    roda('UPDATE contatos SET nome=?,email=?,telefone=?,empresa=?,valor=?,notas=?,situacao=?,atualizado_em=? WHERE id=?', v('nome', 120) || a.nome, e, v('telefone', 40), v('empresa', 120), d.valor === undefined ? a.valor : centavos(d.valor), d.notas === undefined ? a.notas : texto(d.notas, 5000), sit, agora(), id);
    const val = d.valor === undefined ? a.valor : centavos(d.valor); if (val !== a.valor) roda('INSERT INTO valor_mudancas (contato_id,de,para,em) VALUES (?,?,?,?)', id, a.valor, val, agora());
    if (d.responsavel_id !== undefined) { if (d.responsavel_id && !um('SELECT 1 x FROM usuarios WHERE id=?', String(d.responsavel_id))) throw naoAchei('Pessoa da equipe'); roda('UPDATE contatos SET responsavel_id=? WHERE id=?', d.responsavel_id || null, id); }
    if (e && d.situacao !== undefined && sit !== a.situacao) { if (sit === 'ativo') roda('DELETE FROM saidas WHERE email=?', e); else roda('INSERT OR IGNORE INTO saidas VALUES (?,?)', e, agora()); }
    if (d.tags !== undefined) { const n = limpaTags(d.tags); for (const t of a.tags) if (!n.includes(t)) tiraTag(id, t); for (const t of n) poeTag(id, t); }
    if (d.etapa_id || d.etapa) moveContato(id, d.etapa_id || d.etapa, undefined, { forcar: d.forcar });
  });
  const n = pegaContato(id); if (n.valor !== a.valor) emite('valor_mudou', { contato: n, de: a.valor, mudou: n.valor > a.valor ? 'aumentou' : 'diminuiu' }); return n;
}
export function moveContato(id, etapa, antesDe, { forcar = false } = {}) {
  const c = pegaContato(id); const e = achaEtapa(etapa); const falta = c.etapa_id === e.id ? [] : faltaPara(id, e.id); if (falta.length && !forcar) throw new Falha(`Para entrar em ${e.nome}, falta: ${falta.join('; ')}.`, 409, 'stage_requirements');
  const fila = todos('SELECT id, ordem FROM contatos WHERE etapa_id=? AND id<>? ORDER BY ordem, criado_em DESC', e.id, id);
  let i = antesDe ? fila.findIndex((x) => x.id === antesDe) : 0; if (i < 0) i = fila.length;
  fila.splice(i, 0, { id });
  // Só renumera a vizinhança: a ordem é um número quebrado entre os dois vizinhos.
  const antes = fila[i - 1]?.ordem; const depois = fila[i + 1]?.ordem;
  const o = antes === undefined && depois === undefined ? 0 : antes === undefined ? depois - 1 : depois === undefined ? antes + 1 : (antes + depois) / 2;
  roda('UPDATE contatos SET etapa_id=?, ordem=?, atualizado_em=? WHERE id=?', e.id, o, agora(), id);
  if (antes !== undefined && depois !== undefined && depois - antes < 1e-6) fila.forEach((x, k) => roda('UPDATE contatos SET ordem=? WHERE id=?', k, x.id));
  if (c.etapa_id !== e.id) { roda('UPDATE contatos SET etapa_em=? WHERE id=?', agora(), id); roda('INSERT INTO etapa_passagens (contato_id,etapa_id,de_id,em) VALUES (?,?,?,?)', id, e.id, c.etapa_id, agora()); anota(id, 'etapa', `${c.etapa} → ${e.nome}${falta.length ? ` (movido mesmo faltando: ${falta.join('; ')})` : ''}`); emite('etapa_mudou', { contato: pegaContato(id), etapa_id: e.id, etapa: e.nome }); }
  return pegaContato(id);
}
export function poeTag(id, t) { [t] = limpaTags([t]); if (t && roda('INSERT OR IGNORE INTO etiquetas VALUES (?,?)', id, t).changes) { anota(id, 'tag', `Etiqueta "${t}" adicionada`); emite('tag_adicionada', { contato: pegaContato(id), tag: t }); } }
export function tiraTag(id, t) { if (roda('DELETE FROM etiquetas WHERE contato_id=? AND nome=?', id, String(t).toLowerCase()).changes) anota(id, 'tag', `Etiqueta "${linha(t, 40)}" removida`); }
export function descadastra(id) { if (roda("UPDATE contatos SET situacao='descadastrado', atualizado_em=? WHERE id=? AND situacao<>'descadastrado'", agora(), id).changes) { roda('INSERT OR IGNORE INTO saidas SELECT email, ? FROM contatos WHERE id=? AND email IS NOT NULL', agora(), id); anota(id, 'saiu', 'Pediu para não receber mais disparos'); emite('contato_saiu', { contato: pegaContato(id) }); } }
export function salvaEtapas(lista) {
  if (!Array.isArray(lista) || !lista.length || lista.length > 12) throw new Falha('Use de 1 a 12 etapas.');
  const TONS = ['neutro', 'info', 'roxo', 'alerta', 'ok', 'sol', 'rosa', 'erro'];
  tudoOuNada(() => {
    const ficam = lista.map((e, i) => {
      const nome = linha(e.nome, 40); if (!nome) throw new Falha('Toda etapa precisa de nome.'); const h = e.esfria_horas === null || e.esfria_horas === undefined || e.esfria_horas === '' ? null : Number(e.esfria_horas); if (h !== null && (!Number.isInteger(h) || h < 0 || h > 8760)) throw new Falha(`Tempo para esfriar de "${nome}": use de 0 a 365 dias.`);
      const f = e.exige?.regras?.length ? limpaFiltro(e.exige) : null; if (f) { const x = faltaFiltro(f); if (x.length) throw new Falha(`${nome}: ${x[0]}`); } const ex = JSON.stringify(f || []); const tom = TONS.includes(e.tom) ? e.tom : 'neutro';
      if (e.id && um('SELECT id FROM etapas WHERE id=?', e.id)) { roda('UPDATE etapas SET nome=?,tom=?,ordem=? WHERE id=?', nome, tom, i, e.id); if (e.esfria_horas !== undefined) roda('UPDATE etapas SET esfria_horas=? WHERE id=?', h, e.id); if (e.exige !== undefined) roda('UPDATE etapas SET exige=? WHERE id=?', ex, e.id); return e.id; }
      const id = novoId('etp'); roda('INSERT INTO etapas (id,nome,tom,ordem,esfria_horas,exige) VALUES (?,?,?,?,?,?)', id, nome, tom, i, h, ex); return id;
    });
    for (const e of etapas()) if (!ficam.includes(e.id)) { roda('UPDATE contatos SET etapa_id=? WHERE etapa_id=?', ficam[0], e.id); roda('DELETE FROM etapas WHERE id=?', e.id); }
  });
  return etapas();
}
/** Lê CSV com vírgula ou ponto e vírgula, com aspas. */
export function leCsv(t) {
  t = String(t || '').replace(/^\uFEFF/, ''); const p1 = t.split('\n')[0]; const sep = p1.split(';').length > p1.split(',').length ? ';' : ',';
  const linhas = [[]]; let c = ''; let asp = false;
  for (let i = 0; i < t.length; i++) {
    const x = t[i];
    if (asp) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else asp = false; } else c += x; }
    else if (x === '"') asp = true; else if (x === sep) { linhas.at(-1).push(c); c = ''; } else if (x === '\n') { linhas.at(-1).push(c.replace(/\r$/, '')); c = ''; linhas.push([]); } else c += x;
  }
  linhas.at(-1).push(c); return linhas.filter((l) => l.some((x) => x.trim()));
}
export function importaCsv(t) {
  const l = leCsv(t); if (l.length < 2) throw new Falha('A planilha precisa de cabeçalho e pelo menos uma linha.');
  if (l.length > 20001) throw new Falha('Importe até 20 mil linhas por vez.');
  const limpo = (x) => x.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const cab = l[0].map(limpo); const acha = (...n) => cab.findIndex((x) => n.includes(x));
  const ix = { nome: acha('nome', 'name', 'cliente'), email: acha('email', 'e-mail', 'mail'), telefone: acha('telefone', 'phone', 'whatsapp', 'celular'), empresa: acha('empresa', 'company'), tags: acha('tags', 'etiquetas') };
  if (ix.email < 0) throw new Falha('Não achei a coluna "email" no cabeçalho.');
  const r = { criados: 0, repetidos: 0, erros: [] };
  tudoOuNada(() => l.slice(1).forEach((x, i) => {
    const d = Object.fromEntries(Object.entries(ix).filter(([, k]) => k >= 0).map(([n, k]) => [n, (x[k] || '').trim()]));
    try { if (!d.email) throw new Falha('sem e-mail'); criaContato(d, 'planilha'); r.criados++; } catch (e) { if (e.status === 409) r.repetidos++; else if (r.erros.length < 50) r.erros.push(`Linha ${i + 2}: ${e.message}`); }
  }));
  return r;
}
