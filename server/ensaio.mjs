// Ensaio: percorre o fluxo com uma pessoa e conta o que aconteceria, com os textos prontos. Nada sai e nada fica gravado.
import { um, roda, novoId, agora, linha, tudoOuNada, Falha } from './db.mjs';
import { PASSOS, CONDICOES, MUDAVEIS, limpaPassos, mapa, temRamos, faltaNoFluxo, preenche, vale } from './automacoes.mjs';
import { pegaContato, etapas } from './contatos.mjs';
import { pegaModelo, htmlDe, troca, trocaAssunto, variaveis } from './modelos.mjs';
import { proximoHorario } from './regras.mjs';
import { proximoUtil, localParaUtc, tempo, EVENTOS } from './espera.mjs';

class Fim extends Error {}
const REAGE = ['respondeu', 'abriu', 'clicou', 'marcou', 'reuniao', 'retorno', 'etapa', 'tag'];
/** Tudo acontece dentro de uma transação que sempre volta atrás, sem avisar ninguém: por isso as mudanças vão direto no banco, e não pelas funções que disparam eventos. */
export function ensaia({ gatilho = {}, passos, contato_id, reage = false }) {
  const l = limpaPassos(passos); let sai;
  try { tudoOuNada(() => { sai = anda(gatilho, l, contato_id, reage); throw new Fim(); }); } catch (e) { if (!(e instanceof Fim)) throw e; } return sai;
}
function anda(gatilho, l, contatoId, reage) {
  let id = contatoId; if (!id) { id = novoId('cto'); roda("INSERT INTO contatos (id,nome,email,empresa,etapa_id,origem,criado_em,atualizado_em,etapa_em) VALUES (?,'Ana Souza','ana@ensaio.test','Ateliê Ana',?,'ensaio',?,?,?)", id, etapas()[0].id, agora(), agora(), agora()); } else pegaContato(id);
  const dados = { email: { assunto: 'Orçamento', texto: 'Oi! Quanto custa?', intencoes: gatilho.tipo === 'intencao' && gatilho.valor ? [gatilho.valor] : [] }, reuniao: { quando: 'amanhã às 10h', inicio: agora(), meet: 'https://meet.exemplo.test/abc', titulo: 'Reunião' }, entrada: {} };
  const x = { contato_id: id, automacao_id: '', criada_em: agora(), dados }; const m = mapa(l); let k = l[0]?.id ?? null; let t = Date.now(); const feito = []; const manda = () => { const q = proximoHorario(t); return q ? Date.parse(q) : t; };
  for (let n = 0; k && n < 120; n++) {
    const no = m.get(k); if (!no) break; const { p } = no; const c = pegaContato(id); k = no.prox; const vai = (sim) => { k = (sim ? p.sim : p.nao)?.[0]?.id ?? no.prox; }; const diz = (d, mais = {}) => feito.push({ passo: p.id, tipo: p.tipo, nome: PASSOS[p.tipo], em: new Date(t).toISOString(), diz: d, ...mais });
    const podeMail = c.email && c.situacao === 'ativo' && !c.bloqueado; const fora = { sai: true }; const txt = (v) => preenche(v, c, dados);
    if (p.tipo === 'esperar') {
      if (p.modo === 'evento') { const sim = reage && REAGE.includes(p.evento); diz(sim ? `Esperou e aconteceu: ${EVENTOS[p.evento].toLowerCase()}` : `Esperou ${tempo(p.minutos)} e não aconteceu: ${EVENTOS[p.evento].toLowerCase()}`, { r: sim ? 'sim' : 'nao' }); t += sim ? 36e5 : p.minutos * 6e4; vai(sim); continue; }
      const ate = p.modo === 'util' ? proximoUtil(p.hora ?? 9, t) : p.modo === 'data' ? localParaUtc(p.quando) || t : t + p.minutos * 6e4; diz(p.modo === 'tempo' || !p.modo ? `Espera ${tempo(p.minutos)}` : p.modo === 'util' ? 'Espera até o próximo dia útil' : 'Espera até a data marcada'); t = Math.max(t, ate); continue;
    }
    if (p.tipo === 'parar') { diz('O fluxo termina aqui'); break; }
    if (p.tipo === 'condicao') { const sim = ['respondeu', 'abriu', 'clicou'].includes(p.se) ? reage : p.se === 'recebeu' ? true : Boolean(vale(p, x, c)); vai(sim); diz(`${CONDICOES[p.se]}: ${sim ? 'sim' : 'não'}`, { r: sim ? 'sim' : 'nao' }); continue; }
    if (p.tipo === 'chamar') { diz(`Chamaria ${p.url ? linha(p.url, 120) : 'o endereço que você ainda não disse'}. No ensaio, considero que deu certo.`, temRamos(p) ? { r: 'sim' } : {}); if (temRamos(p)) vai(true); continue; }
    if (p.tipo === 'email') {
      if (!podeMail) { diz('Pularia o e-mail: a pessoa não tem e-mail ou saiu da lista'); continue; } let mo; try { mo = pegaModelo(p.modelo_id); } catch { diz('Falta escolher o modelo deste e-mail', { falta: true }); continue; }
      const v = variaveis(c); t = manda(); diz('Mandaria este e-mail', { ...fora, assunto: trocaAssunto(mo.assunto, v), html: troca(htmlDe(mo, c.id), v, true) }); continue;
    }
    if (p.tipo === 'responder') { if (!podeMail) diz('Pularia a resposta: a pessoa não tem e-mail ou saiu da lista'); else if (p.modo === 'enviar') { t = manda(); diz('Mandaria esta resposta', { ...fora, texto: txt(p.texto) }); } else diz('Deixaria esta resposta pronta para você conferir', { texto: txt(p.texto) }); continue; }
    if (p.tipo === 'ia') { diz(p.modo === 'enviar' ? 'A IA leria a conversa e responderia' : 'A IA leria a conversa e deixaria a resposta para você conferir', { texto: txt(p.texto) }); continue; }
    if (p.tipo === 'whatsapp') { diz('Mandaria este WhatsApp pelo ZapFlow', { ...fora, texto: txt(p.texto) }); continue; }
    if (p.tipo === 'tag') { roda('INSERT OR IGNORE INTO etiquetas VALUES (?,?)', id, p.tag); diz(`Põe a etiqueta "${p.tag}"`); continue; } if (p.tipo === 'tirar_tag') { roda('DELETE FROM etiquetas WHERE contato_id=? AND nome=?', id, p.tag); diz(`Tira a etiqueta "${p.tag}"`); continue; }
    if (p.tipo === 'etapa') { const e = etapas().find((y) => y.id === p.etapa_id); if (e) roda('UPDATE contatos SET etapa_id=? WHERE id=?', e.id, id); diz(e ? `Move para ${e.nome}` : 'Falta escolher a etapa', e ? {} : { falta: true }); continue; }
    if (p.tipo === 'campo') { const v = txt(p.valor); if (p.campo !== 'valor') roda(`UPDATE contatos SET ${MUDAVEIS[p.campo] ? p.campo : 'empresa'}=? WHERE id=?`, v, id); else { const y = Number(v.replace(/\s|R\$/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); if (Number.isFinite(y)) roda('UPDATE contatos SET valor=? WHERE id=?', Math.round(y * 100), id); } diz(`${MUDAVEIS[p.campo]} vira "${linha(v, 80)}"`); continue; }
    if (p.tipo === 'lembrete') { diz('Cria um lembrete para você', { texto: txt(p.texto), quando: new Date(t + p.minutos * 6e4).toISOString() }); continue; } if (p.tipo === 'nota') { diz('Anota no contato', { texto: txt(p.texto) }); continue; }
    if (p.tipo === 'devolver') { diz('Devolve esta resposta para quem chamou', { texto: preenche(p.corpo, c, dados, 'json') }); continue; } diz('Avisa os webhooks ligados em IA e API');
  }
  const c = um('SELECT nome FROM contatos WHERE id=?', id); if (!c) throw new Falha('O ensaio não terminou.'); return { pessoa: c.nome, exemplo: !contatoId, passos: feito, falta: faltaNoFluxo({ gatilho: { tipo: 'contato_criado', ...gatilho }, passos: l }) };
}
