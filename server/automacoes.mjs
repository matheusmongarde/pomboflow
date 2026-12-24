// "Quando acontecer isso, faça aquilo." Os passos são uma lista; a condição abre dois caminhos (sim e não).
import { um, todos, roda, novoId, agora, daqui, json, linha, texto, Falha, naoAchei, tudoOuNada } from './db.mjs';
import { escuta } from './eventos.mjs';
import { criaMensagem } from './mensagens.mjs';
import { pegaContato, moveContato, poeTag, tiraTag, etapas, anota } from './contatos.mjs';
import { pegaModelo, troca, variaveis } from './modelos.mjs';
import { pegaRemetente } from './conexoes.mjs';
import { proximoHorario, regras } from './regras.mjs';
import { quandoBr } from './agenda.mjs';
import { bate, limpaFiltro, faltaFiltro, pegaDado, porque } from './campos.mjs';
import { limpaEspera, faltaEspera, comecaEspera, terminaEspera, olhaReunioes, linkRetorno, tempo } from './espera.mjs';
import { limpaChamada, decide, espera, pega } from './chamada.mjs';
import { criaLembrete, guardaSugestao, intencoes } from './cerebro.mjs';
import { ligada, rascunha } from './ia.mjs';
import { abre, fecha } from './cofre.mjs';
import { mudaContato } from './contatos.mjs';
import { respondeConversa } from './mensagens.mjs';
import net from 'node:net';
import { pede, ehPublico } from './rede.mjs';
import { avisaGancho } from './ganchos.mjs';
import { mandaWhatsApp, zapflow } from './zapflow.mjs';

export const GATILHOS = { contato_criado: 'Entrou um contato novo', tag_adicionada: 'Recebeu uma etiqueta', etapa_mudou: 'Mudou de etapa no funil', email_recebido: 'Respondeu um e-mail',
  intencao: 'O e-mail recebido fala de…', sem_resposta: 'Não respondeu em…', parado: 'Ficou parado na etapa', api: 'Outro sistema chamou (API)',
  abriu: 'Provavelmente abriu um e-mail', clicou: 'Clicou num link', reuniao_marcada: 'Marcou uma reunião', reuniao_cancelada: 'Cancelou uma reunião', reuniao_perto: 'Falta pouco para a reunião', valor_mudou: 'O valor do cliente mudou' };
const RELOGIO = ['sem_resposta', 'parado', 'reuniao_perto'];
export const PASSOS = { email: 'Enviar e-mail', esperar: 'Esperar', condicao: 'Se… então', tag: 'Pôr etiqueta', tirar_tag: 'Tirar etiqueta', etapa: 'Mover no funil', whatsapp: 'WhatsApp pelo ZapFlow', gancho: 'Avisar outro sistema', nota: 'Anotar no contato',
  responder: 'Responder a conversa', ia: 'IA escreve a resposta', campo: 'Mudar dado do cliente', lembrete: 'Criar lembrete', chamar: 'Chamar outro sistema', devolver: 'Devolver resposta (API)', parar: 'Encerrar o fluxo' };
export const MUDAVEIS = { nome: 'Nome', empresa: 'Empresa', telefone: 'Telefone', notas: 'Anotações', valor: 'Valor em reais' };
export const CONDICOES = { respondeu: 'Respondeu depois que entrou no fluxo', tem_tag: 'Tem a etiqueta', na_etapa: 'Está na etapa', recebeu: 'O último e-mail do fluxo chegou', regra: 'Minhas regras', abriu: 'Provavelmente abriu o último e-mail do fluxo', clicou: 'Clicou no último e-mail do fluxo' };
const MAX_ESPERA = 365 * 1440;
/** Passos que abrem dois caminhos: a condição, a espera por algo e a chamada que trata o erro à parte. */
export const temRamos = (p) => p.tipo === 'condicao' || (p.tipo === 'esperar' && p.modo === 'evento') || (p.tipo === 'chamar' && p.se_falhar === 'caminho');

