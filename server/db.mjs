// Banco próprio (SQLite que já vem no Node). Um arquivo só: data/pomboflow.sqlite (ou carteiro.sqlite, o nome antigo).
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PASTA = path.resolve(process.env.PASTA_DADOS || path.join(RAIZ, 'data'));
export const ANEXOS = path.join(PASTA, 'anexos');
process.umask(0o077); // o que o programa cria só o dono do programa lê
fs.mkdirSync(ANEXOS, { recursive: true, mode: 0o700 });
export const MARCA = JSON.parse(fs.readFileSync(path.join(RAIZ, 'marca.json'), 'utf8'));

export const db = new DatabaseSync(fs.existsSync(path.join(PASTA, 'carteiro.sqlite')) ? path.join(PASTA, 'carteiro.sqlite') : path.join(PASTA, 'pomboflow.sqlite'));
for (const f of ['carteiro', 'pomboflow'].flatMap((n) => ['', '-wal', '-shm'].map((x) => path.join(PASTA, `${n}.sqlite${x}`)))) try { fs.chmodSync(f, 0o600); } catch {} // bancos antigos nasceram abertos
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL;');
db.exec(`
CREATE TABLE IF NOT EXISTS ajustes (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS usuarios (
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE, senha TEXT NOT NULL,
  papel TEXT NOT NULL DEFAULT 'equipe', criado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessoes (
  hash TEXT PRIMARY KEY, usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, expira_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chaves (
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, prefixo TEXT NOT NULL, hash TEXT NOT NULL UNIQUE,
  escopo TEXT NOT NULL DEFAULT 'tudo', ativa INTEGER NOT NULL DEFAULT 1, usada_em TEXT, criada_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS repeticoes (
  chave_id TEXT NOT NULL, codigo TEXT NOT NULL, corpo_hash TEXT NOT NULL, resposta TEXT NOT NULL, criada_em TEXT NOT NULL,
  PRIMARY KEY (chave_id, codigo));

CREATE TABLE IF NOT EXISTS conexoes (
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, tipo TEXT NOT NULL, config TEXT NOT NULL DEFAULT '{}', segredo TEXT NOT NULL DEFAULT '',
  por_hora INTEGER, ativa INTEGER NOT NULL DEFAULT 1, testada_em TEXT, erro TEXT NOT NULL DEFAULT '', imap_estado TEXT NOT NULL DEFAULT '{}', criada_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dominios (
  id TEXT PRIMARY KEY, dominio TEXT NOT NULL UNIQUE, conexao_id TEXT NOT NULL REFERENCES conexoes(id) ON DELETE CASCADE,
  seletor TEXT NOT NULL, dkim_privada TEXT NOT NULL, dkim_publica TEXT NOT NULL,
  dns TEXT NOT NULL DEFAULT '{}', pronto INTEGER NOT NULL DEFAULT 0, conferido_em TEXT, criado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS remetentes (
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE, conexao_id TEXT NOT NULL REFERENCES conexoes(id) ON DELETE CASCADE,
  assinatura TEXT NOT NULL DEFAULT '', padrao INTEGER NOT NULL DEFAULT 0, criado_em TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS etapas (id TEXT PRIMARY KEY, nome TEXT NOT NULL, tom TEXT NOT NULL DEFAULT 'neutro', ordem INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS contatos (
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, email TEXT UNIQUE, telefone TEXT NOT NULL DEFAULT '', empresa TEXT NOT NULL DEFAULT '',
  etapa_id TEXT NOT NULL REFERENCES etapas(id), ordem REAL NOT NULL DEFAULT 0, valor INTEGER NOT NULL DEFAULT 0, notas TEXT NOT NULL DEFAULT '',
  situacao TEXT NOT NULL DEFAULT 'ativo', origem TEXT NOT NULL DEFAULT 'painel', externo_id TEXT, criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS contatos_etapa ON contatos(etapa_id, ordem);
CREATE TABLE IF NOT EXISTS etiquetas (contato_id TEXT NOT NULL REFERENCES contatos(id) ON DELETE CASCADE, nome TEXT NOT NULL, PRIMARY KEY (contato_id, nome));
CREATE INDEX IF NOT EXISTS etiquetas_nome ON etiquetas(nome);
CREATE TABLE IF NOT EXISTS historico (
  id INTEGER PRIMARY KEY, contato_id TEXT NOT NULL REFERENCES contatos(id) ON DELETE CASCADE, tipo TEXT NOT NULL, texto TEXT NOT NULL, criado_em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS historico_contato ON historico(contato_id, id);
CREATE TABLE IF NOT EXISTS bloqueios (email TEXT PRIMARY KEY, motivo TEXT NOT NULL, criado_em TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS modelos (
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, assunto TEXT NOT NULL DEFAULT '', previa TEXT NOT NULL DEFAULT '', modo TEXT NOT NULL DEFAULT 'blocos',
  blocos TEXT NOT NULL DEFAULT '[]', html TEXT NOT NULL DEFAULT '', tema TEXT NOT NULL DEFAULT '{}', criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS campanhas (
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, modelo_id TEXT NOT NULL, remetente_id TEXT NOT NULL, publico TEXT NOT NULL,
  agendada_para TEXT, por_hora INTEGER, estado TEXT NOT NULL DEFAULT 'rascunho', total INTEGER NOT NULL DEFAULT 0, pulados INTEGER NOT NULL DEFAULT 0, criada_em TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS conversas (
  id TEXT PRIMARY KEY, contato_id TEXT REFERENCES contatos(id) ON DELETE CASCADE, remetente_id TEXT, assunto TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'aberta', nao_lidas INTEGER NOT NULL DEFAULT 0, ultima_em TEXT NOT NULL, ultima_direcao TEXT NOT NULL DEFAULT 'saida',
  conexao_id TEXT, com_nome TEXT NOT NULL DEFAULT '', com_email TEXT NOT NULL DEFAULT '', pasta TEXT NOT NULL DEFAULT 'entrada', pasta_antes TEXT NOT NULL DEFAULT '',
  favorita INTEGER NOT NULL DEFAULT 0, lixeira_em TEXT);
CREATE INDEX IF NOT EXISTS conversas_ultima ON conversas(ultima_em);
CREATE TABLE IF NOT EXISTS mensagens (
  id TEXT PRIMARY KEY, direcao TEXT NOT NULL, conversa_id TEXT REFERENCES conversas(id) ON DELETE CASCADE, contato_id TEXT REFERENCES contatos(id) ON DELETE SET NULL,
  remetente_id TEXT, conexao_id TEXT, de TEXT NOT NULL, de_nome TEXT NOT NULL DEFAULT '', para TEXT NOT NULL DEFAULT '[]', cc TEXT NOT NULL DEFAULT '[]', responder_a TEXT NOT NULL DEFAULT '',
  assunto TEXT NOT NULL DEFAULT '', html TEXT NOT NULL DEFAULT '', texto TEXT NOT NULL DEFAULT '', message_id TEXT NOT NULL, in_reply_to TEXT NOT NULL DEFAULT '', refs TEXT NOT NULL DEFAULT '',
  cabecalhos TEXT NOT NULL DEFAULT '{}', origem TEXT NOT NULL DEFAULT 'painel', campanha_id TEXT, automacao_id TEXT, autenticacao TEXT NOT NULL DEFAULT '{}',
  bruta BLOB, criada_em TEXT NOT NULL, agendada_para TEXT);
DROP INDEX IF EXISTS mensagens_mid; -- cada endereço tem a caixa dele: a mesma mensagem pode chegar em dois
CREATE UNIQUE INDEX IF NOT EXISTS mensagens_mid_caixa ON mensagens(message_id, direcao, de, conexao_id, coalesce(remetente_id,''));
CREATE INDEX IF NOT EXISTS mensagens_mid_so ON mensagens(message_id);
CREATE INDEX IF NOT EXISTS mensagens_conversa ON mensagens(conversa_id, criada_em);
CREATE INDEX IF NOT EXISTS mensagens_contato ON mensagens(contato_id, criada_em);
CREATE INDEX IF NOT EXISTS mensagens_campanha ON mensagens(campanha_id);
CREATE TABLE IF NOT EXISTS anexos (
  id TEXT PRIMARY KEY, mensagem_id TEXT REFERENCES mensagens(id) ON DELETE CASCADE, nome TEXT NOT NULL, tipo TEXT NOT NULL, tamanho INTEGER NOT NULL,
  cid TEXT NOT NULL DEFAULT '', uso TEXT NOT NULL DEFAULT 'anexo', criado_em TEXT NOT NULL, nivel TEXT NOT NULL DEFAULT '', motivo TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS entregas (
  id TEXT PRIMARY KEY, mensagem_id TEXT NOT NULL REFERENCES mensagens(id) ON DELETE CASCADE, conexao_id TEXT NOT NULL, destinatario TEXT NOT NULL,
  estado TEXT NOT NULL, tentativas INTEGER NOT NULL DEFAULT 0, proxima_em TEXT NOT NULL, detalhe TEXT NOT NULL DEFAULT '', simulada INTEGER NOT NULL DEFAULT 0,
  saiu_em TEXT, concluida_em TEXT, criada_em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS entregas_fila ON entregas(estado, proxima_em);
CREATE INDEX IF NOT EXISTS entregas_mensagem ON entregas(mensagem_id);
CREATE INDEX IF NOT EXISTS entregas_concluida ON entregas(concluida_em);
CREATE INDEX IF NOT EXISTS entregas_saiu ON entregas(conexao_id, saiu_em);

CREATE TABLE IF NOT EXISTS automacoes (
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, gatilho TEXT NOT NULL, passos TEXT NOT NULL DEFAULT '[]', ativa INTEGER NOT NULL DEFAULT 0,
  repetir INTEGER NOT NULL DEFAULT 0, criada_em TEXT NOT NULL, atualizada_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS execucoes (
  id TEXT PRIMARY KEY, automacao_id TEXT NOT NULL REFERENCES automacoes(id) ON DELETE CASCADE, contato_id TEXT NOT NULL REFERENCES contatos(id) ON DELETE CASCADE,
  passo_id TEXT, estado TEXT NOT NULL DEFAULT 'andando', proxima_em TEXT NOT NULL, registro TEXT NOT NULL DEFAULT '[]', criada_em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS execucoes_fila ON execucoes(estado, proxima_em);
CREATE INDEX IF NOT EXISTS execucoes_par ON execucoes(automacao_id, contato_id);

CREATE TABLE IF NOT EXISTS ganchos (id TEXT PRIMARY KEY, url TEXT NOT NULL, eventos TEXT NOT NULL, segredo TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS gancho_envios (
  id TEXT PRIMARY KEY, gancho_id TEXT NOT NULL REFERENCES ganchos(id) ON DELETE CASCADE, evento TEXT NOT NULL, corpo TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'fila',
  tentativas INTEGER NOT NULL DEFAULT 0, proxima_em TEXT NOT NULL, detalhe TEXT NOT NULL DEFAULT '', criado_em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS gancho_fila ON gancho_envios(estado, proxima_em);
`);

