// Lê a conversa sem IA: valores, prazos e percentuais que já foram ditos, o que ficou sem resposta e o que não bate.
// Serve para conferir qualquer resposta antes de sair, escrita por gente ou pela IA. Cada número volta com o lugar de onde veio.
import { um, todos, texto, ajuste, agora } from './db.mjs';
import { plano } from './campos.mjs';
import { soNovo, tiraAssinatura } from './assuntos.mjs';

const reais = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }).replace(/\u00a0/g, ' ');
const DINHEIRO = /R\$\s{0,3}(\d{1,3}(?:\.\d{3}){1,3}|\d{1,9})(?:,(\d{1,2}))?(\s?mil\b)?|\b(\d{1,3}(?:\.\d{3}){1,3}|\d{1,9})(?:,(\d{1,2}))?(\s?mil)?\s?reais\b/gi;
const PRAZO = /\b(\d{1,3})\s?(dias?|semanas?|mes|meses|horas?)\b(\s?uteis)?/g; const POR = /(\d{1,3}(?:,\d{1,2})?)\s?%/g;
/** Números que comprometem a empresa: dinheiro (em centavos), prazo (em horas, para comparar) e percentual. */
export function numerosDe(t) {
  const s = String(t || '').slice(0, 20000); const l = []; const poe = (x) => { if (l.length < 60 && !l.some((y) => y.tipo === x.tipo && y.v === x.v)) l.push(x); };
  for (const m of s.matchAll(DINHEIRO)) { const v = (Number((m[1] ?? m[4]).replace(/\./g, '')) * 100 + Number((m[2] ?? m[5] ?? '0').padEnd(2, '0'))) * (m[3] || m[6] ? 1000 : 1); if (v > 0) poe({ tipo: 'valor', v, t: reais(v) }); }
  for (const m of plano(s).matchAll(PRAZO)) { const n = Number(m[1]); const u = m[2][0] === 'd' ? 24 : m[2][0] === 's' ? 168 : m[2][0] === 'm' ? 720 : 1; if (n) poe({ tipo: 'prazo', v: `${n * u}${m[3] ? 'u' : ''}`, t: `${n} ${{ mes: 'mês' }[m[2]] || m[2]}${m[3] ? ' úteis' : ''}` }); }
  for (const m of s.matchAll(POR)) poe({ tipo: 'percentual', v: Number(m[1].replace(',', '.')), t: `${m[1]}%` });
  return l;
}
const limpo = (m) => tiraAssinatura(soNovo(m.texto)).texto;
const dia = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: ajuste('fuso', 'America/Sao_Paulo'), day: '2-digit', month: '2-digit' }).format(new Date(iso));
const msgs = (id) => todos("SELECT m.id,m.direcao,m.texto,m.criada_em,EXISTS(SELECT 1 FROM anexos a WHERE a.mensagem_id=m.id AND a.uso='anexo') anexo FROM (SELECT * FROM mensagens WHERE conversa_id=? AND origem<>'aviso' ORDER BY criada_em DESC LIMIT 60) m ORDER BY m.criada_em", id);
const perguntasDe = (t) => { const l = []; for (const f of String(t).slice(0, 12000).split(/(?<=[?!.\n])/)) { const x = f.trim(); if (x.endsWith('?') && x.length > 5) l.push(x.slice(-240)); } return l.slice(0, 8); };
const NOME = { valor: 'valor', prazo: 'prazo', percentual: 'percentual' };

/** O que a conversa tem em aberto. `faltam` são as perguntas do cliente depois da última resposta da empresa. */
export function leitura(id) {
  const v = um('SELECT v.id,c.valor,c.id cid FROM conversas v LEFT JOIN contatos c ON c.id=v.contato_id WHERE v.id=?', id); if (!v) return null; const l = msgs(id); const ditos = [];
  for (const m of l) for (const n of numerosDe(limpo(m))) ditos.push({ ...n, quem: m.direcao === 'saida' ? 'empresa' : 'cliente', em: m.criada_em, mensagem_id: m.id });
  const corte = l.findLastIndex((m) => m.direcao === 'saida'); const novas = l.slice(corte + 1).filter((m) => m.direcao === 'entrada'); const alertas = []; const daEmpresa = ditos.filter((d) => d.quem === 'empresa');
  const ult = daEmpresa.filter((d) => d.tipo === 'valor').at(-1); const noMesmo = ult ? daEmpresa.filter((d) => d.mensagem_id === ult.mensagem_id && d.tipo === 'valor') : [];
  if (ult && v.valor > 0 && noMesmo.length === 1 && ult.v !== v.valor) alertas.push({ tipo: 'cadastro', texto: `A empresa escreveu ${ult.t} em ${dia(ult.em)}, mas o cadastro diz ${reais(v.valor)}.`, valor: ult.v, contato_id: v.cid });
  for (const t of ['valor', 'prazo']) { const x = daEmpresa.filter((d) => d.tipo === t); const a = x.at(-1); const b = a && x.findLast((d) => d.mensagem_id !== a.mensagem_id); if (a && b && a.v !== b.v && !x.some((d) => d.mensagem_id === a.mensagem_id && d.v === b.v)) alertas.push({ tipo: 'mudou', texto: `O ${NOME[t]} mudou na conversa: ${b.t} em ${dia(b.em)}, ${a.t} em ${dia(a.em)}.` }); }
  return { ditos: ditos.slice(-30), alertas, perguntas: novas.flatMap((m) => perguntasDe(limpo(m))).slice(0, 10), frases: novas.flatMap((m) => limpo(m).split(/(?<=[.?!])\s+|\n+/).map((x) => x.trim()).filter((x) => x.length > 8 && x.length < 400)).slice(0, 12),
    compromissos: todos('SELECT id,texto,para_em,quem FROM lembretes WHERE conversa_id=? AND feito_em IS NULL AND origem=\'percebido\' ORDER BY para_em LIMIT 10', id) };
}

