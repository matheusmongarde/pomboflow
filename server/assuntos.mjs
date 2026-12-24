// Do que o e-mail fala, sem IA. Olha frase por frase e palavra por palavra (sem expressão regular em cima do texto recebido):
// entende negação ("não quero cancelar"), exclusão, frase exata, peso e qual assunto ganha quando dois brigam. E sabe explicar o que decidiu.
import { db, roda, linha, ajuste, guardaAjuste, Falha } from './db.mjs';
import { plano } from './campos.mjs';

const A = (id, nome, peso, palavras, mais = {}) => ({ id, nome, peso, palavras, ...mais });
const PADRAO = [
  A('recusa', 'Não quer', 5, ['não tenho interesse', 'sem interesse', 'não vamos seguir', 'não vou seguir', 'desisti', 'desistimos', 'cancelar', 'cancelem', 'cancela', 'fechamos com outro', 'não preciso mais', 'não quero mais'], { exclui: ['como cancelar', 'como faço para cancelar', 'como faço pra cancelar', 'posso cancelar', 'se eu cancelar', 'política de cancelamento'], vence: ['fechar'] }),
  A('reclamacao', 'Reclamação', 40, ['reclamação', 'reclamar', 'péssimo', 'absurdo', 'decepcionado', 'decepcionada', 'não funciona', 'não funcionou', 'com defeito', 'veio errado', 'reembolso', 'meu dinheiro de volta', 'procon']),
  A('fechar', 'Quer fechar', 35, ['pode fechar', 'vamos fechar', 'quero fechar', 'queremos fechar', 'fechado', 'aprovado', 'aprovada', 'pode seguir', 'pode mandar o contrato', 'quero contratar', 'quero comprar', 'como faço para pagar', 'manda o pix', 'quando a gente começa'], { negado: 'recusa' }),
  A('preco', 'Falou de preço', 25, ['preço', 'preços', 'valor', 'valores', 'orçamento', 'quanto custa', 'quanto fica', 'quanto sai', 'desconto', 'cotação', 'parcelar', 'parcela', 'caro', 'cara demais']),
  A('agendar', 'Quer marcar', 20, ['agendar', 'marcar um horário', 'marcar uma reunião', 'reunião', 'que horas', 'qual horário', 'tem horário', 'remarcar', 'disponibilidade']),
  A('urgente', 'Tem pressa', 30, ['urgente', 'urgência', 'o quanto antes', 'preciso para hoje', 'preciso pra hoje', 'preciso hoje', 'ainda hoje']),
  A('duvida', 'Dúvida', 15, ['dúvida', 'dúvidas', 'como funciona', 'gostaria de saber', 'queria saber', 'poderia me explicar', 'pode me explicar', 'como cancelar', 'como faço']),
];
const VAZIO = { tag: '', obrigatorias: [], exclui: [], pesos: {}, minimo: 10, negacao: true, negado: '', vence: [] };
const PONTOS = 10; // cada expressão encontrada vale isto, a não ser que a pessoa diga outro peso
export const intencoes = () => (ajuste('intencoes', null) || PADRAO).map((i) => ({ ...VAZIO, ...(i.id === 'recusa' && !('vence' in i) ? { vence: ['fechar'] } : {}), ...i }));
const separa = (v) => { const t = Array.isArray(v) ? v : String(v || '').split(/[,\n]/); return [...new Set(t.map((x) => linha(x, 80).trim()).filter((x) => palavrasDe(x).length))].slice(0, 80); };
function confereLista(l) {
  if (!Array.isArray(l) || l.length > 40) throw new Falha('Envie uma lista com até 40 assuntos.'); const ja = new Set();
  const n = l.map((i) => {
    const nome = linha(i?.nome, 40); if (!nome) throw new Falha('Todo assunto precisa de nome.'); const id = /^[a-z0-9_]{2,40}$/.test(i.id || '') ? i.id : plano(nome).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40); if (id.length < 2 || ja.has(id)) throw new Falha(`O assunto "${nome}" está repetido ou com nome inválido.`); ja.add(id);
    const palavras = separa(i.palavras); if (!palavras.length) throw new Falha(`Diga pelo menos uma palavra para "${nome}".`); const inteiro = (v, a, b, p) => Math.min(b, Math.max(a, Number.isFinite(Number(v)) && v !== '' && v !== null && v !== undefined ? Math.round(Number(v)) : p));
    const pesos = Object.fromEntries(Object.entries(i.pesos && typeof i.pesos === 'object' ? i.pesos : {}).filter(([k, v]) => palavras.includes(k) && Number.isFinite(Number(v)) && Number(v) !== PONTOS).map(([k, v]) => [k, inteiro(v, 1, 100, PONTOS)]));
    return { id, nome, palavras, tag: linha(i.tag, 40).toLowerCase(), peso: inteiro(i.peso, 0, 100, 0), obrigatorias: separa(i.obrigatorias), exclui: separa(i.exclui), pesos, minimo: inteiro(i.minimo, 1, 500, PONTOS), negacao: i.negacao !== false, negado: linha(i.negado, 40), vence: (Array.isArray(i.vence) ? i.vence : []).map((x) => linha(x, 40)) };
  });
  for (const i of n) { if (i.negado && (!ja.has(i.negado) || i.negado === i.id)) i.negado = ''; i.vence = [...new Set(i.vence)].filter((x) => ja.has(x) && x !== i.id); }
  return n;
}
export function salvaIntencoes(l) { if (l === null) { roda("DELETE FROM ajustes WHERE chave='intencoes'"); return intencoes(); } const n = confereLista(l); guardaAjuste('intencoes', n); return n; }

