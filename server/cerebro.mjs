// O que dá para perceber sem IA: do que o e-mail fala, o que ficou prometido e quem precisa de você primeiro.
// É por palavras e regras que a pessoa edita. Erra com ironia e texto ambíguo, por isso só etiqueta e avisa: nunca responde sozinho.
import { um, todos, roda, novoId, agora, daqui, json, linha, texto, ajuste, Falha, naoAchei } from './db.mjs';
import { plano } from './campos.mjs';
import { poeTag } from './contatos.mjs';
import { regras } from './regras.mjs';
import { cartoes } from './funil.mjs';

export { intencoes, salvaIntencoes, soNovo, percebe, examina } from './assuntos.mjs';
import { intencoes, soNovo, percebe } from './assuntos.mjs';

// ── Prazos: "te respondo até sexta" vira lembrete ──
const SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
/** "me manda até sexta" é pedido: quem fica devendo é quem leu, não quem escreveu. */
const PEDIDO = /\b(me (responde|responda|retorna|retorne|confirma|confirme|avisa|avise|manda|mande|envia|envie|chama|chame|liga|ligue)|preciso (disso|da resposta|de uma resposta)|(pode|podem|consegue|conseguem|poderia) (me )?(responder|retornar|confirmar|avisar|mandar|enviar|ligar))\b/;
const PROMESSA = /\b(respondo|retorno|confirmo|aviso|mando|envio|falo|decido|dou (um |uma )?(retorno|resposta)|te (digo|chamo|ligo)|me (responde|responda|retorna|retorne|confirma|confirme|avisa|avise|manda|mande|envia|envie|chama|chame|liga|ligue)|fico de|vou (responder|retornar|confirmar|avisar|mandar|enviar|falar|ver|decidir|pagar)|pago|respondemos|retornamos|confirmamos|avisamos|mandamos|enviamos|entregamos|entrego|vamos (responder|retornar|confirmar|avisar|mandar|enviar|entregar|falar|ligar)|prazo|preciso (disso|da resposta|de uma resposta)|(pode|podem|consegue|conseguem|poderia) (me )?(responder|retornar|confirmar|avisar|mandar|enviar|ligar))\b/;
export const partes = (t, fuso) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuso, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, Number(x.value)]));
/** O instante daquela hora, no fuso da empresa. */
export function noFuso(ano, mes, dia, fuso, hora = 9, min = 0) { const alvo = Date.UTC(ano, mes - 1, dia, hora, min); let t = alvo; for (let k = 0; k < 3; k++) { const p = partes(t, fuso); t += alvo - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); } return t; }
export function achaPrazo(corpo, de = Date.now()) {
  const fuso = ajuste('fuso', 'America/Sao_Paulo'); const h = partes(de, fuso); const hoje = Date.UTC(h.year, h.month - 1, h.day); const em = (n) => { const d = new Date(hoje + n * 864e5); return noFuso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), fuso); };
  for (const f of soNovo(corpo).split(/(?<=[.!?;])\s+|\n+/)) {
    const t = plano(f); if (!t || t.length > 400 || !PROMESSA.test(t)) continue; let q = null; let m;
    if (/\bdepois de amanha\b/.test(t)) q = em(2); else if (/\bamanha\b/.test(t)) q = em(1);
    else if (/\b(semana que vem|proxima semana)\b/.test(t)) q = em((8 - new Date(hoje).getUTCDay()) % 7 || 7);
    else if ((m = /\b(?:em|daqui a?)\s+(\d{1,2}|um|uma|dois|duas|tres)\s+(dia|semana)s?\b/.exec(t))) q = em((Number(m[1]) || { um: 1, uma: 1, dois: 2, duas: 2, tres: 3 }[m[1]]) * (m[2] === 'semana' ? 7 : 1));
    else if ((m = /\b(?:ate|dia|no dia|em)\s+(?:o dia\s+|dia\s+)?(\d{1,2})[/](\d{1,2})(?:[/](\d{2,4}))?\b/.exec(t))) { const [d, mm] = [+m[1], +m[2]]; let y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : h.year; if (d >= 1 && d <= 31 && mm >= 1 && mm <= 12 && new Date(Date.UTC(y, mm - 1, d)).getUTCDate() === d) { if (!m[3] && Date.UTC(y, mm - 1, d) < hoje) y++; q = noFuso(y, mm, d, fuso); } }
    else if ((m = /\bdia\s+(\d{1,2})\b(?!\s*[/])/.exec(t)) && +m[1] >= 1 && +m[1] <= 31) { for (let k = 0; k < 3 && !q; k++) { const d = new Date(Date.UTC(h.year, h.month - 1 + k, +m[1])); if (d.getUTCDate() === +m[1] && d.getTime() > hoje) q = noFuso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), fuso); } }
    else if ((m = new RegExp(`\\b(?:ate|na|no|nesta|neste|essa|esse|proxima|proximo)\\s+(?:a\\s+|o\\s+)?(${SEMANA.join('|')})(?:-feira| feira)?\\b`).exec(t))) q = em((SEMANA.indexOf(m[1]) - new Date(hoje).getUTCDay() + 7) % 7 || 7);
    if (q && q > de && q < de + 366 * 864e5) return { em: new Date(q).toISOString(), frase: linha(f.trim(), 200), quem: PEDIDO.test(t) ? 'outro' : 'autor' };
  }
  return null;
}
/** Roda quando chega e-mail de cliente. Devolve do que ele fala, para os fluxos usarem. */
export function entende({ mensagem_id, conversa_id, contato_id, assunto, corpo }) {
  const l = percebe(assunto, corpo); roda('INSERT OR REPLACE INTO sinais VALUES (?,?,?,?)', mensagem_id, contato_id, JSON.stringify(l), agora());
  for (const i of intencoes()) if (i.tag && l.includes(i.id)) poeTag(contato_id, i.tag);
  if (regras().prazos) { const p = achaPrazo(corpo); if (p) criaLembrete({ contato_id, conversa_id, mensagem_id, texto: `A pessoa escreveu: "${p.frase}"`, para_em: p.em, origem: 'percebido', quem: p.quem === 'autor' ? 'cliente' : 'empresa' }); }
  return l;
}
/** O que a empresa prometeu também conta: "te mando amanhã" escrito por você vira lembrete seu. Só resposta de gente ou da IA, nunca disparo. */
export function entendeSaida({ mensagem_id, conversa_id, contato_id, corpo, em }) {
  if (!conversa_id || !contato_id || !regras().prazos) return; const p = achaPrazo(corpo, em ? Date.parse(em) : Date.now()); if (!p) return;
  criaLembrete({ contato_id, conversa_id, mensagem_id, texto: p.quem === 'autor' ? `Você prometeu: "${p.frase}"` : `Você pediu: "${p.frase}"`, para_em: p.em, origem: 'percebido', quem: p.quem === 'autor' ? 'empresa' : 'cliente' });
}