const ANEXO = /\b(em anexo|no anexo|anexei|(?:estou|vou|segue|seguem|vai|vao) (?:anexando|anexad[oa]s?|anexos?|(?:o|a|os|as) (?:anexos?|arquivos?|pdf|planilha|contrato|documentos?))|anexad[oa]s?)\b/;
/** Confere um texto antes de sair. `ia` cobra origem de todo número; em texto de gente só avisa do que contradiz o que já foi dito. */
export function confere(id, t, { ia = false, anexos = 0, fontes = [] } = {}) {
  const corpo = limpo({ texto: texto(t, 20000) }); const v = um('SELECT c.valor FROM conversas v LEFT JOIN contatos c ON c.id=v.contato_id WHERE v.id=?', id); const origem = []; const alertas = []; const l = msgs(id).reverse();
  const lugares = [...fontes.map((f) => ({ nome: f.nome, n: numerosDe(f.texto), firme: true })), ...l.map((m) => ({ nome: m.direcao === 'saida' ? `e-mail da empresa, ${dia(m.criada_em)}` : `e-mail do cliente, ${dia(m.criada_em)}`, n: numerosDe(limpo(m)), firme: m.direcao === 'saida' }))];
  if (v?.valor > 0) lugares.push({ nome: 'valor no cadastro', n: [{ tipo: 'valor', v: v.valor }], firme: true }); const jaDisse = (tipo) => lugares.find((x) => x.firme && x.n.some((n) => n.tipo === tipo));
  for (const n of numerosDe(corpo)) {
    const onde = lugares.filter((x) => x.n.some((y) => y.tipo === n.tipo && y.v === n.v)); const firme = onde.find((x) => x.firme);
    if (firme) origem.push({ t: n.t, de: firme.nome }); else if (ia) alertas.push({ tipo: 'sem_origem', t: n.t, texto: onde.length ? `${n.t}: só o cliente falou nisso.` : `${n.t}: não achei de onde veio.` });
    if (n.tipo === 'valor' && v?.valor > 0 && n.v !== v.valor && numerosDe(corpo).filter((y) => y.tipo === 'valor').length === 1) alertas.push({ tipo: 'cadastro', t: n.t, texto: `Aqui diz ${n.t}, mas o cadastro diz ${reais(v.valor)}.`, valor: n.v });
    else if (!firme && !ia) { const outro = l.find((m) => m.direcao === 'saida' && numerosDe(limpo(m)).some((y) => y.tipo === n.tipo)); if (outro && n.tipo !== 'percentual' && jaDisse(n.tipo)) alertas.push({ tipo: 'mudou', t: n.t, texto: `Em ${dia(outro.criada_em)} vocês escreveram ${numerosDe(limpo(outro)).filter((y) => y.tipo === n.tipo).map((y) => y.t).join(' e ')}. Agora diz ${n.t}.` }); }
  }
  for (const x of alertas.filter((y) => y.tipo === 'cadastro')) { const i = alertas.findIndex((y) => y.tipo === 'sem_origem' && y.t === x.t); if (i >= 0) { alertas.splice(i, 1); x.texto = `${x.t}: não achei de onde veio, e o cadastro diz ${reais(v.valor)}.`; } }
  const p = plano(corpo); if (!anexos && ANEXO.test(p) && !/\b(sem|nao (?:consegui|veio|vi|recebi|achei))\b.{0,30}\banex/.test(p) && !/\b(seu|sua|voce|recebi).{0,25}\banex/.test(p)) alertas.push({ tipo: 'anexo', texto: 'O texto fala em anexo, mas não tem nenhum arquivo.' });
  if (/\{\{[^}]{0,60}\}\}/.test(t) === false && /\[(?:nome|valor|data|empresa|preencher|x+)[^\]]{0,30}\]/i.test(corpo)) alertas.push({ tipo: 'lacuna', texto: 'Ficou um espaço para preencher entre colchetes.' });
  return { origem, alertas, em: agora() };
}
