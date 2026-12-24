// Resposta automática: quem escreve recebe na hora um "recebemos seu contato". É um aviso, não a resposta:
// a conversa continua não lida e esperando você.
import { um, todos, roda, agora, daqui, ajuste, guardaAjuste, linha, texto, Falha } from './db.mjs';
import { escuta, emite } from './eventos.mjs';
import { respondeConversa } from './mensagens.mjs';
import { intencoes, percebe } from './assuntos.mjs';
import { feriado } from './feriados.mjs';
import { textoParaHtml, troca, variaveis } from './modelos.mjs';
import { assinaturaDe } from './assinatura.mjs';
import { remetentePadrao } from './conexoes.mjs';

export const PRONTOS = [
  { id: 'recebemos', nome: 'Recebemos seu contato', texto: 'Oi, {{primeiro_nome|tudo bem}}!\n\nAgradecemos o seu contato. Recebemos seu e-mail e vamos responder em até {{prazo}}.\n\nSe quiser acrescentar alguma coisa, é só responder aqui mesmo.' },
  { id: 'analisar', nome: 'Vamos analisar seu caso', texto: 'Oi, {{primeiro_nome|tudo bem}}!\n\nRecebemos sua mensagem e vamos analisar o seu caso com atenção. A resposta sai em até {{prazo}}.\n\nPara adiantar, pode mandar por aqui fotos, documentos ou qualquer detalhe que ajude.' },
  { id: 'fora', nome: 'Fora do horário', texto: 'Oi, {{primeiro_nome|tudo bem}}!\n\nSeu e-mail chegou fora do nosso horário de atendimento, mas já está com a gente. Respondemos em até {{prazo}}.' }];