// ── Lembretes ──
const LEM = "SELECT l.*, c.nome contato, v.assunto FROM lembretes l LEFT JOIN contatos c ON c.id=l.contato_id LEFT JOIN conversas v ON v.id=l.conversa_id";
export const listaLembretes = ({ contato_id = '', feitos = false } = {}) => todos(`${LEM} WHERE (?1='' OR l.contato_id=?1) AND (l.feito_em IS NOT NULL)=?2 ORDER BY l.para_em LIMIT 500`, String(contato_id), feitos ? 1 : 0);
export function criaLembrete(d) {
  const t = texto(d.texto, 500); if (!t) throw new Falha('Escreva o lembrete.'); const q = Date.parse(d.para_em); if (!Number.isFinite(q)) throw new Falha('Data do lembrete inválida.'); if (d.contato_id && !um('SELECT 1 x FROM contatos WHERE id=?', d.contato_id)) throw naoAchei('Contato'); if (d.conversa_id && !um('SELECT 1 x FROM conversas WHERE id=?', d.conversa_id)) throw naoAchei('Conversa');
  const id = novoId('lem'); roda('INSERT INTO lembretes (quem,id,contato_id,conversa_id,mensagem_id,texto,para_em,origem,criado_em) VALUES (?,?,?,?,?,?,?,?,?)', ['cliente', 'empresa'].includes(d.quem) ? d.quem : '', id, d.contato_id || null, d.conversa_id || null, d.mensagem_id || null, t, new Date(q).toISOString(), linha(d.origem, 20) || 'painel', agora()); return um(`${LEM} WHERE l.id=?`, id);
}
export function mudaLembrete(id, d) {
  const l = um('SELECT * FROM lembretes WHERE id=?', id); if (!l) throw naoAchei('Lembrete'); let em = l.para_em; if (d.para_em !== undefined) { const q = Date.parse(d.para_em); if (!Number.isFinite(q)) throw new Falha('Data do lembrete inválida.'); em = new Date(q).toISOString(); }
  roda('UPDATE lembretes SET texto=?,para_em=?,feito_em=? WHERE id=?', d.texto === undefined ? l.texto : texto(d.texto, 500) || l.texto, em, d.feito === undefined ? l.feito_em : d.feito ? l.feito_em || agora() : null, id); return um(`${LEM} WHERE l.id=?`, id);
}
export const apagaLembrete = (id) => { if (!roda('DELETE FROM lembretes WHERE id=?', id).changes) throw naoAchei('Lembrete'); };

