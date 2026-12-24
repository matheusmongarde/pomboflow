// Catálogo de campos e comparações. É um só para condição de fluxo, público de disparo e API:
// o que dá para filtrar num lugar dá para filtrar em todos.
import { db, um, todos, ajuste, linha, Falha } from './db.mjs';

const dias = (x) => `(julianday('now') - julianday(${x}))`;
const ult = (d) => `(SELECT max(m.criada_em) FROM mensagens m WHERE m.contato_id=c.id AND m.direcao='${d}')`;
const ULTIMA = "(SELECT m.id FROM mensagens m WHERE m.contato_id=c.id AND m.direcao='entrada' ORDER BY m.criada_em DESC LIMIT 1)"; const FLUXO = (w) => `SELECT x.automacao_id v FROM execucoes x WHERE x.contato_id=c.id${w}`; const CAMP = (w) => `SELECT m.campanha_id v FROM mensagens m WHERE m.contato_id=c.id AND m.campanha_id IS NOT NULL AND ${w}`; const RAS = (t) => `EXISTS(SELECT 1 FROM rastros r WHERE r.mensagem_id=m.id AND r.automatico=0 AND r.tipo='${t}')`;
/** tipo: texto, numero, lista (uma das opções) ou conjunto (tem ou não tem). */
export const CAMPOS = {
  nome: { nome: 'Nome', tipo: 'texto', sql: 'c.nome' }, email: { nome: 'E-mail', tipo: 'texto', sql: 'c.email' }, empresa: { nome: 'Empresa', tipo: 'texto', sql: 'c.empresa' },
  telefone: { nome: 'Telefone', tipo: 'texto', sql: 'c.telefone' }, notas: { nome: 'Anotações', tipo: 'texto', sql: 'c.notas' },
  dominio: { nome: 'Domínio do e-mail', tipo: 'texto', sql: "lower(substr(c.email,instr(c.email,'@')+1))" },
  valor: { nome: 'Valor em reais', tipo: 'numero', sql: '(c.valor/100.0)' }, etapa: { nome: 'Etapa do funil', tipo: 'lista', sql: 'c.etapa_id' },
  origem: { nome: 'De onde veio', tipo: 'lista', sql: 'c.origem' }, tag: { nome: 'Etiqueta', tipo: 'conjunto', sql: 'SELECT nome v FROM etiquetas WHERE contato_id=c.id' },
  intencao: { nome: 'Do que fala o último e-mail recebido', tipo: 'conjunto', sql: 'SELECT j.value v FROM (SELECT intencoes FROM sinais WHERE contato_id=c.id ORDER BY em DESC LIMIT 1) s, json_each(s.intencoes) j' },
  resposta: { nome: 'O que a pessoa escreveu por último', tipo: 'texto', grupo: 'resposta', sql: `(SELECT so_novo(m.texto) FROM mensagens m WHERE m.id=${ULTIMA})` }, resposta_assunto: { nome: 'Assunto do último e-mail recebido', tipo: 'texto', grupo: 'resposta', sql: `(SELECT m.assunto FROM mensagens m WHERE m.id=${ULTIMA})` },
  anexos: { nome: 'Quantos anexos vieram no último e-mail', tipo: 'numero', grupo: 'resposta', sql: `(SELECT count(*) FROM anexos a WHERE a.uso='anexo' AND a.mensagem_id=${ULTIMA})` }, anexo_tipo: { nome: 'Tipo do anexo recebido', tipo: 'conjunto', grupo: 'resposta', livre: true, dica: 'pdf', sql: `SELECT extensao(a.nome) v FROM anexos a WHERE a.uso='anexo' AND a.mensagem_id=${ULTIMA}` },
  etapa_antes: { nome: 'Etapa de onde veio', tipo: 'lista', grupo: 'funil', opcoes: 'etapa', sql: '(SELECT p.de_id FROM etapa_passagens p WHERE p.contato_id=c.id ORDER BY p.id DESC LIMIT 1)' }, etapa_passou: { nome: 'Caminho no funil', tipo: 'conjunto', grupo: 'funil', opcoes: 'etapa', ops: { contem: 'já passou por', nao_contem: 'nunca passou por' }, sql: 'SELECT p.etapa_id v FROM etapa_passagens p WHERE p.contato_id=c.id' },
  valor_mudou: { nome: 'Última mudança no valor', tipo: 'lista', grupo: 'funil', sql: "coalesce((SELECT CASE WHEN w.para>w.de THEN 'aumentou' ELSE 'diminuiu' END FROM valor_mudancas w WHERE w.contato_id=c.id ORDER BY w.id DESC LIMIT 1),'nunca mudou')" }, dias_valor: { nome: 'Dias desde que o valor mudou', tipo: 'numero', grupo: 'funil', sql: dias('(SELECT max(w.em) FROM valor_mudancas w WHERE w.contato_id=c.id)') }, responsavel: { nome: 'Quem cuida do cliente', tipo: 'lista', sql: 'c.responsavel_id' },
  fluxo: { nome: 'Automações', tipo: 'conjunto', grupo: 'fluxos', opcoes: 'fluxo', ops: { contem: 'está agora em', nao_contem: 'não está agora em', vazio: 'não está em nenhuma', preenchido: 'está em alguma' }, sql: FLUXO(" AND x.estado='andando'") }, fluxo_ja: { nome: 'Automações por onde passou', tipo: 'conjunto', grupo: 'fluxos', opcoes: 'fluxo', ops: { contem: 'já entrou em', nao_contem: 'nunca entrou em', vazio: 'nunca entrou em nenhuma', preenchido: 'já entrou em alguma' }, sql: FLUXO('') }, fluxo_fim: { nome: 'Automações concluídas', tipo: 'conjunto', grupo: 'fluxos', opcoes: 'fluxo', ops: { contem: 'concluiu', nao_contem: 'não concluiu', vazio: 'não concluiu nenhuma', preenchido: 'concluiu alguma' }, sql: FLUXO(" AND x.estado='terminou'") },
  disparo: { nome: 'Disparos recebidos', tipo: 'conjunto', grupo: 'disparos', opcoes: 'disparo', ops: { contem: 'recebeu', nao_contem: 'não recebeu', vazio: 'nunca recebeu', preenchido: 'já recebeu algum' }, sql: CAMP("EXISTS(SELECT 1 FROM entregas e WHERE e.mensagem_id=m.id AND e.estado IN ('entregue','enviado'))") }, disparo_clicou: { nome: 'Disparos em que clicou', tipo: 'conjunto', grupo: 'disparos', opcoes: 'disparo', ops: { contem: 'clicou em', nao_contem: 'não clicou em', vazio: 'nunca clicou', preenchido: 'já clicou em algum' }, sql: CAMP(RAS('clicou')) }, disparo_respondeu: { nome: 'Disparos que respondeu', tipo: 'conjunto', grupo: 'disparos', opcoes: 'disparo', ops: { contem: 'respondeu', nao_contem: 'não respondeu', vazio: 'nunca respondeu', preenchido: 'já respondeu algum' }, sql: CAMP("EXISTS(SELECT 1 FROM mensagens r WHERE r.direcao='entrada' AND r.contato_id=m.contato_id AND r.criada_em>m.criada_em AND (r.in_reply_to=m.message_id OR r.conversa_id=m.conversa_id))") }, dias_disparo: { nome: 'Dias desde o último disparo', tipo: 'numero', grupo: 'disparos', sql: dias("(SELECT max(e.saiu_em) FROM entregas e JOIN mensagens m ON m.id=e.mensagem_id WHERE m.contato_id=c.id AND m.campanha_id IS NOT NULL)") },
  reuniao: { nome: 'Reuniões', tipo: 'conjunto', grupo: 'reunioes', ops: { contem: 'tem uma', nao_contem: 'não tem nenhuma', vazio: 'nunca marcou', preenchido: 'já marcou alguma' }, sql: "SELECT CASE WHEN r.estado<>'marcada' THEN 'cancelada' WHEN r.fim<strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 'realizada' ELSE 'marcada' END v FROM reunioes r WHERE r.contato_id=c.id" },
  dias_cadastro: { nome: 'Dias desde o cadastro', tipo: 'numero', sql: dias('c.criado_em') }, dias_etapa: { nome: 'Dias parado na etapa', tipo: 'numero', sql: dias('c.etapa_em') },
  dias_recebido: { nome: 'Dias desde o último e-mail recebido', tipo: 'numero', sql: dias(ult('entrada')) }, dias_enviado: { nome: 'Dias desde o meu último e-mail', tipo: 'numero', sql: dias(ult('saida')) },
  dias_sem_falar: { nome: 'Dias sem nenhum e-mail', tipo: 'numero', sql: dias('(SELECT max(m.criada_em) FROM mensagens m WHERE m.contato_id=c.id)') },
  recebidos: { nome: 'Quantos e-mails a pessoa mandou', tipo: 'numero', sql: "(SELECT count(*) FROM mensagens m WHERE m.contato_id=c.id AND m.direcao='entrada')" },
  enviei: { nome: 'O que eu já escrevi para a pessoa', tipo: 'conjunto', livre: true, dica: 'proposta', ops: { contem: 'tem a palavra', nao_contem: 'não tem a palavra', vazio: 'nunca escrevi', preenchido: 'já escrevi algo' }, palavra: true, sql: "SELECT m.assunto||' '||m.texto v FROM mensagens m WHERE m.contato_id=c.id AND m.direcao='saida' AND m.origem<>'aviso' AND EXISTS(SELECT 1 FROM entregas e WHERE e.mensagem_id=m.id AND e.estado IN ('entregue','enviado'))" },
  enviei_anexo: { nome: 'Quantos arquivos eu já mandei', tipo: 'numero', sql: "(SELECT count(*) FROM anexos a JOIN mensagens m ON m.id=a.mensagem_id WHERE a.uso='anexo' AND m.direcao='saida' AND m.origem<>'aviso' AND m.contato_id=c.id)" },
  enviados: { nome: 'Quantos e-mails eu mandei', tipo: 'numero', sql: "(SELECT count(*) FROM mensagens m WHERE m.contato_id=c.id AND m.direcao='saida' AND m.origem<>'aviso')" },
  dias_abriu: { nome: 'Dias desde que abriu um e-mail', tipo: 'numero', sql: dias("(SELECT max(r.em) FROM rastros r JOIN mensagens m ON m.id=r.mensagem_id WHERE m.contato_id=c.id AND r.automatico=0)") }, dias_clicou: { nome: 'Dias desde que clicou num link', tipo: 'numero', sql: dias("(SELECT max(r.em) FROM rastros r JOIN mensagens m ON m.id=r.mensagem_id WHERE m.contato_id=c.id AND r.tipo='clicou' AND r.automatico=0)") },
  horas_reuniao: { nome: 'Horas até a próxima reunião', tipo: 'numero', sql: "((julianday((SELECT min(r.inicio) FROM reunioes r WHERE r.contato_id=c.id AND r.estado='marcada' AND r.inicio>strftime('%Y-%m-%dT%H:%M:%fZ','now'))) - julianday('now'))*24)" },
  hora: { nome: 'Hora de agora', tipo: 'numero', agora: 'hour' }, dia_semana: { nome: 'Dia da semana', tipo: 'lista', agora: 'weekday' },
};
export const DIAS = { Sun: 'domingo', Mon: 'segunda', Tue: 'terça', Wed: 'quarta', Thu: 'quinta', Fri: 'sexta', Sat: 'sábado' };
export const OPERADORES = { igual: 'é', diferente: 'não é', contem: 'contém', nao_contem: 'não contém', comeca: 'começa com', termina: 'termina com', maior: 'é maior que', menor: 'é menor que', vazio: 'está vazio', preenchido: 'está preenchido' };
export const OP_DE = { texto: ['contem', 'nao_contem', 'comeca', 'termina', 'igual', 'diferente', 'preenchido', 'vazio'], numero: ['maior', 'menor', 'igual', 'diferente', 'vazio', 'preenchido'], lista: ['igual', 'diferente'], conjunto: ['contem', 'nao_contem', 'vazio', 'preenchido'], dado: Object.keys(OPERADORES) };
const DADO = /^dados\.[a-z0-9_]{1,40}(\.[a-z0-9_]{1,60}){0,6}$/i;
const semValor = (op) => op === 'vazio' || op === 'preenchido';
export const plano = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Confere e enxuga. `dados` diz se o filtro pode olhar o que chegou no fluxo (API, resposta de outro sistema). Uma regra pode ser um grupo: (A e B) ou C. */
export function limpaFiltro(f, { dados = false } = {}) {
  const c = { n: 0 }; const grupo = (g, fundo) => { if (fundo > 3) throw new Falha('Use até 3 grupos, um dentro do outro.'); const l = Array.isArray(g?.regras) ? g.regras : []; return { juncao: g?.juncao === 'alguma' ? 'alguma' : 'todas', regras: l.map((r) => { if (++c.n > 40) throw new Falha('Use até 40 regras por filtro.'); return Array.isArray(r?.regras) ? grupo(r, fundo + 1) : umaRegra(r, dados); }).filter((r) => !r.regras || r.regras.length) }; };
  return grupo(f, 1);
}
function umaRegra(r, dados) {
  const campo = linha(r?.campo, 200); const c = Object.hasOwn(CAMPOS, campo) ? CAMPOS[campo] : null; if (!c && !(dados && DADO.test(campo))) throw new Falha(`Campo desconhecido: "${linha(campo, 40)}". Use: ${Object.keys(CAMPOS).join(', ')}${dados ? ' ou dados.nome' : ''}.`);
  const ops = OP_DE[c?.tipo || 'dado']; const op = r.op || ops[0]; if (!ops.includes(op)) throw new Falha(`"${c?.nome || campo}" não aceita "${linha(op, 20)}". Use: ${ops.join(', ')}.`);
  return { campo, op, valor: semValor(op) ? '' : linha(r.valor, 200) };
}
/** Todas as regras, sem os grupos. */
export const soltas = (f) => (f?.regras || []).flatMap((r) => (r.regras ? soltas(r) : [r]));
/** O que ainda falta preencher, para avisar antes de ligar. */
export const faltaFiltro = (f) => soltas(f).filter((r) => !semValor(r.op) && (!String(r.valor).trim() || (CAMPOS[r.campo]?.tipo === 'numero' && !Number.isFinite(numero(r.valor))))).map((r) => `Complete a regra "${CAMPOS[r.campo]?.nome || r.campo}".`);
const numero = (v) => { const t = String(v ?? '').trim(); return t ? Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t) : NaN; };