db.function('sem_acento', { deterministic: true }, (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
db.function('sorte', { deterministic: true }, (t) => crypto.createHash('sha1').update(String(t)).digest('hex'));
const temColuna = (t, c) => db.prepare(`SELECT 1 x FROM pragma_table_info(?) WHERE name=?`).get(t, c);
if (!temColuna('conversas', 'pasta')) { // banco de antes da caixa de e-mail: guarda uma cópia e refaz a tabela
  const copia = path.join(PASTA, 'antes-da-caixa.sqlite'); if (!fs.existsSync(copia)) { db.prepare('VACUUM INTO ?').run(copia); fs.chmodSync(copia, 0o600); }
  db.exec('PRAGMA foreign_keys=OFF'); db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`CREATE TABLE conversas_nova (
  id TEXT PRIMARY KEY, contato_id TEXT REFERENCES contatos(id) ON DELETE CASCADE, remetente_id TEXT, assunto TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'aberta', nao_lidas INTEGER NOT NULL DEFAULT 0, ultima_em TEXT NOT NULL, ultima_direcao TEXT NOT NULL DEFAULT 'saida',
  conexao_id TEXT, com_nome TEXT NOT NULL DEFAULT '', com_email TEXT NOT NULL DEFAULT '', pasta TEXT NOT NULL DEFAULT 'entrada', pasta_antes TEXT NOT NULL DEFAULT '',
  favorita INTEGER NOT NULL DEFAULT 0, lixeira_em TEXT);
      INSERT INTO conversas_nova (id,contato_id,remetente_id,assunto,estado,nao_lidas,ultima_em,ultima_direcao,conexao_id,com_nome,com_email)
        SELECT v.id,v.contato_id,v.remetente_id,v.assunto,v.estado,v.nao_lidas,v.ultima_em,v.ultima_direcao,(SELECT conexao_id FROM mensagens WHERE conversa_id=v.id ORDER BY criada_em LIMIT 1),c.nome,coalesce(c.email,'') FROM conversas v JOIN contatos c ON c.id=v.contato_id;
      DROP TABLE conversas; ALTER TABLE conversas_nova RENAME TO conversas; CREATE INDEX conversas_ultima ON conversas(ultima_em);`);
    if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('O banco não passou na conferência. Nada foi mudado.');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys=ON'); }
}
if (!temColuna('anexos', 'nivel')) db.exec("ALTER TABLE anexos ADD COLUMN nivel TEXT NOT NULL DEFAULT ''; ALTER TABLE anexos ADD COLUMN motivo TEXT NOT NULL DEFAULT ''");
const semSaidas = !db.prepare("SELECT 1 x FROM sqlite_master WHERE name='saidas'").get();
db.exec(`
CREATE INDEX IF NOT EXISTS conversas_com ON conversas(com_email); CREATE INDEX IF NOT EXISTS conversas_pasta ON conversas(pasta, estado, ultima_em);
CREATE TABLE IF NOT EXISTS marcadores (id TEXT PRIMARY KEY, nome TEXT NOT NULL, cor TEXT NOT NULL DEFAULT 'lilas');
CREATE TABLE IF NOT EXISTS conversa_marcadores (conversa_id TEXT NOT NULL REFERENCES conversas(id) ON DELETE CASCADE, marcador_id TEXT NOT NULL REFERENCES marcadores(id) ON DELETE CASCADE, PRIMARY KEY (conversa_id, marcador_id));
CREATE INDEX IF NOT EXISTS marcador_conversas ON conversa_marcadores(marcador_id);
CREATE TABLE IF NOT EXISTS regras (email TEXT PRIMARY KEY, pasta TEXT NOT NULL, em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS apagadas (message_id TEXT NOT NULL, direcao TEXT NOT NULL, conexao_id TEXT NOT NULL, em TEXT NOT NULL, PRIMARY KEY (message_id, direcao, conexao_id));
CREATE TABLE IF NOT EXISTS rascunhos (id TEXT PRIMARY KEY, usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, dados TEXT NOT NULL, atualizado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS espelho (conexao_id TEXT NOT NULL REFERENCES conexoes(id) ON DELETE CASCADE, message_id TEXT NOT NULL, tipo TEXT NOT NULL, destino TEXT NOT NULL, veio TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'espera', tentativas INTEGER NOT NULL DEFAULT 0, proxima_em TEXT NOT NULL, bruta BLOB, PRIMARY KEY (conexao_id, message_id, tipo));
CREATE INDEX IF NOT EXISTS espelho_vez ON espelho(estado, proxima_em);
CREATE TABLE IF NOT EXISTS saidas (email TEXT PRIMARY KEY, em TEXT NOT NULL);
`);
// Motor esperto: o que cada e-mail quis dizer, lembretes, respostas prontas para conferir e fluxos que olham o relógio.
db.exec(`
CREATE TABLE IF NOT EXISTS sinais (mensagem_id TEXT PRIMARY KEY REFERENCES mensagens(id) ON DELETE CASCADE, contato_id TEXT, intencoes TEXT NOT NULL DEFAULT '[]', em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sinais_contato ON sinais(contato_id, em);
CREATE TABLE IF NOT EXISTS lembretes (id TEXT PRIMARY KEY, contato_id TEXT REFERENCES contatos(id) ON DELETE CASCADE, conversa_id TEXT REFERENCES conversas(id) ON DELETE CASCADE, mensagem_id TEXT,
  texto TEXT NOT NULL, para_em TEXT NOT NULL, feito_em TEXT, origem TEXT NOT NULL DEFAULT 'painel', criado_em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS lembretes_vez ON lembretes(feito_em, para_em);
CREATE TABLE IF NOT EXISTS sugestoes (conversa_id TEXT PRIMARY KEY REFERENCES conversas(id) ON DELETE CASCADE, texto TEXT NOT NULL, origem TEXT NOT NULL, criada_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS vistos (automacao_id TEXT NOT NULL REFERENCES automacoes(id) ON DELETE CASCADE, chave TEXT NOT NULL, em TEXT NOT NULL, PRIMARY KEY (automacao_id, chave));
CREATE TABLE IF NOT EXISTS links (mensagem_id TEXT NOT NULL REFERENCES mensagens(id) ON DELETE CASCADE, n INTEGER NOT NULL, url TEXT NOT NULL, PRIMARY KEY (mensagem_id, n));
CREATE TABLE IF NOT EXISTS rastros (id INTEGER PRIMARY KEY, mensagem_id TEXT NOT NULL REFERENCES mensagens(id) ON DELETE CASCADE, tipo TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', automatico INTEGER NOT NULL DEFAULT 0, em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS rastros_mensagem ON rastros(mensagem_id, tipo, automatico);
CREATE TABLE IF NOT EXISTS reunioes (id TEXT PRIMARY KEY, contato_id TEXT REFERENCES contatos(id) ON DELETE CASCADE, titulo TEXT NOT NULL, inicio TEXT NOT NULL, fim TEXT NOT NULL,
  google_id TEXT NOT NULL DEFAULT '', agenda_id TEXT NOT NULL DEFAULT '', meet TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT 'marcada', origem TEXT NOT NULL DEFAULT 'painel', criada_em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS reunioes_inicio ON reunioes(estado, inicio);
CREATE TABLE IF NOT EXISTS notas_internas (id TEXT PRIMARY KEY, conversa_id TEXT NOT NULL REFERENCES conversas(id) ON DELETE CASCADE, autor TEXT NOT NULL, texto TEXT NOT NULL, em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS respostas_prontas (id TEXT PRIMARY KEY, nome TEXT NOT NULL, texto TEXT NOT NULL, criada_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ia_uso (dia TEXT PRIMARY KEY, chamadas INTEGER NOT NULL DEFAULT 0, entrada INTEGER NOT NULL DEFAULT 0, saida INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS segredos (nome TEXT PRIMARY KEY, valor TEXT NOT NULL, host TEXT NOT NULL, criado_em TEXT NOT NULL);
`);
if (!temColuna('contatos', 'etapa_em')) db.exec("ALTER TABLE contatos ADD COLUMN etapa_em TEXT NOT NULL DEFAULT ''; UPDATE contatos SET etapa_em=atualizado_em");
if (!temColuna('automacoes', 'ligada_em')) db.exec("ALTER TABLE automacoes ADD COLUMN ligada_em TEXT NOT NULL DEFAULT ''; UPDATE automacoes SET ligada_em=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE ativa=1");
if (!temColuna('conversas', 'responsavel_id')) db.exec('ALTER TABLE conversas ADD COLUMN responsavel_id TEXT; ALTER TABLE conversas ADD COLUMN adiada_ate TEXT');
if (!temColuna('campanhas', 'teste')) db.exec("ALTER TABLE campanhas ADD COLUMN teste TEXT NOT NULL DEFAULT ''; ALTER TABLE mensagens ADD COLUMN variante TEXT NOT NULL DEFAULT ''");
if (!temColuna('execucoes', 'dados')) db.exec("ALTER TABLE execucoes ADD COLUMN dados TEXT NOT NULL DEFAULT '{}'");
// Evolução: por onde o contato passou, o que cada envio tentou, versões de modelo e o que ficou combinado.
const semPassagens = !db.prepare("SELECT 1 x FROM sqlite_master WHERE name='etapa_passagens'").get();
db.exec(`
CREATE TABLE IF NOT EXISTS etapa_passagens (id INTEGER PRIMARY KEY, contato_id TEXT NOT NULL REFERENCES contatos(id) ON DELETE CASCADE, etapa_id TEXT NOT NULL, de_id TEXT NOT NULL DEFAULT '', em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS passagens_contato ON etapa_passagens(contato_id, em);
CREATE TABLE IF NOT EXISTS valor_mudancas (id INTEGER PRIMARY KEY, contato_id TEXT NOT NULL REFERENCES contatos(id) ON DELETE CASCADE, de INTEGER NOT NULL, para INTEGER NOT NULL, em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS valor_contato ON valor_mudancas(contato_id, em);
CREATE TABLE IF NOT EXISTS retornos (execucao_id TEXT PRIMARY KEY REFERENCES execucoes(id) ON DELETE CASCADE, corpo TEXT NOT NULL, em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tentativas (id INTEGER PRIMARY KEY, entrega_id TEXT NOT NULL REFERENCES entregas(id) ON DELETE CASCADE, em TEXT NOT NULL, conexao_id TEXT NOT NULL, estado TEXT NOT NULL, codigo INTEGER, detalhe TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS tentativas_entrega ON tentativas(entrega_id, em);
CREATE TABLE IF NOT EXISTS ordem_do_dia (chave TEXT PRIMARY KEY, posicao TEXT NOT NULL, ate TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS modelo_versoes (id TEXT PRIMARY KEY, modelo_id TEXT NOT NULL REFERENCES modelos(id) ON DELETE CASCADE, dados TEXT NOT NULL, autor TEXT NOT NULL DEFAULT '', em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS versoes_modelo ON modelo_versoes(modelo_id, em);
CREATE TABLE IF NOT EXISTS blocos_salvos (id TEXT PRIMARY KEY, nome TEXT NOT NULL, blocos TEXT NOT NULL, criado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reservas (id TEXT PRIMARY KEY, contato_id TEXT REFERENCES contatos(id) ON DELETE CASCADE, inicio TEXT NOT NULL, fim TEXT NOT NULL, expira_em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS entregas_estado_fim ON entregas(estado, concluida_em);
`);
// Piloto: caixas de trabalho, o que falta tratar, o que foi feito e o que a pessoa ensinou.
db.exec(`
CREATE TABLE IF NOT EXISTS caixas_trabalho (id TEXT PRIMARY KEY, nome TEXT NOT NULL, cor TEXT NOT NULL DEFAULT 'lilas', descricao TEXT NOT NULL DEFAULT '', instrucoes TEXT NOT NULL DEFAULT '', modo TEXT NOT NULL DEFAULT 'preparar', retomar_dias INTEGER NOT NULL DEFAULT 0, ordem INTEGER NOT NULL DEFAULT 0, criada_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS piloto_fila (conversa_id TEXT PRIMARY KEY REFERENCES conversas(id) ON DELETE CASCADE, motivo TEXT NOT NULL, em TEXT NOT NULL, proxima_em TEXT NOT NULL, pego_ate TEXT, tentativas INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS piloto_acoes (id TEXT PRIMARY KEY, conversa_id TEXT NOT NULL REFERENCES conversas(id) ON DELETE CASCADE, em TEXT NOT NULL, quem TEXT NOT NULL, tipo TEXT NOT NULL, caixa_id TEXT, resumo TEXT NOT NULL DEFAULT '', motivo TEXT NOT NULL DEFAULT '', pergunta TEXT NOT NULL DEFAULT '', feito TEXT NOT NULL DEFAULT '[]', antes TEXT NOT NULL DEFAULT '{}', estado TEXT NOT NULL, mensagem_id TEXT);
CREATE INDEX IF NOT EXISTS piloto_em ON piloto_acoes(em); CREATE INDEX IF NOT EXISTS piloto_conversa ON piloto_acoes(conversa_id, em); CREATE INDEX IF NOT EXISTS piloto_mensagem ON piloto_acoes(mensagem_id);
CREATE TABLE IF NOT EXISTS saberes (id TEXT PRIMARY KEY, pergunta TEXT NOT NULL, resposta TEXT NOT NULL, em TEXT NOT NULL);
`);
if (!temColuna('conversas', 'caixa_id')) db.exec('ALTER TABLE conversas ADD COLUMN caixa_id TEXT; CREATE INDEX IF NOT EXISTS conversas_caixa ON conversas(caixa_id)');
// Abas da entrada, importância, inscrições e bloqueio.
if (!temColuna('conversas', 'grupo')) db.exec("ALTER TABLE conversas ADD COLUMN grupo TEXT NOT NULL DEFAULT ''; ALTER TABLE conversas ADD COLUMN importante INTEGER");
if (!temColuna('mensagens', 'inscricao')) db.exec("ALTER TABLE mensagens ADD COLUMN inscricao TEXT NOT NULL DEFAULT ''");
if (!temColuna('regras', 'bloqueado')) db.exec("ALTER TABLE regras ADD COLUMN grupo TEXT NOT NULL DEFAULT ''; ALTER TABLE regras ADD COLUMN bloqueado INTEGER NOT NULL DEFAULT 0");
db.exec("CREATE TABLE IF NOT EXISTS inscricoes (email TEXT PRIMARY KEY, estado TEXT NOT NULL, como TEXT NOT NULL, em TEXT NOT NULL); CREATE TABLE IF NOT EXISTS abas_vistas (usuario_id TEXT NOT NULL, aba TEXT NOT NULL, em TEXT NOT NULL, antes TEXT NOT NULL, PRIMARY KEY (usuario_id, aba)); CREATE INDEX IF NOT EXISTS mensagens_de ON mensagens(de, criada_em)");
if (!temColuna('contatos', 'responsavel_id')) db.exec('ALTER TABLE contatos ADD COLUMN responsavel_id TEXT');
if (!temColuna('execucoes', 'espera')) db.exec("ALTER TABLE execucoes ADD COLUMN espera TEXT NOT NULL DEFAULT ''");
if (!temColuna('etapas', 'esfria_horas')) db.exec("ALTER TABLE etapas ADD COLUMN esfria_horas INTEGER; ALTER TABLE etapas ADD COLUMN exige TEXT NOT NULL DEFAULT '[]'");
if (!temColuna('lembretes', 'quem')) db.exec("ALTER TABLE lembretes ADD COLUMN quem TEXT NOT NULL DEFAULT ''; UPDATE lembretes SET quem='cliente' WHERE origem='percebido'");
if (!temColuna('sugestoes', 'detalhe')) db.exec("ALTER TABLE sugestoes ADD COLUMN detalhe TEXT NOT NULL DEFAULT '{}'");
if (!temColuna('remetentes', 'assinatura_dados')) db.exec("ALTER TABLE remetentes ADD COLUMN assinatura_dados TEXT NOT NULL DEFAULT ''");
if (!temColuna('conversas', 'poupada')) db.exec('ALTER TABLE conversas ADD COLUMN poupada INTEGER NOT NULL DEFAULT 0');
if (!temColuna('automacoes', 'modelo')) db.exec("ALTER TABLE automacoes ADD COLUMN modelo TEXT NOT NULL DEFAULT ''");
db.exec(`CREATE TABLE IF NOT EXISTS recepcoes (id INTEGER PRIMARY KEY, email TEXT NOT NULL, conversa_id TEXT, tipo TEXT NOT NULL, em TEXT NOT NULL); CREATE INDEX IF NOT EXISTS recepcoes_email ON recepcoes(email, em); CREATE INDEX IF NOT EXISTS recepcoes_em ON recepcoes(em);
  CREATE TABLE IF NOT EXISTS limpezas (email TEXT PRIMARY KEY, acao TEXT NOT NULL, dias INTEGER NOT NULL, em TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS limpeza_feitas (id TEXT PRIMARY KEY, em TEXT NOT NULL, modo TEXT NOT NULL, arquivadas INTEGER NOT NULL, lixeira INTEGER NOT NULL, desfeita INTEGER NOT NULL DEFAULT 0, antes TEXT NOT NULL);`);
db.exec(`CREATE TABLE IF NOT EXISTS etapas_login (usuario_id TEXT PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE, segredo TEXT NOT NULL, ligada_em TEXT NOT NULL, passo INTEGER NOT NULL DEFAULT 0, reservas TEXT NOT NULL DEFAULT '[]');
  CREATE TABLE IF NOT EXISTS traducoes (mensagem_id TEXT NOT NULL REFERENCES mensagens(id) ON DELETE CASCADE, idioma TEXT NOT NULL, de TEXT NOT NULL, texto TEXT NOT NULL, cortado INTEGER NOT NULL DEFAULT 0, em TEXT NOT NULL, PRIMARY KEY (mensagem_id, idioma));`);
if (!temColuna('mensagens', 'modelo_id')) db.exec('ALTER TABLE mensagens ADD COLUMN modelo_id TEXT');
db.exec('CREATE INDEX IF NOT EXISTS mensagens_saida ON mensagens(direcao, criada_em)');
if (semPassagens) { // o caminho de antes está escrito no histórico, com o nome das etapas
  const et = Object.fromEntries(db.prepare('SELECT id,nome FROM etapas').all().map((e) => [e.nome, e.id])); const poe = db.prepare('INSERT INTO etapa_passagens (contato_id,etapa_id,de_id,em) VALUES (?,?,?,?)');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const h of db.prepare("SELECT contato_id,texto,criado_em FROM historico WHERE tipo='etapa' ORDER BY id").all()) { const [de, para] = h.texto.split(' → '); if (et[para]) poe.run(h.contato_id, et[para], et[de] || '', h.criado_em); }
    db.exec("INSERT INTO etapa_passagens (contato_id,etapa_id,em) SELECT c.id,c.etapa_id,c.etapa_em FROM contatos c WHERE NOT EXISTS(SELECT 1 FROM etapa_passagens p WHERE p.contato_id=c.id AND p.etapa_id=c.etapa_id)");
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
if (semSaidas) db.exec("INSERT OR IGNORE INTO saidas SELECT email, atualizado_em FROM contatos WHERE situacao='descadastrado' AND email IS NOT NULL");

const preparadas = new Map();
function q(sql) {
  let s = preparadas.get(sql);
  if (!s) { s = db.prepare(sql); if (preparadas.size < 600) preparadas.set(sql, s); }
  return s;
}
/** Campo que não veio procura por nada e cai no "não achei", em vez de quebrar. */
export const um = (sql, ...a) => { const r = q(sql).get(...a.map((x) => (x === undefined ? null : x))); return r ? { ...r } : null; };
export const todos = (sql, ...a) => q(sql).all(...a).map((r) => ({ ...r }));
export const roda = (sql, ...a) => q(sql).run(...a);

let dentro = 0;
/** Tudo ou nada. Pode ser chamada dentro de outra. */
export function tudoOuNada(fn) {
  if (dentro) return fn();
  db.exec('BEGIN IMMEDIATE'); dentro++;
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
  finally { dentro--; }
}

export const novoId = (p) => `${p}_${crypto.randomBytes(9).toString('hex')}`;
export const agora = () => new Date().toISOString();
export const daqui = (ms) => new Date(Date.now() + ms).toISOString();
export const json = (t, padrao) => { try { return JSON.parse(t) ?? padrao; } catch { return padrao; } };
export const texto = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
/** Uma linha só: nada que vá para cabeçalho de e-mail pode ter quebra. */
export const linha = (v, max = 200) => texto(v, max * 2).replace(/[\r\n\t]+/g, ' ').slice(0, max);

export class Falha extends Error {
  constructor(mensagem, status = 400, nome = 'validation_error') { super(mensagem); this.status = status; this.nome = nome; }
}
export const naoAchei = (o) => new Falha(`${o} não encontrado(a).`, 404, 'not_found');

export function ajuste(chave, padrao) { const r = um('SELECT valor FROM ajustes WHERE chave=?', chave); return r ? json(r.valor, padrao) : padrao; }
export function guardaAjuste(chave, valor) { roda('INSERT INTO ajustes VALUES (?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor', chave, JSON.stringify(valor)); }

const E_MAIL = /^[^\s@<>"(),;:\\[\]]{1,64}@(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i;
export function email(v, campo = 'E-mail') {
  const e = String(v ?? '').trim().toLowerCase();
  if (!E_MAIL.test(e)) throw new Falha(`${campo} inválido: "${e.slice(0, 80)}".`);
  return e;
}
/** Aceita 'a@b.com' ou 'Nome <a@b.com>'. */
export function endereco(v, campo = 'E-mail') {
  if (v && typeof v === 'object') return { nome: linha(v.nome ?? v.name, 120), email: email(v.email ?? v.address, campo) };
  const m = String(v ?? '').match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { nome: linha(m[1], 120), email: email(m[2], campo) } : { nome: '', email: email(v, campo) };
}

if (!um('SELECT id FROM etapas LIMIT 1')) {
  [['Novo', 'neutro'], ['Conversando', 'info'], ['Proposta', 'roxo'], ['Negociando', 'alerta'], ['Cliente', 'ok']]
    .forEach(([n, t], i) => roda('INSERT INTO etapas (id,nome,tom,ordem) VALUES (?,?,?,?)', novoId('etp'), n, t, i));
}
if (!um("SELECT id FROM conexoes WHERE tipo='teste'")) {
  const id = novoId('con');
  roda("INSERT INTO conexoes (id,nome,tipo,criada_em) VALUES (?,'Modo treino','teste',?)", id, agora());
  roda("INSERT INTO remetentes (id,nome,email,conexao_id,padrao,criado_em) VALUES (?,'Treino','treino@exemplo.test',?,1,?)", novoId('rem'), id, agora());
}