// ── Resposta pronta para conferir ──
export const pegaSugestao = (conversa) => { const s = um('SELECT texto,origem,criada_em,detalhe FROM sugestoes WHERE conversa_id=?', conversa); return s && { ...s, detalhe: json(s.detalhe, {}) }; };
export const guardaSugestao = (conversa, t, origem, detalhe = {}) => roda('INSERT INTO sugestoes (conversa_id,texto,origem,criada_em,detalhe) VALUES (?,?,?,?,?) ON CONFLICT(conversa_id) DO UPDATE SET texto=excluded.texto, origem=excluded.origem, criada_em=excluded.criada_em, detalhe=excluded.detalhe', conversa, texto(t, 20000), linha(origem, 80), agora(), JSON.stringify(detalhe).slice(0, 60000));
export const tiraSugestao = (conversa) => roda('DELETE FROM sugestoes WHERE conversa_id=?', conversa);

// ── Quem precisa de você primeiro ──
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`; const espera = (h) => (h < 1 ? 'chegou agora' : h < 24 ? `esperando há ${plural(Math.floor(h), 'hora', 'horas')}` : `esperando há ${plural(Math.floor(h / 24), 'dia', 'dias')}`);
const dinheiro = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: c % 100 ? 2 : 0 });
const VENDA = ['fechar', 'preco', 'agendar', 'recusa']; const diasDe = (ms) => Math.floor(ms / 864e5);
/** A lista do dia, uma linha por pessoa. Cada razão tem peso, e a soma dos pesos é a posição: dá para mostrar por que alguém está ali. */
export function prioridades(limite = 12) {
  const its = intencoes(); const t = Date.now(); const ag = agora(); const g = new Map();
  const poe = (chave, base, parte, razoes) => { const x = g.get(chave) || { chave, contato_id: base.contato_id || null, contato: base.contato, valor: base.valor || 0, partes: [], razoes: [], venda: false }; x.partes.push({ ...parte, pontos: razoes.reduce((s, r) => s + r[1], 0) }); for (const [tx, p] of razoes) if (tx && !x.razoes.some((r) => r.t === tx)) x.razoes.push({ t: tx, pontos: Math.round(p) }); if (base.venda) x.venda = true; g.set(chave, x); return x; };
  for (const v of todos(`SELECT v.id,v.assunto,v.ultima_em,v.favorita,coalesce(c.nome,nullif(v.com_nome,''),v.com_email) contato,v.contato_id,c.valor,(SELECT s.intencoes FROM sinais s JOIN mensagens m ON m.id=s.mensagem_id WHERE m.conversa_id=v.id ORDER BY s.em DESC LIMIT 1) i,EXISTS(SELECT 1 FROM sugestoes g WHERE g.conversa_id=v.id) pronta
    FROM conversas v LEFT JOIN contatos c ON c.id=v.contato_id WHERE v.pasta='entrada' AND v.estado='aberta' AND v.ultima_direcao='entrada' AND (v.adiada_ate IS NULL OR v.adiada_ate<=?) ORDER BY v.ultima_em DESC LIMIT 500`, ag)) {
    const h = (t - Date.parse(v.ultima_em)) / 36e5; const sinais = json(v.i, []).map((x) => its.find((k) => k.id === x)).filter(Boolean);
    poe(v.contato_id || v.id, { ...v, venda: v.valor > 0 || sinais.some((s) => VENDA.includes(s.id)) }, { tipo: 'responder', id: v.id, conversa_id: v.id, titulo: v.assunto, em: v.ultima_em, pronta: Boolean(v.pronta) }, [...sinais.map((s) => [s.nome, s.peso || 0]), [espera(h), 20 + Math.min(40, h / 2)], ...(v.pronta ? [['resposta pronta para conferir', 0]] : []), ...(v.favorita ? [['favorita', 15]] : [])]);
  }
  for (const x of todos(`SELECT l.*,c.nome contato,c.valor,v.assunto,v.ultima_direcao,(SELECT max(m.criada_em) FROM mensagens m WHERE m.conversa_id=l.conversa_id AND m.direcao='saida' AND m.origem<>'aviso' AND m.id<>coalesce(l.mensagem_id,'') AND m.criada_em>l.criado_em) escrevi FROM lembretes l LEFT JOIN contatos c ON c.id=l.contato_id LEFT JOIN conversas v ON v.id=l.conversa_id WHERE l.feito_em IS NULL AND l.para_em<=? ORDER BY l.para_em LIMIT 100`, ag)) {
    const at = t - Date.parse(x.para_em); const quando = at > 864e5 ? `atrasado ${plural(diasDe(at), 'dia', 'dias')}` : 'para hoje'; const deve = x.quem === 'empresa'; const razao = deve ? (x.escrevi ? ['você já escreveu depois, confira se resolveu', 15] : ['você prometeu e a pessoa está esperando', 80]) : x.quem === 'cliente' ? ['o cliente ficou de responder', 45] : ['lembrete', 60];
    poe(x.contato_id || x.id, { contato_id: x.contato_id, contato: x.contato || 'Lembrete', valor: x.valor, venda: x.valor > 0 }, { tipo: 'lembrete', id: x.id, conversa_id: x.conversa_id, titulo: x.texto, em: x.para_em, quem: x.quem }, [razao, [quando, Math.min(30, (at / 864e5) * 5)]]);
  }
  for (const x of todos("SELECT r.*, c.nome contato, c.valor FROM reunioes r LEFT JOIN contatos c ON c.id=r.contato_id WHERE r.estado='marcada' AND r.fim>? AND r.inicio<? ORDER BY r.inicio LIMIT 20", ag, daqui(864e5))) poe(x.contato_id || x.id, { contato_id: x.contato_id, contato: x.contato || 'Reunião', valor: x.valor, venda: true }, { tipo: 'reuniao', id: x.id, titulo: x.titulo, em: x.inicio, link: x.meet }, [['reunião nas próximas 24 horas', Date.parse(x.inicio) - t < 2 * 36e5 ? 110 : 75]]);
  const cs = cartoes(); const nomes = new Map(todos("SELECT c.id,c.nome,c.valor,e.nome etapa FROM contatos c JOIN etapas e ON e.id=c.etapa_id WHERE c.situacao='ativo'").map((c) => [c.id, c]));
  for (const [id, k] of cs) if (k.esfriando && !g.has(id)) { const c = nomes.get(id); if (c && k.ultimo) poe(id, { contato_id: id, contato: c.nome, valor: c.valor, venda: true }, { tipo: 'esfriando', id, conversa_id: k.conversa_id, titulo: `Está esfriando em ${c.etapa}`, em: k.ultimo.em }, [[`${plural(Math.max(1, Math.floor(k.parado_horas / 24)), 'dia', 'dias')} sem conversa`, 6]]); }
  const manual = new Map(todos('SELECT * FROM ordem_do_dia WHERE ate>?', ag).map((o) => [o.chave, json(o.posicao, {})])); const l = []; let adiados = 0;
  for (const x of g.values()) {
    if (x.valor > 0) x.razoes.push({ t: dinheiro(x.valor), pontos: Math.round(Math.min(30, Math.log10(1 + x.valor / 100) * 7)) }); x.partes.sort((a, b) => b.pontos - a.pontos); const p = x.partes[0]; const m = manual.get(x.chave); const novo = x.partes.some((y) => y.tipo === 'responder' && m && y.em > m.em); // chegou mensagem depois: o adiamento não vale mais
    if (m?.p === 'adiado' && !novo) { adiados++; continue; } const k = cs.get(x.contato_id); const prox = k?.proxima && Date.parse(k.proxima.em) > t && !x.partes.some((y) => y.tipo === 'reuniao' && k.proxima.tipo === 'reuniao') ? k.proxima : null;
    l.push({ chave: x.chave, tipo: p.tipo, id: p.id, conversa_id: x.partes.find((y) => y.conversa_id)?.conversa_id || k?.conversa_id || null, contato_id: x.contato_id, contato: x.contato, valor: x.valor, titulo: p.titulo, ...(p.tipo === 'reuniao' ? { em: p.em, link: p.link } : {}), motivos: x.razoes.map((r) => r.t), razoes: [...x.razoes].sort((a, b) => b.pontos - a.pontos), partes: x.partes.map(({ pontos: _p, ...y }) => y), pronta: x.partes.some((y) => y.pronta), proxima: prox, area: x.venda ? 'vendas' : 'atendimento', manual: m?.p === 'topo' ? 'topo' : '', pontos: x.razoes.reduce((s, r) => s + r.pontos, 0) });
  }
  const topo = (x) => (x.manual ? manual.get(x.chave).em : ''); l.sort((a, b) => (topo(b) > topo(a) ? 1 : topo(b) < topo(a) ? -1 : b.pontos - a.pontos)); return { total: l.length, adiados, vendas: l.filter((x) => x.area === 'vendas').length, itens: l.slice(0, limite) };
}
/** Subir na mão vale até o fim do dia. Adiar vale até a hora escolhida, ou até a pessoa escrever. */
export function ordena({ chave, posicao, ate }) {
  const c = linha(chave, 60); if (!/^[a-z]{3}_[a-f0-9]{18}$/.test(c)) throw new Falha('Não achei essa linha.'); if (!posicao) return roda('DELETE FROM ordem_do_dia WHERE chave=?', c); if (!['topo', 'adiado'].includes(posicao)) throw new Falha('Use topo ou adiado.');
  let q = Date.parse(ate); if (posicao === 'topo') { const f = ajuste('fuso', 'America/Sao_Paulo'); const p = partes(Date.now(), f); q = noFuso(p.year, p.month, p.day, f, 23, 59); if (q <= Date.now()) q += 864e5; } if (!(q > Date.now()) || q > Date.now() + 366 * 864e5) throw new Falha('Escolha uma data no futuro.');
  roda('DELETE FROM ordem_do_dia WHERE ate<=?', agora()); roda('INSERT INTO ordem_do_dia VALUES (?,?,?) ON CONFLICT(chave) DO UPDATE SET posicao=excluded.posicao, ate=excluded.ate', c, JSON.stringify({ p: posicao, em: agora() }), new Date(q).toISOString());
}
