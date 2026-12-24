// Idioma de quem usa o painel e idioma das páginas que o cliente abre. O programa inteiro é escrito em português; aqui a frase pronta vira inglês ou espanhol na saída.
import fs from 'node:fs'; import path from 'node:path'; import { RAIZ, ajuste, guardaAjuste, Falha } from './db.mjs';
export const IDIOMAS = { 'pt-BR': 'Português', en: 'English', es: 'Español' }; const vale = (l) => Object.hasOwn(IDIOMAS, l); const LOCAL = { 'pt-BR': 'pt-BR', en: 'en-US', es: 'es-419' };
export const idiomaPublico = () => { const l = ajuste('idioma_publico', 'pt-BR'); return vale(l) ? l : 'pt-BR'; }; export const localPublico = () => LOCAL[idiomaPublico()];
export const idiomaDe = (u) => { const l = u ? ajuste(`idioma:${u.id}`, '') : ''; return { meu: vale(l) ? l : '', publico: idiomaPublico() }; };
export function guardaIdioma(u, d) { if (d.meu !== undefined) { if (!vale(d.meu)) throw new Falha('Escolha um idioma da lista.'); guardaAjuste(`idioma:${u.id}`, d.meu); } if (d.publico !== undefined) { if (u.papel !== 'dono') throw new Falha('Só quem é dono da conta pode fazer isso.', 403); if (!vale(d.publico)) throw new Falha('Escolha um idioma da lista.'); guardaAjuste('idioma_publico', d.publico); } return idiomaDe(u); }

const livros = {}; const foge = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function livro(l) {
  if (livros[l]) return livros[l]; let d = {}; try { d = JSON.parse(fs.readFileSync(path.join(RAIZ, 'idiomas', `${l}.json`), 'utf8')); } catch (e) { console.error('[idioma]', l, e.message); }
  const certo = new Map(); const moldes = []; for (const [k, v] of Object.entries(d)) if (/\{\d+\}/.test(k)) { const fixo = k.replace(/\{\d+\}/g, ''); const curto = fixo.replace(/[^\p{L}]/gu, '').length < 6; if (curto && !/^\{0\} \p{Ll}{3,}$/u.test(k)) continue; const n = []; const re = new RegExp(`^${k.split(/(\{\d+\})/).map((x) => { const m = /^\{(\d+)\}$/.exec(x); if (m) { n.push(m[1]); return curto ? '(\\d+)' : '([\\s\\S]*?)'; } return foge(x); }).join('')}$`); moldes.push({ re, n, v, peso: fixo.length, ini: k.split('{')[0].slice(0, 12) }); } else certo.set(k, v);
  moldes.sort((a, b) => b.peso - a.peso); return (livros[l] = { certo, moldes, feito: new Map() });
}
/** Traduz uma frase do programa. O que não é frase dele volta igual. */
export function diz(t, l) {
  if (l === 'pt-BR' || !vale(l) || typeof t !== 'string' || !t || t.length > 1500) return t; const b = livro(l); const x = t.trim(); const c = b.certo.get(x); if (c !== undefined) return t.replace(x, () => c); if (b.feito.has(t)) return b.feito.get(t); let r = t;
  for (const m of b.moldes) { if (m.ini && !x.startsWith(m.ini)) continue; const k = m.re.exec(x); if (!k) continue; r = m.v.replace(/\{(\d+)\}/g, (_, i) => { const w = k[m.n.indexOf(i) + 1] ?? ''; return b.certo.get(w) ?? (w.length < x.length ? diz(w, l) : w); }); break; }
  if (b.feito.size > 5000) b.feito.clear(); b.feito.set(t, r); return r;
}
/** Página que o cliente abre: troca só o texto entre as marcas, nunca o HTML. */
export function dizPagina(t, corpo) { const l = idiomaPublico(); return { lang: l, t: diz(t, l), corpo: l === 'pt-BR' ? corpo : corpo.replace(/(^|>)([^<>]*\p{L}[^<>]*)(?=<|$)/gu, (_, a, x) => a + diz(x, l)) }; }