function compara(op, a, b) { // valores que já estão na memória
  const la = Array.isArray(a) ? a.map(plano) : null; const vazio = a === undefined || a === null || a === '' || (la && !la.length);
  if (op === 'vazio') return vazio; if (op === 'preenchido') return !vazio; const pb = plano(b);
  if (op === 'contem' || op === 'nao_contem') { const t = la ? la.includes(pb) : plano(typeof a === 'object' ? JSON.stringify(a) : a).includes(pb); return op === 'contem' ? t : !t; }
  if (op === 'comeca') return plano(typeof a === 'object' ? JSON.stringify(a) : a).trim().startsWith(pb); if (op === 'termina') return plano(typeof a === 'object' ? JSON.stringify(a) : a).trim().endsWith(pb);
  const na = numero(a); const nb = numero(b); if (op === 'maior') return na > nb; if (op === 'menor') return na < nb;
  const ig = Number.isFinite(na) && Number.isFinite(nb) ? na === nb : plano(a) === pb; return op === 'igual' ? ig : !ig;
}
const relogio = (parte) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: ajuste('fuso', 'America/Sao_Paulo'), hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(Date.now()).map((x) => [x.type, x.value])); return parte === 'weekday' ? DIAS[p.weekday] : Number(p.hour); };
db.function('extensao', { deterministic: true }, (n) => /\.([a-z0-9]{1,8})$/i.exec(String(n || ''))?.[1].toLowerCase() || '');
const semAcento = (x) => `sem_acento(${x})`;
function umaSql(r) {
  const c = CAMPOS[r.campo]; if (c.agora) return [compara(r.op, relogio(c.agora), r.valor) ? '1=1' : '1=0', []];
  if (c.tipo === 'conjunto') { if (semValor(r.op)) return [`${r.op === 'vazio' ? 'NOT ' : ''}EXISTS(${c.sql})`, []]; return [`${r.op === 'nao_contem' ? 'NOT ' : ''}EXISTS(SELECT 1 FROM (${c.sql}) z WHERE ${c.palavra ? `instr(${semAcento('z.v')},?)>0` : `${semAcento('z.v')}=?`})`, [plano(r.valor)]]; }
  if (r.op === 'vazio') return [`coalesce(${c.sql},'')=''`, []]; if (r.op === 'preenchido') return [`coalesce(${c.sql},'')<>''`, []];
  if (c.tipo === 'numero') { const n = numero(r.valor); if (!Number.isFinite(n)) return ['1=0', []]; return [{ maior: `${c.sql} > ?`, menor: `${c.sql} < ?`, igual: `cast(${c.sql} as integer) = cast(? as integer)`, diferente: `cast(${c.sql} as integer) <> cast(? as integer)` }[r.op], [n]]; }
  const x = semAcento(`coalesce(${c.sql},'')`); if (r.op === 'igual') return [`${x}=?`, [plano(r.valor)]]; if (r.op === 'diferente') return [`${x}<>?`, [plano(r.valor)]];
  if (r.op === 'comeca') return [`instr(trim(${x},' '||char(10)||char(13)||char(9)),?)=1`, [plano(r.valor)]]; if (r.op === 'termina') { const v = plano(r.valor); return [`substr(trim(${x},' '||char(10)||char(13)||char(9)),-length(?))=?`, [v, v]]; }
  return [`instr(${x},?)${r.op === 'contem' ? '>0' : '=0'}`, [plano(r.valor)]];
}
/** Vira um pedaço de WHERE sobre "contatos c". Os valores vão sempre à parte, nunca dentro do SQL. */
export function sqlDoFiltro(f) { const l = f.regras.map((r) => (r.regras ? sqlDoFiltro(r) : umaSql(r))); return l.length ? [`(${l.map((x) => x[0]).join(f.juncao === 'alguma' ? ' OR ' : ' AND ')})`, l.flatMap((x) => x[1])] : ['1=1', []]; }
export const pegaDado = (dados, caminho) => caminho.split('.').reduce((o, k) => (o && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined), dados);
const umaBate = (r, contatoId, dados) => { if (r.campo.startsWith('dados.')) return compara(r.op, pegaDado(dados, r.campo.slice(6)), r.valor); const [w, a] = umaSql(r); return Boolean(um(`SELECT 1 x FROM contatos c WHERE c.id=? AND ${w}`, contatoId, ...a)); };
export function bate(f, contatoId, dados = {}) {
  if (!f?.regras?.length) return true; const uma = (r) => (r.regras ? bate(r, contatoId, dados) : umaBate(r, contatoId, dados));
  return f.juncao === 'alguma' ? f.regras.some(uma) : f.regras.every(uma);
}
/** Quanto vale o campo para esta pessoa agora, em palavras. */
function quantoE(r, contatoId, dados) {
  if (r.campo.startsWith('dados.')) { const v = pegaDado(dados, r.campo.slice(6)); return v === undefined || v === null || v === '' ? '' : linha(typeof v === 'object' ? JSON.stringify(v) : v, 80); }
  const c = CAMPOS[r.campo]; if (c.agora) return String(relogio(c.agora));
  if (c.palavra) return ''; if (c.tipo === 'conjunto') return todos(`SELECT (SELECT group_concat(v, char(31)) FROM (SELECT DISTINCT v FROM (${c.sql}) LIMIT 6)) v FROM contatos c WHERE c.id=?`, contatoId).flatMap((x) => (x.v ? x.v.split('\x1f') : [])).map((v) => nomeDo(r.campo, v)).join(', ');
  const v = um(`SELECT ${c.sql} v FROM contatos c WHERE c.id=?`, contatoId)?.v; if (v === null || v === undefined || v === '') return ''; return c.tipo === 'numero' ? String(Math.round(v * 10) / 10).replace('.', ',') : nomeDo(r.campo, linha(v, 80));
}
const LISTAS = { etapa: () => todos('SELECT id valor, nome FROM etapas ORDER BY ordem'), fluxo: () => todos('SELECT id valor, nome FROM automacoes ORDER BY nome LIMIT 300'), disparo: () => todos('SELECT id valor, nome FROM campanhas ORDER BY criada_em DESC LIMIT 300'), responsavel: () => todos('SELECT id valor, nome FROM usuarios ORDER BY nome') };
const nomeDo = (campo, v) => { const f = LISTAS[CAMPOS[campo]?.opcoes || campo]; return f ? f().find((x) => x.valor === v)?.nome || String(v) : String(v); };
/** Regra por regra: o que pedia, quanto era e se passou. É o que explica por que a pessoa foi por aquele caminho. */
export function porque(f, contatoId, dados = {}) {
  return soltas(f).slice(0, 40).map((r) => { const c = CAMPOS[r.campo]; const pede = `${c?.nome || r.campo.replace(/^dados\./, '')} ${c?.ops?.[r.op] || OPERADORES[r.op]}${semValor(r.op) ? '' : ` ${nomeDo(r.campo, r.valor)}`}`; return { pede: linha(pede, 200), era: quantoE(r, contatoId, dados), ok: umaBate(r, contatoId, dados), ...(r.campo.startsWith('dados.') ? { dado: 1 } : {}) }; });
}
/** O que a tela e a API precisam para montar um filtro. */
export function catalogo(intencoes = []) {
  const op = { ...Object.fromEntries(Object.entries(LISTAS).map(([k, f]) => [k, f()])), reuniao: [['marcada', 'marcada'], ['realizada', 'realizada'], ['cancelada', 'cancelada']].map(([valor, nome]) => ({ valor, nome })), valor_mudou: ['aumentou', 'diminuiu', 'nunca mudou'].map((x) => ({ valor: x, nome: x })), dia_semana: Object.values(DIAS).map((d) => ({ valor: d, nome: d })), intencao: intencoes.map((i) => ({ valor: i.id, nome: i.nome })), origem: todos('SELECT DISTINCT origem valor, origem nome FROM contatos ORDER BY 1'), tag: todos('SELECT DISTINCT nome valor, nome FROM etiquetas ORDER BY 1 LIMIT 300') };
  return { campos: Object.entries(CAMPOS).map(([id, c]) => ({ id, nome: c.nome, tipo: c.tipo, grupo: c.grupo || '', ops: c.ops, livre: c.livre, dica: c.dica, opcoes: op[c.opcoes || id] })), grupos: { '': 'Cliente', resposta: 'O que ele respondeu', funil: 'Funil e valor', fluxos: 'Automações', disparos: 'Disparos', reunioes: 'Reuniões' }, operadores: OPERADORES, operadores_por_tipo: OP_DE };
}