/** Só o que a pessoa escreveu agora, sem a conversa antiga citada embaixo. */
export function soNovo(t) { return separaCitado(t).novo; }
function separaCitado(t) {
  const l = String(t || '').slice(0, 20000).split(/\r?\n/); const sai = []; let i = 0;
  for (; i < l.length; i++) { const x = l[i].trim(); if (/^>/.test(x) || /^-{2,}\s*(mensagem original|original message|forwarded|encaminhad)/i.test(x) || /^_{10,}$/.test(x) || (/^(em|on)\b.{6,200}$/i.test(x) && /(escreveu|wrote):?\s*$/i.test(`${x} ${l[i + 1] || ''}`.trim()))) break; if (/^--\s*$/.test(l[i])) break; sai.push(l[i]); }
  return { novo: sai.join('\n').trim(), citado: l.slice(i).join('\n').trim() };
}
const DESPEDE = new Set(['att', 'atenciosamente', 'at', 'cordialmente', 'abs', 'abraco', 'abracos', 'um abraco', 'grande abraco', 'grato', 'grata', 'saudacoes', 'atte', 'desde ja agradeco', 'obrigado', 'obrigada']);
/** Nome, cargo e telefone depois do "Atenciosamente" não são assunto. Só corta se o que sobra tem cara de assinatura: linhas curtas, sem pergunta. */
export function tiraAssinatura(t) {
  const l = String(t || '').split('\n'); const fim = l.length;
  for (let i = Math.max(0, fim - 10); i < fim; i++) {
    const x = palavrasDe(l[i]).join(' '); if (/^(enviado do meu|enviada do meu|sent from my|enviado pelo|obter o outlook)/.test(x)) return { texto: l.slice(0, i).join('\n').trim(), assinatura: l.slice(i).join('\n').trim() };
    if (!DESPEDE.has(x)) continue; const resto = l.slice(i + 1).map((y) => y.trim()).filter(Boolean); if (!resto.length || resto.length > 8 || resto.some((y) => y.length > 70 || /[?!.]$/.test(y))) continue;
    if (['obrigado', 'obrigada'].includes(x) && !resto.some((y) => /\d{4}|@|www/.test(y)) && resto.length > 2) continue; return { texto: l.slice(0, i + 1).join('\n').trim(), assinatura: resto.join('\n') };
  }
  return { texto: String(t || '').trim(), assinatura: '' };
}