const FERIAS = 'Oi, {{primeiro_nome|tudo bem}}!\n\nEstamos em recesso até {{volta}}. Seu e-mail está guardado e respondemos assim que voltarmos.';
const PADRAO = { ligada: false, quando: 'sempre', dias: [1, 2, 3, 4, 5], de: 9, ate: 18, prazo: '2 dias úteis', texto: PRONTOS[0].texto, por_assunto: [], repete: 7, ferias: { ligada: false, de: '', ate: '', texto: FERIAS } };
const LIMITE_HORA = 100; // endereço de quem manda pode ser forjado: sem teto, viraria metralhadora contra outra pessoa
export const recepcao = () => { const c = ajuste('recepcao', {}); return { ...PADRAO, ...c, ferias: { ...PADRAO.ferias, ...c.ferias } }; };
const DATA = /^\d{4}-\d\d-\d\d$/;
function limpa(d, c = recepcao()) {
  const n = (v, min, max, nome) => { const x = Number(v); if (!Number.isInteger(x) || x < min || x > max) throw new Falha(`${nome}: use um número de ${min} a ${max}.`); return x; };
  if (d.ligada !== undefined) c.ligada = Boolean(d.ligada); if (d.quando !== undefined) c.quando = d.quando === 'fora' ? 'fora' : 'sempre';
  if (d.dias !== undefined) c.dias = [...new Set((Array.isArray(d.dias) ? d.dias : []).map(Number))].filter((x) => x >= 0 && x <= 6).sort(); if (d.de !== undefined) c.de = n(d.de, 0, 23, 'Início'); if (d.ate !== undefined) c.ate = n(d.ate, 1, 24, 'Fim'); if (c.ate <= c.de) throw new Falha('O fim do horário precisa ser depois do início.');
  if (d.prazo !== undefined) c.prazo = linha(d.prazo, 60); if (d.texto !== undefined) c.texto = texto(d.texto, 5000).trim(); if (d.repete !== undefined) c.repete = n(d.repete, 1, 90, 'Dias sem repetir');
  if (d.por_assunto !== undefined) { const ok = new Set(intencoes().map((i) => i.id)); const vi = new Set(); c.por_assunto = (Array.isArray(d.por_assunto) ? d.por_assunto : []).map((x) => ({ assunto: String(x?.assunto || ''), texto: texto(x?.texto, 5000).trim() })).filter((x) => ok.has(x.assunto) && !vi.has(x.assunto) && vi.add(x.assunto)).slice(0, 30); if (c.por_assunto.some((x) => !x.texto)) throw new Falha('Escreva o texto de cada assunto, ou tire o assunto da lista.'); }
  if (d.ferias) { const f = { ...c.ferias }; if (d.ferias.ligada !== undefined) f.ligada = Boolean(d.ferias.ligada); for (const k of ['de', 'ate']) if (d.ferias[k] !== undefined) f[k] = DATA.test(d.ferias[k]) ? d.ferias[k] : ''; if (d.ferias.texto !== undefined) f.texto = texto(d.ferias.texto, 5000).trim(); if (f.ligada && (!f.de || !f.ate || f.ate < f.de)) throw new Falha('Diga o primeiro e o último dia do recesso.'); if (f.ligada && !f.texto) throw new Falha('Escreva o texto do recesso.'); c.ferias = f; }
  if ((c.ligada || d.texto !== undefined) && !c.texto) throw new Falha('Escreva o texto da resposta.'); if (/\{\{\s*prazo/.test(c.texto + c.por_assunto.map((x) => x.texto).join()) && !c.prazo) throw new Falha('O texto usa o prazo. Diga em quanto tempo você responde.'); return c;
}
export function salvaRecepcao(d) { guardaAjuste('recepcao', limpa(d)); return situacao(); }

const local = (t) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ajuste('fuso', 'America/Sao_Paulo'), year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value])); const dia = `${p.year}-${p.month}-${p.day}`; return { dia, hora: Number(p.hour), semana: new Date(`${dia}T00:00:00Z`).getUTCDay() }; };
export const emFerias = (c, t = Date.now()) => { const { dia } = local(t); return c.ferias.ligada && dia >= c.ferias.de && dia <= c.ferias.ate; };
export const aberto = (c, t = Date.now()) => { const l = local(t); return c.dias.includes(l.semana) && l.hora >= c.de && l.hora < c.ate && !feriado(l.dia); };
/** Primeiro dia de volta, escrito como gente fala. */
const volta = (c) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(`${c.ferias.ate}T00:00:00Z`));
/** Escolhe o texto para este e-mail, ou nada quando agora não é hora. */
export function escolhe(c, { assunto = '', corpo = '' } = {}, t = Date.now()) {
  if (emFerias(c, t)) return { texto: c.ferias.texto, tipo: 'ferias', extra: { prazo: c.prazo, volta: volta(c) } }; if (!c.ligada || (c.quando === 'fora' && aberto(c, t))) return null;
  const vistos = c.por_assunto.length ? percebe(assunto, corpo) : []; const p = vistos.map((id) => c.por_assunto.find((x) => x.assunto === id)).find(Boolean); return { texto: p?.texto || c.texto, tipo: p ? p.assunto : 'geral', extra: { prazo: c.prazo, volta: '' } };
}
/** Por que não responder. Devolve o motivo, ou nada quando pode. */
function impede(c, d, tipo) {
  if (d.robo || d.inscricao) return 'mensagem automática ou de lista'; if (d.suspeita) return 'remetente suspeito'; if (d.pasta !== 'entrada') return 'não caiu na entrada';
  if (d.enviado_em && Date.now() - d.enviado_em > 864e5) return 'e-mail antigo'; // servidor ficou desligado: "acabamos de receber" soaria estranho
  if (um('SELECT 1 x FROM remetentes WHERE email=?', d.endereco)) return 'é um endereço seu'; if (um('SELECT 1 x FROM bloqueios WHERE email=?', d.endereco) || um('SELECT 1 x FROM regras WHERE email=? AND bloqueado=1', d.endereco)) return 'endereço bloqueado';
  const desde = daqui(-c.repete * 864e5); if (um('SELECT 1 x FROM recepcoes WHERE email=? AND em>?', d.endereco, desde)) return 'já recebeu há pouco tempo';
  if (tipo !== 'ferias' && um("SELECT 1 x FROM entregas e JOIN mensagens m ON m.id=e.mensagem_id WHERE e.destinatario=? AND e.criada_em>? AND m.origem<>'aviso' AND m.campanha_id IS NULL AND m.automacao_id IS NULL AND e.estado<>'cancelado' LIMIT 1", d.endereco, desde)) return 'vocês já estão conversando';
  if (um('SELECT count(*) n FROM recepcoes WHERE em>?', daqui(-36e5)).n >= LIMITE_HORA) return 'limite por hora'; return '';
}
export function recebe(d) {
  const c = recepcao(); const x = escolhe(c, d); if (!x) return { foi: false, porque: 'desligada ou dentro do horário' }; const nao = impede(c, d, x.tipo); if (nao) return { foi: false, porque: nao };
  roda('INSERT INTO recepcoes (email,conversa_id,tipo,em) VALUES (?,?,?,?)', d.endereco, d.conversa_id, x.tipo, agora()); // anota antes: se o envio falhar, não insiste em laço
  const m = respondeConversa(d.conversa_id, { texto: x.texto, personalizar: true, variaveis: x.extra, origem: 'aviso', assinar: true, cabecalhos: { 'Auto-Submitted': 'auto-replied', 'X-Auto-Response-Suppress': 'All' } }); emite('caixa_mudou', { conversa_id: d.conversa_id }); return { foi: true, mensagem_id: m.id };
}
escuta((tipo, d) => { if (tipo === 'chegou') recebe(d); });
/** Como o cliente recebe, com a assinatura e um nome de exemplo. */
export function previa(d = {}) {
  const c = limpa({ ...d, ligada: false, ferias: d.ferias && { ...d.ferias, ligada: false } }); const qual = String(d.qual || 'geral'); const t = qual === 'ferias' ? c.ferias.texto : c.por_assunto.find((x) => x.assunto === qual)?.texto || c.texto;
  const v = variaveis({ nome: 'Ana Souza', email: 'ana@exemplo.test' }, { prazo: c.prazo, volta: c.ferias.ate ? volta(c) : 'a data de volta' }); const r = remetentePadrao(); const a = r && assinaturaDe(r, true); return { assunto: 'Re: Orçamento', de: r ? { nome: r.nome, email: r.email } : null, html: textoParaHtml(troca(t, v)) + (a?.html || '') };
}
export function situacao() {
  const c = recepcao(); return { ...c, prontos: PRONTOS, assuntos: intencoes().map((i) => ({ id: i.id, nome: i.nome })), agora: emFerias(c) ? 'ferias' : !c.ligada ? 'desligada' : c.quando === 'fora' && aberto(c) ? 'espera' : 'valendo', mandadas: um('SELECT count(*) n FROM recepcoes WHERE em>?', daqui(-30 * 864e5)).n,
    ultimas: todos("SELECT r.email, r.tipo, r.em, r.conversa_id, coalesce(c.nome,nullif(v.com_nome,''),r.email) nome FROM recepcoes r LEFT JOIN conversas v ON v.id=r.conversa_id LEFT JOIN contatos c ON c.id=v.contato_id ORDER BY r.em DESC LIMIT 8") };
}