export const limpaPassos = (l) => limpa(l);
function limpa(l, fundo = 0, conta = { n: 0 }) {
  if (!Array.isArray(l)) return []; if (fundo > 5) throw new Falha('Condições demais, uma dentro da outra.');
  return l.map((p) => {
    if (!PASSOS[p?.tipo]) throw new Falha(`Passo desconhecido: ${linha(p?.tipo, 30)}. Use: ${Object.keys(PASSOS).join(', ')}.`); if (++conta.n > 100) throw new Falha('Um fluxo pode ter até 100 passos.');
    const b = { id: /^[\w-]{3,40}$/.test(p.id || '') ? p.id : novoId('p'), tipo: p.tipo };
    if (p.tipo === 'email') Object.assign(b, { modelo_id: linha(p.modelo_id, 40), remetente_id: linha(p.remetente_id, 40) });
    if (p.tipo === 'esperar') Object.assign(b, limpaEspera(p));
    if (['tag', 'tirar_tag'].includes(p.tipo)) b.tag = linha(p.tag, 40).toLowerCase(); if (p.tipo === 'etapa') b.etapa_id = linha(p.etapa_id, 40); if (['whatsapp', 'nota'].includes(p.tipo)) b.texto = texto(p.texto, 2000);
    if (p.tipo === 'responder') Object.assign(b, { texto: texto(p.texto, 8000), modo: p.modo === 'enviar' ? 'enviar' : 'conferir' });
    if (p.tipo === 'ia') Object.assign(b, { texto: texto(p.texto, 4000), modo: p.modo === 'enviar' ? 'enviar' : 'conferir', limite: Math.min(20, Math.max(1, Math.round(Number(p.limite)) || 3)) });
    if (p.tipo === 'campo') Object.assign(b, { campo: MUDAVEIS[p.campo] ? p.campo : 'empresa', valor: texto(p.valor, 2000) });
    if (p.tipo === 'lembrete') Object.assign(b, { texto: texto(p.texto, 500), minutos: Math.min(MAX_ESPERA, Math.max(0, Math.round(Number(p.minutos) || 0))) });
    if (p.tipo === 'devolver') b.corpo = texto(p.corpo, 8000);
    if (p.tipo === 'chamar') Object.assign(b, limpaChamada(p));
    if (p.tipo === 'condicao') Object.assign(b, { se: CONDICOES[p.se] ? p.se : 'respondeu', valor: linha(p.valor, 40), ...(p.se === 'regra' ? { filtro: limpaFiltro(p.filtro, { dados: true }) } : {})});
    if (temRamos(b)) Object.assign(b, { sim: limpa(p.sim, fundo + 1, conta), nao: limpa(p.nao, fundo + 1, conta) });
    return b;
  });
}
/** Vira um mapa: cada passo sabe qual é o próximo. No fim de um caminho, volta para depois da condição. */
export function mapa(l, depois = null, m = new Map()) { l.forEach((p, i) => { const prox = l[i + 1]?.id ?? depois; m.set(p.id, { p, prox }); if (temRamos(p)) { mapa(p.sim || [], prox, m); mapa(p.nao || [], prox, m); } }); return m; }
export const faltaNoFluxo = (a) => falta(a);
function falta(a) {
  const f = []; if (a.gatilho.tipo === 'tag_adicionada' && !a.gatilho.valor) f.push('Diga qual etiqueta começa o fluxo.');
  if (a.gatilho.tipo === 'intencao' && !intencoes().some((i) => i.id === a.gatilho.valor)) f.push('Escolha do que o e-mail precisa falar.');
  if (a.gatilho.tipo === 'api') { if (!/^[a-z0-9][a-z0-9-]{1,38}$/.test(a.gatilho.valor || '')) f.push('Dê um nome para o endereço da API: letras minúsculas, números e traço.'); else if (todos("SELECT id,gatilho FROM automacoes WHERE ativa=1 AND id<>?", a.id || '').some((x) => { const g = json(x.gatilho, {}); return g.tipo === 'api' && g.valor === a.gatilho.valor; })) f.push('Outro fluxo ligado já usa esse endereço da API.'); }
  f.push(...faltaFiltro(a.gatilho.filtro));
  if (!a.passos.length) f.push('Adicione pelo menos um passo.'); const ids = new Set();
  for (const { p } of mapa(a.passos).values()) {
    if (ids.has(p.id)) f.push('Há passos repetidos.'); ids.add(p.id);
    if (p.tipo === 'email') { try { if (!pegaModelo(p.modelo_id).assunto) f.push('O modelo de um dos e-mails está sem assunto.'); } catch { f.push('Escolha o modelo do e-mail.'); } if (p.remetente_id) try { pegaRemetente(p.remetente_id); } catch { f.push('O remetente de um dos e-mails não existe mais.'); } }
    if (['tag', 'tirar_tag'].includes(p.tipo) && !p.tag) f.push('Diga qual etiqueta.'); if (p.tipo === 'etapa' && !etapas().some((e) => e.id === p.etapa_id)) f.push('Escolha a etapa do funil.');
    if (['whatsapp', 'nota'].includes(p.tipo) && !p.texto) f.push('Escreva o texto.'); if (p.tipo === 'whatsapp' && !zapflow().mcp) f.push('Conecte o ZapFlow para usar o WhatsApp.');
    if (['responder', 'lembrete'].includes(p.tipo) && !p.texto) f.push(p.tipo === 'responder' ? 'Escreva a resposta.' : 'Escreva o lembrete.'); if (p.tipo === 'ia' && !ligada()) f.push('Ligue a IA em IA e API para usar esse passo.'); if (p.tipo === 'chamar' && !/^https?:\/\/[^\s/]+/i.test(p.url)) f.push('Diga o endereço do outro sistema, com https.'); if (p.tipo === 'condicao' && p.se === 'regra') { if (!p.filtro?.regras?.length) f.push('Monte pelo menos uma regra na condição.'); f.push(...faltaFiltro(p.filtro)); }
    if (p.tipo === 'esperar') f.push(...faltaEspera(p, (id) => etapas().some((e) => e.id === id)));
    if (p.tipo === 'condicao' && p.se === 'tem_tag' && !p.valor) f.push('Diga qual etiqueta a condição procura.'); if (p.tipo === 'condicao' && p.se === 'na_etapa' && !etapas().some((e) => e.id === p.valor)) f.push('Escolha a etapa da condição.');
  }
  return [...new Set(f)];
}
const vivo = (a) => a && { ...a, gatilho: json(a.gatilho, {}), passos: json(a.passos, []), ativa: Boolean(a.ativa), repetir: Boolean(a.repetir) };
export const listaAutomacoes = () => todos("SELECT a.*, (SELECT count(*) FROM execucoes e WHERE e.automacao_id=a.id AND e.estado='andando') andando, (SELECT count(*) FROM execucoes e WHERE e.automacao_id=a.id AND e.estado='terminou') terminaram, (SELECT count(*) FROM execucoes e WHERE e.automacao_id=a.id AND e.estado='erro') erros FROM automacoes a ORDER BY a.criada_em DESC").map(vivo);
export function pegaAutomacao(id) {
  const a = vivo(um('SELECT * FROM automacoes WHERE id=?', id)); if (!a) throw naoAchei('Automação');
  return { ...a, falta: falta(a), execucoes: todos('SELECT e.*, c.nome contato, c.email FROM execucoes e JOIN contatos c ON c.id=e.contato_id WHERE automacao_id=? ORDER BY e.criada_em DESC LIMIT 50', id).map((e) => ({ ...e, registro: json(e.registro, []) })) };
}
export function salvaAutomacao(d, id) {
  const a = id ? pegaAutomacao(id) : { nome: '', gatilho: { tipo: 'contato_criado' }, passos: [], ativa: false, repetir: false };
  const g = d.gatilho ? { tipo: d.gatilho.tipo, valor: linha(d.gatilho.valor, 40), ...(RELOGIO.includes(d.gatilho.tipo) ? { dias: Math.min(365, Math.max(1, Math.round(Number(d.gatilho.dias)) || (d.gatilho.tipo === 'reuniao_perto' ? 24 : 3))) } : {}), ...(d.gatilho.filtro?.regras?.length ? { filtro: limpaFiltro(d.gatilho.filtro, { dados: true }) } : {}) } : a.gatilho; if (!GATILHOS[g.tipo]) throw new Falha(`Gatilho desconhecido. Use: ${Object.keys(GATILHOS).join(', ')}.`); if (g.tipo === 'tag_adicionada') g.valor = g.valor.toLowerCase();
  const n = { nome: d.nome !== undefined ? linha(d.nome, 120) : a.nome, gatilho: g, passos: d.passos !== undefined ? limpa(d.passos) : a.passos, ativa: d.ativa === undefined ? a.ativa : Boolean(d.ativa), repetir: d.repetir === undefined ? a.repetir : Boolean(d.repetir) };
  if (!n.nome) throw new Falha('Dê um nome para a automação.'); if (n.ativa) { const f = falta({ ...n, id }); if (f.length) throw new Falha(`Ainda falta: ${f.join(' ')}`, 422); }
  if (id) roda('UPDATE automacoes SET nome=?,gatilho=?,passos=?,ativa=?,repetir=?,atualizada_em=?,ligada_em=? WHERE id=?', n.nome, JSON.stringify(g), JSON.stringify(n.passos), +n.ativa, +n.repetir, agora(), n.ativa && !(a.ativa && a.ligada_em) ? agora() : a.ligada_em || '', id);
  else { id = novoId('aut'); roda('INSERT INTO automacoes (id,modelo,nome,gatilho,passos,ativa,repetir,criada_em,atualizada_em,ligada_em) VALUES (?,?,?,?,?,?,?,?,?,?)', id, linha(d.modelo, 30), n.nome, JSON.stringify(g), JSON.stringify(n.passos), +n.ativa, +n.repetir, agora(), agora(), n.ativa ? agora() : ''); }
  return pegaAutomacao(id);
}
export const usaSegredo = (passos) => /\{\{\s*segredo\./i.test(JSON.stringify(passos || []));
/** Quem é da equipe monta fluxos, mas não usa as chaves do dono: pode só desligar um fluxo que tenha segredo. */
export function salvaDaPessoa(u, d, id) { if (u.papel !== 'dono') { const so = Object.keys(d).every((k) => k === 'ativa') && d.ativa === false; if (usaSegredo(d.passos) || (id && !so && usaSegredo(pegaAutomacao(id).passos))) throw new Falha('Este fluxo usa um segredo. Só quem é dono da conta pode mudar ou ligar.', 403); } return paraPessoa(u, salvaAutomacao(d, id)); }
export const paraPessoa = (u, a) => ({ ...a, execucoes: a.execucoes.map((e) => semDados(u, a, e)) });
/** O que veio de um sistema chamado com segredo só o dono vê, inclusive dentro da explicação das regras. */
const semDados = (u, a, e) => (u.papel !== 'dono' && usaSegredo(a.passos) ? { ...e, dados: '{}', espera: '', registro: e.registro.map(({ d, ...r }) => ({ ...r, ...(d ? { d: d.map((x) => (x.dado ? { ...x, era: '' } : x)) } : {}) })) } : e);
export function apagaAutomacao(id) { pegaAutomacao(id); roda('DELETE FROM automacoes WHERE id=?', id); }

/** `livre`: chamada de fora, que sempre começa. `dados` acompanha a pessoa pelo fluxo inteiro. */
export function comeca(a, contatoId, dados = {}, livre = false) {
  if (!bate(a.gatilho.filtro, contatoId, dados)) return null;
  const ja = um("SELECT max(estado='andando') andando, max(criada_em) ultima, count(*) n FROM execucoes WHERE automacao_id=? AND contato_id=?", a.id, contatoId);
  // Um contato por vez em cada fluxo. Repetir só com uma hora de folga: segura conversa infinita entre dois robôs.
  if (!livre && ja.n && (ja.andando || !a.repetir || Date.now() - Date.parse(ja.ultima) < 36e5)) return null;
  const id = novoId('exe'); roda('INSERT INTO execucoes (id,automacao_id,contato_id,passo_id,proxima_em,criada_em,dados) VALUES (?,?,?,?,?,?,?)', id, a.id, contatoId, a.passos[0]?.id ?? null, agora(), agora(), JSON.stringify(dados).slice(0, 200000)); return id;
}
const ligadas = () => todos('SELECT * FROM automacoes WHERE ativa=1').map(vivo);
escuta((tipo, d) => {
  if (!GATILHOS[tipo] || !d.contato) return; if (tipo === 'email_recebido' && (d.robo || d.suspeita)) return;
  // Importar uma lista não pode virar disparo sem querer: contato importado só entra por etiqueta ou etapa.
  if (tipo === 'contato_criado' && ['planilha', 'zapflow', 'historico'].includes(d.contato.origem)) return;
  const dados = tipo === 'email_recebido' ? { conversa_id: d.conversa_id, email: { assunto: d.assunto, texto: String(d.corpo || '').slice(0, 20000), intencoes: d.intencoes || [] } } : tipo === 'clicou' ? { clique: { url: d.url } } : d.reuniao ? { reuniao: { inicio: d.reuniao.inicio, quando: quandoBr(d.reuniao.inicio), meet: d.reuniao.meet, titulo: d.reuniao.titulo } } : {};
  for (const a of ligadas()) { const g = a.gatilho; const v = g.valor;
    if (tipo === 'email_recebido' && g.tipo === 'intencao') { if (!d.intencoes?.includes(v)) continue; } else if (g.tipo !== tipo) continue;
    if (tipo === 'clicou' && v && !d.url.toLowerCase().includes(v.toLowerCase())) continue; if (['abriu', 'clicou'].includes(tipo) && um('SELECT automacao_id a FROM mensagens WHERE id=?', d.mensagem_id)?.a === a.id) continue; // o próprio fluxo não se chama
    if (tipo === 'tag_adicionada' && v !== d.tag) continue; if (tipo === 'etapa_mudou' && v && v !== d.etapa_id) continue; if (tipo === 'valor_mudou' && v && v !== d.mudou) continue; comeca(a, d.contato.id, dados); }
});
/** Fluxos que começam porque o tempo passou. Só conta o que venceu depois de ligar: ligar hoje não dispara para conversa antiga. */
let olhouEm = 0;
export function passadaRelogio(forca = false) {
  if (!forca && Date.now() - olhouEm < 30e3) return 0; olhouEm = Date.now(); olhaReunioes(); let n = 0;
  for (const a of ligadas()) { const g = a.gatilho; if (!RELOGIO.includes(g.tipo)) continue; const corte = daqui(-g.dias * 864e5); const desde = new Date(Date.parse(a.ligada_em || agora()) - g.dias * 864e5).toISOString();
    const l = g.tipo === 'reuniao_perto' ? todos("SELECT r.contato_id c, r.id||r.inicio k, r.inicio, r.meet, r.titulo FROM reunioes r WHERE r.estado='marcada' AND r.contato_id IS NOT NULL AND r.inicio>?2 AND r.inicio<=?3 AND NOT EXISTS(SELECT 1 FROM vistos x WHERE x.automacao_id=?1 AND x.chave=r.id||r.inicio) LIMIT 200", a.id, agora(), daqui(g.dias * 36e5)) : g.tipo === 'sem_resposta'
      ? todos(`SELECT v.contato_id c, v.id v, m.id k FROM conversas v JOIN mensagens m ON m.id=(SELECT id FROM mensagens WHERE conversa_id=v.id AND origem<>'aviso' ORDER BY criada_em DESC LIMIT 1)
          WHERE v.contato_id IS NOT NULL AND v.pasta='entrada' AND v.estado='aberta' AND v.ultima_direcao='saida' AND m.direcao='saida' AND m.origem<>'automacao' AND EXISTS(SELECT 1 FROM entregas e WHERE e.mensagem_id=m.id AND e.estado IN ('entregue','enviado') AND e.concluida_em<=?2 AND e.concluida_em>=?3) AND NOT EXISTS(SELECT 1 FROM vistos x WHERE x.automacao_id=?1 AND x.chave=m.id) LIMIT 200`, a.id, corte, desde)
      : todos(`SELECT c.id c, c.id||c.etapa_em k FROM contatos c WHERE c.situacao='ativo' AND c.etapa_em<=?2 AND c.etapa_em>=?3 AND (?4='' OR c.etapa_id=?4) AND NOT EXISTS(SELECT 1 FROM vistos x WHERE x.automacao_id=?1 AND x.chave=c.id||c.etapa_em) LIMIT 200`, a.id, corte, desde, g.valor || '');
    for (const x of l) tudoOuNada(() => { roda('INSERT OR IGNORE INTO vistos VALUES (?,?,?)', a.id, x.k, agora()); if (comeca(a, x.c, x.inicio ? { reuniao: { inicio: x.inicio, quando: quandoBr(x.inicio), meet: x.meet, titulo: x.titulo } } : x.v ? { conversa_id: x.v } : {})) n++; });
  }
  return n;
}
export const fluxosDaApi = () => ligadas().filter((a) => a.gatilho.tipo === 'api');
/** Chamada de fora: começa o fluxo e devolve o que ele respondeu, se terminar logo. */
export async function chamaFluxo(nome, { contato, dados = {} }) {
  const a = fluxosDaApi().find((x) => x.gatilho.valor === nome); if (!a) throw naoAchei(`Fluxo "${linha(nome, 40)}"`); if (!dados || typeof dados !== 'object' || Array.isArray(dados)) throw new Falha('"data" precisa ser um objeto.', 422); if (JSON.stringify(dados).length > 100000) throw new Falha('"data" passa de 100 KB.', 413);
  const id = comeca(a, contato.id, { entrada: dados }, true); if (!id) return { id: null, estado: 'fora', resposta: null, detalhe: 'O filtro de entrada do fluxo não deixou passar.' };
  andando.add(id); try { await anda(um('SELECT * FROM execucoes WHERE id=?', id)); } finally { andando.delete(id); }
  const x = um('SELECT * FROM execucoes WHERE id=?', id); const reg = json(x.registro, []); return { id, estado: x.estado, resposta: json(x.dados, {}).saida ?? null, detalhe: reg.at(-1)?.t || '' };
}
/** Tira alguém do fluxo, ou põe de volta no passo em que parou. */
export function mexeExecucao(id, acao) {
  const x = um('SELECT * FROM execucoes WHERE id=?', id); if (!x) throw naoAchei('Passagem pelo fluxo'); const reg = json(x.registro, []); const diz = (t) => JSON.stringify([...reg, { em: agora(), t }].slice(-200));
  if (acao === 'tirar') { if (x.estado !== 'andando') throw new Falha('Essa pessoa já saiu do fluxo.', 409); roda("UPDATE execucoes SET estado='parou',registro=? WHERE id=?", diz('Você tirou do fluxo'), id); }
  else if (acao === 'seguir') { if (!['andando', 'erro'].includes(x.estado)) throw new Falha('Essa passagem já terminou.', 409); const e = json(x.espera, null); if (e?.evento) e.ate = agora(); else if (e) { e.n = 0; e.meio = false; } roda("UPDATE execucoes SET estado='andando',proxima_em=?,registro=?,espera=? WHERE id=?", agora(), diz('Você mandou seguir'), e ? JSON.stringify(e) : '', id); }
  else throw new Falha('Ação desconhecida.'); return um('SELECT id,estado FROM execucoes WHERE id=?', id);
}
/** Por passo: quantos chegaram, estão e pararam, por qual caminho foram, quanto tempo levou e o que deu errado. */
export function raioX(id) {
  const a = pegaAutomacao(id); const p = Object.fromEntries([...mapa(a.passos).keys()].map((k) => [k, { passaram: 0, estao: 0, erros: 0, sim: 0, nao: 0, tentou: 0, tempos: [], motivos: {} }]));
  const l = todos('SELECT estado,passo_id,registro FROM execucoes WHERE automacao_id=? ORDER BY criada_em DESC LIMIT 5000', id);
  for (const x of l) {
    const reg = json(x.registro, []); for (const k of new Set(reg.map((r) => r.p).filter(Boolean))) if (p[k]) p[k].passaram++; const vistos = new Set();
    reg.forEach((r, i) => { const q = p[r.p]; if (!q) return; if (r.r && !vistos.has(r.p)) { q[r.r]++; vistos.add(r.p); } if (r.n) q.tentou++; if (r.espera && !r.n && reg[i + 1]) q.tempos.push(Date.parse(reg[i + 1].em) - Date.parse(r.em)); });
    const k = x.estado === 'erro' ? reg.findLast((r) => r.p)?.p : x.passo_id; if (x.estado === 'andando') { const e = reg.findLast((r) => r.espera)?.espera; if (p[e || k]) p[e || k].estao++; } else if (x.estado === 'erro' && p[k]) { p[k].erros++; const t = reg.findLast((r) => r.p)?.t || ''; p[k].motivos[t] = (p[k].motivos[t] || 0) + 1; }
  }
  for (const q of Object.values(p)) { const t = q.tempos.sort((x, y) => x - y); q.tempo_ms = t.length ? t[Math.floor(t.length / 2)] : null; delete q.tempos; q.motivos = Object.entries(q.motivos).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([t2, n]) => ({ t: t2, n })); }
  const c = (e) => l.filter((x) => x.estado === e).length; const em = "FROM mensagens m WHERE m.automacao_id=?"; const n = um(`SELECT count(*) mandados, sum(EXISTS(SELECT 1 FROM entregas e WHERE e.mensagem_id=m.id AND e.estado IN ('entregue','enviado'))) chegaram, sum(EXISTS(SELECT 1 FROM entregas e WHERE e.mensagem_id=m.id AND e.estado IN ('falhou','voltou'))) falharam ${em}`, id);
  return { entraram: l.length, andando: c('andando'), terminaram: c('terminou'), pararam: c('parou'), erros: c('erro'), responderam: um("SELECT count(DISTINCT x.contato_id) n FROM execucoes x WHERE x.automacao_id=? AND EXISTS(SELECT 1 FROM mensagens m WHERE m.contato_id=x.contato_id AND m.direcao='entrada' AND m.criada_em>x.criada_em)", id).n, emails: { mandados: n.mandados, chegaram: n.chegaram || 0, falharam: n.falharam || 0 }, passos: p };
}
/** Quem passou por um passo e por que foi por aquele caminho. */
export function quemPassou(u, id, passo) {
  const a = pegaAutomacao(id); const l = todos("SELECT e.*, c.nome contato FROM execucoes e JOIN contatos c ON c.id=e.contato_id WHERE e.automacao_id=? AND instr(e.registro,?)>0 ORDER BY e.criada_em DESC LIMIT 200", id, JSON.stringify(String(passo)));
  return l.flatMap((e) => { const x = semDados(u, a, { ...e, registro: json(e.registro, []) }); const i = x.registro.findIndex((r) => r.p === passo); if (i < 0) return []; const meus = x.registro.filter((r) => r.p === passo); const fim = meus.at(-1); const prox = x.registro[x.registro.lastIndexOf(fim) + 1]; return [{ execucao_id: x.id, contato_id: x.contato_id, contato: x.contato, estado: x.estado, chegou_em: meus[0].em, saiu_em: prox?.em || null, t: fim.t, r: meus.findLast((r) => r.r)?.r || '', d: meus.findLast((r) => r.d)?.d || [], tentativas: meus.filter((r) => r.n).length }]; });
}
/** A passagem inteira de uma pessoa, com o que chegou de fora. */
export function pegaExecucao(u, id) {
  const e = um('SELECT e.*, c.nome contato FROM execucoes e JOIN contatos c ON c.id=e.contato_id WHERE e.id=?', id); if (!e) throw naoAchei('Passagem pelo fluxo'); const a = pegaAutomacao(e.automacao_id); const nomes = Object.fromEntries([...mapa(a.passos)].map(([k, v]) => [k, PASSOS[v.p.tipo]]));
  const x = semDados(u, a, { ...e, registro: json(e.registro, []) }); return { ...x, escondido: x.dados === '{}' && e.dados !== '{}', dados: json(x.dados, {}), registro: x.registro.map((r) => ({ ...r, passo: nomes[r.p] || '' })) };
}
export function vale(p, x, c) {
  if (p.se === 'regra') return bate(p.filtro, c.id, x.dados); if (p.se === 'tem_tag') return c.tags.includes(p.valor.toLowerCase()); if (p.se === 'na_etapa') return c.etapa_id === p.valor;
  if (p.se === 'abriu' || p.se === 'clicou') return Boolean(um(`SELECT 1 x FROM rastros r WHERE r.automatico=0 ${p.se === 'clicou' ? "AND r.tipo='clicou'" : ''} AND r.mensagem_id=(SELECT id FROM mensagens WHERE contato_id=? AND automacao_id=? ORDER BY criada_em DESC LIMIT 1)`, c.id, x.automacao_id));
  if (p.se === 'recebeu') return Boolean(um("SELECT 1 x FROM entregas e WHERE e.estado IN ('entregue','enviado') AND e.mensagem_id=(SELECT id FROM mensagens WHERE contato_id=? AND automacao_id=? ORDER BY criada_em DESC LIMIT 1)", c.id, x.automacao_id));
  return Boolean(um("SELECT 1 x FROM mensagens WHERE contato_id=? AND direcao='entrada' AND criada_em>=?", c.id, x.criada_em));
}
const EXE = Symbol('execucao'); // não vai para o banco: só diz de quem é o endereço de retorno
class Saiu extends Error {}
/** Troca {{campo}} e também {{dados.x.y}}; dentro de JSON, já com aspas escapadas. */
const ESCAPA = { json: (v) => JSON.stringify(v).slice(1, -1), url: encodeURIComponent, nada: (v) => v };
export function preenche(t, c, dados, como = 'nada', host = '') {
  const vars = variaveis(c); return String(t || '').replace(/\{\{\s*([a-z0-9_.]{1,200})\s*(?:\|([^{}]{0,200}))?\}\}/gi, (_m, k, pad) => { k = k.toLowerCase().startsWith('dados.') ? k : k.toLowerCase(); let v;
    if (k.startsWith('segredo.')) { const g = um('SELECT valor,host FROM segredos WHERE nome=?', k.slice(8)); if (!host) return ''; if (!g) throw new Falha(`O segredo "${k.slice(8)}" não está cadastrado.`); if (g.host !== host) throw new Falha(`O segredo "${k.slice(8)}" só pode ir para ${g.host}.`); v = abre(g.valor); }
    else if (k.startsWith('dados.')) v = pegaDado(dados, k.slice(6)); else if (k === 'etapa') v = c.etapa; else if (k === 'valor') v = (c.valor / 100).toFixed(2); else if (k === 'contato_id') v = c.id; else if (k === 'link_retorno') v = dados[EXE] ? linkRetorno(dados[EXE]) : ''; else v = vars[k];
    if (v === undefined || v === null || v === '') v = pad?.trim() || ''; return ESCAPA[como](typeof v === 'object' ? JSON.stringify(v) : String(v)); });
}
const conversaDe = (x) => (x.dados.conversa_id && um('SELECT id FROM conversas WHERE id=?', x.dados.conversa_id)?.id) || um("SELECT id FROM conversas WHERE contato_id=? AND pasta='entrada' ORDER BY ultima_em DESC LIMIT 1", x.contato_id)?.id;
async function chamaFora(p, x, c, chave) {
  const url = preenche(p.url, c, x.dados, 'url'); const host = new URL(url).host; const cab = {}; for (const h of p.cabecalhos) { if (!/^[A-Za-z0-9-]{1,60}$/.test(h.nome) || /^(host|content-length|transfer-encoding|connection)$/i.test(h.nome)) throw new Falha(`O cabeçalho "${h.nome}" não pode ser usado.`); cab[h.nome] = preenche(h.valor, c, x.dados, 'nada', host).replace(/[\r\n]/g, ' '); }
  if (new URL(url).protocol === 'http:' && !['localhost'].includes(new URL(url).hostname) && !(net.isIP(new URL(url).hostname) && !ehPublico(new URL(url).hostname)) && usaSegredo([p])) throw new Falha('Segredo só sai por https.');
  const corpo = p.metodo === 'GET' ? undefined : preenche(p.corpo, c, x.dados, 'json', host) || undefined; if (corpo) try { JSON.parse(corpo); } catch { throw new Falha('O corpo não virou um JSON válido. Confira as aspas e vírgulas.'); }
  const r = await pede(url, { metodo: p.metodo, corpo, cabecalhos: { ...(chave && !Object.keys(cab).some((k) => k.toLowerCase() === 'idempotency-key') ? { 'Idempotency-Key': chave } : {}), ...cab }, ms: (p.tempo || 15) * 1000, max: 1024 * 1024, interno: regras().rede_interna }); return { status: r.status, ok: r.ok, corpo: r.json ?? r.texto.slice(0, 20000), [CAB]: r.cabecalhos };
}
const CAB = Symbol('cabecalhos'); const falhou = (e) => ({ status: 0, ok: false, erro: e.name === 'TimeoutError' || e.code === 'ABORT_ERR' ? 'Demorou demais para responder' : linha(e.cause?.code || e.message, 200), nossa: e instanceof Falha });
/** Testa a chamada na tela, de verdade. Devolve o que saiu (sem o segredo) e o que voltou, para escolher os campos clicando. */
export async function testaChamada(u, d) {
  const p = { tipo: 'chamar', ...limpaChamada(d.passo || {}) }; if (u.papel !== 'dono' && usaSegredo([p])) throw new Falha('Este passo usa um segredo. Só quem é dono da conta pode testar.', 403); if (!/^https?:\/\/[^\s/]+/i.test(p.url)) throw new Falha('Diga o endereço do outro sistema, com https.');
  const c = d.contato_id ? pegaContato(d.contato_id) : { id: 'exemplo', nome: 'Ana Souza', email: 'ana@exemplo.test', empresa: 'Ateliê Ana', telefone: '(11) 90000-0000', valor: 150000, etapa: 'Novo', tags: [] }; const x = { dados: { ...(d.dados && typeof d.dados === 'object' ? d.dados : {}) } }; x.dados[EXE] = 'exe_teste';
  const saiu = { metodo: p.metodo, url: preenche(p.url, c, x.dados, 'url'), corpo: p.metodo === 'GET' ? '' : preenche(p.corpo.replace(/\{\{\s*segredo\.[^{}]*\}\}/gi, '•••'), c, x.dados, 'json') }; const t = Date.now(); let r;
  try { r = await chamaFora(p, x, c, `teste-${novoId('cha')}`); } catch (e) { r = falhou(e); }
  return { saiu, ms: Date.now() - t, status: r.status, ok: r.ok, erro: r.erro || '', faz: r.nossa ? 'erro' : decide(p, r), corpo: r.corpo ?? null, pegou: pega(p, r.corpo) };
}
async function anda(x) {
  const a = vivo(um('SELECT * FROM automacoes WHERE id=?', x.automacao_id)); const m = mapa(a.passos); let reg = json(x.registro, []); let id = x.passo_id; let estado = 'andando'; let prox = agora(); x.dados = json(x.dados, {}); x.dados[EXE] = x.id; let esp = json(x.espera, null);
  let aqui = ''; // só grava se ninguém tirou a pessoa do fluxo no meio
  const salva = () => { if (!roda("UPDATE execucoes SET passo_id=?,estado=?,proxima_em=?,registro=?,dados=?,espera=? WHERE id=? AND estado='andando'", id, estado, prox, JSON.stringify(reg.slice(-200)), JSON.stringify(x.dados), esp ? JSON.stringify(esp) : '', x.id).changes) throw new Saiu(); }; const diz = (t, mais) => reg.push({ em: agora(), t: linha(t, 300), p: aqui, ...mais });
  for (let voltas = 0; voltas < 120; voltas++) {
    if (!id) { estado = 'terminou'; aqui = ''; break; } const no = m.get(id); if (!no) { estado = 'parou'; diz('O fluxo foi editado e este passo não existe mais.'); break; }
    const { p } = no; const c = pegaContato(x.contato_id); id = no.prox; aqui = p.id; const antes = esp?.p === p.id ? esp : null; esp = null; const vai = (sim) => (sim ? p.sim : p.nao)?.[0]?.id ?? no.prox;
    try {
      if (p.tipo === 'esperar') {
        if (antes && temRamos(p)) { const f = terminaEspera(antes, c.id); if (!f) { esp = antes; id = p.id; prox = antes.ate; break; } Object.assign(x.dados, f.dados); id = vai(f.sim); diz(f.diz, { r: f.sim ? 'sim' : 'nao' }); salva(); continue; }
        const w = comecaEspera(p, x); diz(w.diz, { espera: p.id }); if (!w.ate) { delete reg.at(-1).espera; continue; } prox = w.ate; if (w.espera) { esp = w.espera; id = p.id; } break;
      }
      if (p.tipo === 'parar') { id = null; diz('Fluxo encerrado aqui'); continue; }
      // O ponto de retomada é gravado antes da ação: se o programa cair, ninguém recebe o mesmo e-mail duas vezes.
      if (p.tipo === 'condicao') { const sim = vale(p, x, c); id = vai(sim); diz(`${CONDICOES[p.se]}: ${sim ? 'sim' : 'não'}`, { r: sim ? 'sim' : 'nao', d: p.se === 'regra' ? porque(p.filtro, c.id, x.dados).slice(0, 15) : [{ pede: `${CONDICOES[p.se]}${p.se === 'tem_tag' ? ` ${p.valor}` : p.se === 'na_etapa' ? ` ${etapas().find((e) => e.id === p.valor)?.nome || ''}` : ''}`, era: p.se === 'tem_tag' ? c.tags.join(', ') : p.se === 'na_etapa' ? c.etapa : '', ok: sim }] }); salva(); continue; }
      if (p.tipo !== 'chamar') salva();
      if (p.tipo === 'email') { if (!c.email || c.situacao !== 'ativo' || c.bloqueado) diz('E-mail pulado: contato sem e-mail, bloqueado ou fora da lista'); else { criaMensagem({ para: [{ nome: c.nome, email: c.email }], contato_id: c.id, modelo_id: p.modelo_id, remetente_id: p.remetente_id || undefined, em_massa: true, origem: 'automacao', automacao_id: a.id, agendada_para: proximoHorario() }); diz('E-mail na fila'); } }
      else if (p.tipo === 'tag') { poeTag(c.id, p.tag); diz(`Etiqueta "${p.tag}"`); } else if (p.tipo === 'tirar_tag') { tiraTag(c.id, p.tag); diz(`Sem etiqueta "${p.tag}"`); } else if (p.tipo === 'etapa') { try { const n = moveContato(c.id, p.etapa_id); diz(`Moveu para ${n.etapa}`); } catch (e) { if (e.nome !== 'stage_requirements') throw e; diz(`Não movi. ${e.message}`); } }
      else if (p.tipo === 'nota') { anota(c.id, 'nota', troca(p.texto, variaveis(c))); diz('Anotado'); } else if (p.tipo === 'gancho') { avisaGancho('automation.step', { automacao: a.nome, contato: c, retorno: linkRetorno(x.id) }); diz('Avisou outro sistema'); }
      else if (p.tipo === 'whatsapp') { await mandaWhatsApp(c, troca(p.texto, variaveis(c))); diz('WhatsApp enviado pelo ZapFlow'); }
      else if (p.tipo === 'campo') { const v = preenche(p.valor, c, x.dados); const n = Number(v.replace(/\s|R\$/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); if (p.campo === 'valor' && !Number.isFinite(n)) throw new Falha(`"${linha(v, 40)}" não é um valor em reais.`); mudaContato(c.id, { [p.campo]: p.campo === 'valor' ? Math.round(n * 100) : v }); diz(`${MUDAVEIS[p.campo]} agora é "${linha(v, 80)}"`); }
      else if (p.tipo === 'lembrete') { criaLembrete({ contato_id: c.id, conversa_id: conversaDe(x), texto: preenche(p.texto, c, x.dados), para_em: daqui(p.minutos * 60e3), origem: 'fluxo' }); diz('Lembrete criado'); }
      else if (p.tipo === 'devolver') { const t = preenche(p.corpo, c, x.dados, 'json'); try { x.dados.saida = JSON.parse(t); } catch { x.dados.saida = preenche(p.corpo, c, x.dados); } diz('Resposta devolvida'); }
      else if (p.tipo === 'chamar') {
        const n = (antes?.n || 0) + 1; const max = p.tentativas || 1; const chave = antes?.chave || novoId('cha'); const depois = id; let r;
        // Se o programa parou no meio, só repete quando é seguro: leitura, ou a pessoa pediu mais de uma tentativa (vai com a mesma chave).
        if (antes?.meio && p.metodo !== 'GET' && n > max) r = { status: 0, ok: false, erro: 'O programa parou no meio da chamada. Confira do outro lado antes de repetir.', nossa: true };
        else { esp = { p: p.id, n, chave, meio: true }; id = p.id; salva(); esp = null; id = depois; try { r = await chamaFora(p, x, c, chave); } catch (e) { r = falhou(e); } }
        const faz = r.nossa ? 'erro' : decide(p, r); const como = r.erro || `respondeu ${r.status}`;
        if (faz === 'tentar' && n < max) { const ms = espera(p, n, r[CAB]); esp = { p: p.id, n, chave }; id = p.id; prox = daqui(ms); diz(`Tentativa ${n} de ${max}: ${como}. Tento de novo em ${ms < 90e3 ? `${Math.round(ms / 1000)} s` : tempo(Math.round(ms / 60e3))}`, { espera: p.id, n }); break; }
        const certo = faz === 'seguir'; x.dados[p.guardar] = { status: r.status, ok: r.ok, ...(r.erro ? { erro: r.erro } : {}), corpo: r.corpo }; const { conversa_id: _c, ...campos } = pega(p, r.corpo); if (certo) Object.assign(x.dados, campos);
        if (faz === 'parar' || (!certo && p.se_falhar === 'parar')) throw new Falha(`O outro sistema ${como}${n > 1 ? `, depois de ${n} tentativas` : ''}.`);
        if (temRamos(p)) id = vai(certo); diz(certo ? `O outro sistema respondeu ${r.status}` : `O outro sistema não aceitou: ${como}${n > 1 ? ` (${n} tentativas)` : ''}`, temRamos(p) ? { r: certo ? 'sim' : 'nao' } : {});
      }
      else if (p.tipo === 'ia') {
        const v = conversaDe(x); const ult = v && um("SELECT id,direcao FROM mensagens WHERE conversa_id=? AND origem<>'aviso' ORDER BY criada_em DESC LIMIT 1", v); const avisa = (t) => { criaLembrete({ contato_id: c.id, conversa_id: v, texto: t, para_em: agora(), origem: 'ia' }); diz(t); };
        if (!v || ult?.direcao !== 'entrada') diz('IA pulada: não há mensagem esperando resposta'); else {
          let r; try { r = await rascunha(v, preenche(p.texto, c, x.dados)); } catch (e) { if (!(e instanceof Falha)) throw e; avisa(`A IA não respondeu: ${e.message}`); }
          const feitas = um("SELECT count(*) n FROM mensagens WHERE conversa_id=? AND origem='ia'", v).n; const agoraC = pegaContato(c.id); const mudou = um("SELECT id FROM mensagens WHERE conversa_id=? AND origem<>'aviso' ORDER BY criada_em DESC LIMIT 1", v)?.id !== ult.id;
          if (!r) { /* já avisou */ } else if (!r.sabe) avisa(`A IA deixou com você: ${r.motivo || 'não soube responder'}`); else if (mudou) diz('Resposta da IA descartada: a conversa andou enquanto ela escrevia');
          else if (p.modo === 'enviar' && !r.links_novos.length && !r.detalhe.alertas.length && feitas < p.limite && agoraC.email && agoraC.situacao === 'ativo' && !agoraC.bloqueado) { respondeConversa(v, { texto: r.texto, origem: 'ia', automacao_id: a.id, assinar: true, agendada_para: proximoHorario() }); diz(`IA respondeu (${feitas + 1} de ${p.limite})`); }
          else { guardaSugestao(v, r.texto, 'IA', r.detalhe); diz(p.modo === 'enviar' ? (r.links_novos.length ? 'A IA colocou um link que você não informou: ficou para conferir' : r.detalhe.alertas.length ? `Ficou para conferir. ${r.detalhe.alertas[0].texto}` : feitas >= p.limite ? 'Limite da IA nesta conversa: ficou para conferir' : 'Contato fora da lista: ficou para conferir') : 'Resposta da IA pronta, esperando você conferir'); }
        }
      }
      else if (p.tipo === 'responder') {
        const v = conversaDe(x); const t = preenche(p.texto, c, x.dados); if (!v) diz('Resposta pulada: não há conversa com esta pessoa'); else if (p.modo !== 'enviar') { guardaSugestao(v, t, a.nome); diz('Resposta pronta, esperando você conferir'); }
        else if (!c.email || c.situacao !== 'ativo' || c.bloqueado) diz('Resposta pulada: contato sem e-mail, bloqueado ou fora da lista'); else { respondeConversa(v, { texto: t, origem: 'automacao', automacao_id: a.id, assinar: true, agendada_para: proximoHorario() }); diz('Resposta na fila'); }
      }
      salva();
    } catch (e) { if (e instanceof Saiu) return; estado = 'erro'; id = p.id; esp = null; /* "tentar de novo" repete o passo que falhou */ diz(`Parou: ${e.message}`); break; }
  }
  try { salva(); } catch (e) { if (!(e instanceof Saiu)) throw e; }
}
const andando = new Set();
export async function passadaAutomacoes() {
  passadaRelogio(); if (andando.size >= 50) return 0;
  const l = todos("SELECT e.* FROM execucoes e JOIN automacoes a ON a.id=e.automacao_id WHERE e.estado='andando' AND a.ativa=1 AND e.proxima_em<=? ORDER BY e.proxima_em LIMIT 50", agora()).filter((x) => !andando.has(x.id));
  await Promise.all(l.map(async (x) => { andando.add(x.id); try { await anda(x); } catch (e) { console.error('[automação]', e.message); roda("UPDATE execucoes SET estado='erro' WHERE id=? AND estado='andando'", x.id); } finally { andando.delete(x.id); } })); return l.length;
}

export async function esperaFluxos(ms = 8000) { const t = Date.now(); while (andando.size && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 50)); }
/** Tira todo mundo que está dentro do fluxo. */
export function esvaziaFluxo(id) { pegaAutomacao(id); return { n: roda("UPDATE execucoes SET estado='parou',registro=json_insert(registro,'$[#]',json_object('em',?,'t','Você esvaziou o fluxo')) WHERE automacao_id=? AND estado='andando'", agora(), id).changes }; }
/** Freio de mão: desliga todos os fluxos. Quem está dentro fica parado onde está. */
export const paraTudo = () => ({ n: roda('UPDATE automacoes SET ativa=0 WHERE ativa=1').changes });

// ── Segredos: chaves de outros sistemas. Cada um só sai para o site dele, então nem quem edita o fluxo consegue mandar para outro lugar ──
export const listaSegredos = () => todos('SELECT nome,host,criado_em FROM segredos ORDER BY nome');
export function salvaSegredo(d) { const nome = linha(d.nome, 40).toLowerCase(); if (!/^[a-z][a-z0-9_]{1,39}$/.test(nome)) throw new Falha('O nome usa só letras, números e _.'); let u; try { u = new URL(/^https?:\/\//i.test(d.host) ? d.host : `https://${d.host}`); } catch { throw new Falha('Diga o site que pode receber esse segredo, como api.exemplo.com.'); } const v = linha(d.valor, 2000); if (!v) throw new Falha('Cole o valor do segredo.');
  roda('INSERT INTO segredos (nome,valor,host,criado_em) VALUES (?,?,?,?) ON CONFLICT(nome) DO UPDATE SET valor=excluded.valor, host=excluded.host', nome, fecha(v), u.host, agora()); return listaSegredos(); }
export const apagaSegredo = (n) => roda('DELETE FROM segredos WHERE nome=?', String(n));