const palavrasDe = (t) => plano(t).split(/[^a-z0-9]+/).filter(Boolean);
const NEGA = new Set(['nao', 'n', 'nunca', 'jamais', 'nem', 'sem', 'tampouco']);
/** O que pode ficar entre o "não" e a expressão sem quebrar a negação: "não estou querendo cancelar", mas não em "não funciona, quero cancelar". */
const PONTE = new Set('quero queria quis querer querendo queremos quer vou vamos vai ir precisa preciso precisamos precisar precisam pretendo pretendemos pode podem posso devo deve deveria e eh foi era seria esta estava estou estamos ta to tenho temos tem ter tive tinha ha houve mais ainda gostaria gostariamos de do da o a os as um uma nenhum nenhuma nada para pra por favor que me te se ser fazer feito em no na isso esse essa muito tao bem achei acho achamos parece necessario'.split(' '));
const QUER = new Set(['quero', 'queremos', 'vou', 'vamos', 'pretendo', 'pretendemos', 'queria']); const RECOMECA = new Set(['vou', 'quero', 'vamos', 'pode', 'favor', 'queremos', 'podem', 'preciso']); const CORTA = new Set(['mas', 'porem', 'entretanto', 'contudo', 'pois', 'porque', 'entao', 'todavia', 'so']);
/** Frases, e dentro delas pedaços de sentido. A negação só vale no próprio pedaço. */
function fatia(t) {
  const frases = []; let atual = ''; for (const c of String(t).slice(0, 12000)) { if ('.!?\n;'.includes(c)) { if (atual.trim()) frases.push({ t: atual.trim(), pergunta: c === '?' }); atual = ''; } else atual += c; } if (atual.trim()) frases.push({ t: atual.trim(), pergunta: false });
  return frases.slice(0, 400).map((f) => { const partes = []; for (const p of f.t.split(/[,:()"]/)) { let g = []; const w = palavrasDe(p); w.forEach((x, i) => { if (CORTA.has(x) || (x === 'e' && g.length > 1 && !NEGA.has(w[i - 1])) || (g.at(-1) === 'mais' && RECOMECA.has(x))) { if (g.length) partes.push(g); g = CORTA.has(x) || x === 'e' ? [] : [x]; } else g.push(x); }); if (g.length) partes.push(g); } return { ...f, palavras: palavrasDe(f.t), partes }; });
}
const igual = (a, b) => (b.endsWith('*') ? a.startsWith(b.slice(0, -1)) : a === b);
function acha(l, alvo) { const r = []; if (!alvo.length) return r; for (let i = 0; i + alvo.length <= l.length; i++) { let k = 0; while (k < alvo.length && igual(l[i + k], alvo[k])) k++; if (k === alvo.length) r.push(i); } return r; }
/** "entre aspas" = a frase inteira tem que ser só isso. asterisco no fim = começo de palavra (cancel*). */
function alvoDe(p) { const exata = /^["“”'].+["“”']$/.test(p.trim()); return { exata, w: plano(p).split(/[^a-z0-9*]+/).map((x) => (x === '*' ? '' : x)).filter(Boolean) }; }
function negada(parte, i) { let k = i - 1; let quer = QUER.has(parte[i]); for (; k >= 0 && i - k <= 6; k--) { if (NEGA.has(parte[k])) return quer ? 'quer' : 'sim'; if (!PONTE.has(parte[k])) return ''; if (QUER.has(parte[k])) quer = true; } return ''; }

/** Examina a mensagem e conta o que achou, o que ignorou e por quê. É o que a tela de teste mostra. */
export function examina(assunto, corpo, lista = intencoes()) {
  const { novo, citado } = separaCitado(corpo); const { texto, assinatura } = tiraAssinatura(novo); const frases = fatia(`${linha(assunto, 300).replace(/^((re|res|fwd?|enc)\s*:\s*)+/i, '')}\n${texto}`); const forcados = new Map();
  const l = lista.map((i) => {
    const exc = (i.exclui || []).map(alvoDe); const achou = []; const ignorou = []; let querNegado = false;
    const varre = (p, fn) => { const alvo = alvoDe(p); for (const f of frases) { if (alvo.exata) { if (f.palavras.length === alvo.w.length && acha(f.palavras, alvo.w).length) fn(f, ''); continue; } for (const parte of f.partes) for (const k of acha(parte, alvo.w)) fn(f, NEGA.has(alvo.w[0]) ? '' : negada(parte, k)); if (alvo.w.length > 1 && !f.partes.some((x) => acha(x, alvo.w).length) && acha(f.palavras, alvo.w).length) fn(f, ''); } };
    const usadas = new Set();
    for (const p of i.palavras) varre(p, (f, neg) => {
      const tira = exc.find((x) => acha(f.palavras, x.w).length); if (tira) return ignorou.push({ t: p, frase: f.t.slice(0, 160), porque: 'a frase tem uma expressão que não conta' });
      if (neg && i.negacao !== false) { if (neg === 'quer') querNegado = true; return ignorou.push({ t: p, frase: f.t.slice(0, 160), porque: 'está negado' }); }
      if (!usadas.has(p)) { usadas.add(p); achou.push({ t: p, frase: f.t.slice(0, 160), pontos: i.pesos?.[p] ?? PONTOS }); }
    });
    const faltam = (i.obrigatorias || []).filter((p) => { let tem = false; varre(p, () => { tem = true; }); return !tem; }); const pontos = achou.reduce((a, x) => a + x.pontos, 0); let vale = pontos >= (i.minimo || PONTOS) && !faltam.length; let porque = vale ? '' : faltam.length && achou.length ? `falta ${faltam.join(', ')}` : achou.length ? `${pontos} de ${i.minimo} pontos` : '';
    if (!achou.length && querNegado && i.negado) forcados.set(i.negado, i.nome); return { id: i.id, nome: i.nome, pontos, vale, porque, achou, ignorou: ignorou.slice(0, 10), vence: i.vence || [], tag: i.tag };
  });
  for (const x of l) if (!x.vale && forcados.has(x.id)) { x.vale = true; x.pontos = PONTOS; x.porque = `negou "${forcados.get(x.id)}"`; }
  const valem = l.filter((x) => x.vale); for (const x of l) if (x.vale) for (const v of valem) if (v !== x && v.vence.includes(x.id) && !(x.vence.includes(v.id) && x.pontos >= v.pontos)) { x.vale = false; x.porque = `"${v.nome}" tem prioridade`; }
  l.sort((a, b) => b.vale - a.vale || b.pontos - a.pontos); return { texto, assinatura, citado, assuntos: l };
}
export const examinaLista = (assunto, corpo, lista) => examina(assunto, corpo, lista === undefined ? intencoes() : confereLista(lista));
export const percebe = (assunto, corpo) => examina(assunto, corpo).assuntos.filter((x) => x.vale).map((x) => x.id);
db.function('so_novo', { deterministic: true }, (t) => tiraAssinatura(soNovo(t)).texto); // para as regras olharem só o que a pessoa escreveu agora