// ── O que sai para a tela ── A regra: só traduz o que o programa escreveu. Nome, assunto, texto e tudo que é da pessoa passa intacto.
const NUNCA = new Set(['id', 'assunto', 'html', 'modo', 'palavras', 'prazo', 'instrucoes', 'sobre', 'previa', 'cargo', 'email', 'url', 'de', 'para', 'cc', 'trecho', 'frases', 'tag', 'caminho', 'cor', 'tipo', 'com_nome', 'com_email', 'de_nome', 'contato', 'empresa', 'remetente', 'telefone', 'notas', 'destinatario', 'campanha', 'automacao']);
const SEMPRE = new Set(['message', 'erro', 'detalhe', 'motivo', 'motivos', 't', 'porque', 'fazer', 'ajuda', 'link', 'etapa', 'conta', 'conexao', 'aviso', 'avisos', 'resultado', 'diz', 'falta', 'espelho_erro', 'ditos', 'resumo', 'causa', 'dica']);
const DELE = new Set(['historico', 'alertas', 'ditos', 'compromissos', 'lembrete', 'proximo', 'linha', 'registro', 'problemas', 'avisos', 'tentativas', 'achados', 'passagens']); // listas em que "texto", "titulo" e "nome" são do programa
const LIVRE = [[/^\/automacoes$/, (k) => k !== 'itens'], [/^\/automacoes\/(ensaiar|[^/]+\/(raio-x|passo))|^\/execucoes/, () => true], [/^\/regras|^\/disparos\/opcoes|^\/etapas|^\/caixas/, () => true], [/^\/integracoes$/, (k) => k === 'eventos' || k === 'rotas'], [/^\/conexoes$/, (k) => k === 'provedores'], [/^\/piloto/, (k) => ['niveis', 'assuntos', 'caixas'].includes(k)], [/^\/recepcao$/, (k) => k === 'assuntos' || k === 'prontos'], [/^\/caixa\/menu$/, (k) => k === 'caixas'], [/^\/gargalo$/, (k) => k === 'achados' || k === 'etapas'], [/^\/lembretes$/, () => true], [/^\/funil/, () => false]];
export function dizResposta(caminho, o, l) {
  if (l === 'pt-BR' || !vale(l) || !o) return o; const regra = LIVRE.find(([r]) => r.test(caminho))?.[1];
  const anda = (v, k, pai, livre, fundo) => {
    if (typeof v === 'string') return livre && !(caminho === '/recepcao' && k === 'texto') ? diz(v, l) : SEMPRE.has(k) || (DELE.has(pai) && (k === 'texto' || k === 'titulo' || k === 'nome')) ? diz(v, l) : v;
    if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' && NUNCA.has(k) ? x : anda(x, k, typeof x === 'string' ? pai : k, livre, fundo + 1)));
    if (v && typeof v === 'object' && !(v instanceof Date)) return Object.fromEntries(Object.entries(v).map(([q, x]) => [q, NUNCA.has(q) && (typeof x === 'string' || Array.isArray(x)) && !(livre && fundo === 1 && q !== 'id') ? x : anda(x, q, k, livre || (fundo === 0 && Boolean(regra?.(q))), fundo + 1)])); return v;
  }; return anda(o, '', '', Array.isArray(o) && Boolean(regra), 0);
}
/** O idioma vem da tela (vale até antes de entrar) e nunca muda o que fica guardado. */
export const pedido = (req) => { const l = String(req.headers['x-idioma'] || ''); return vale(l) ? l : 'pt-BR'; };
export function falaIdioma(req, res, next) { const l = pedido(req); if (l !== 'pt-BR') { const c = req.path; const j = res.json.bind(res); res.json = (o) => j(dizResposta(c, o, l)); } next(); }
