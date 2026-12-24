// Abriu e clicou. Abertura é sempre "provavelmente": o Mail da Apple busca imagens sozinho e muita gente bloqueia.
// O clique é bem mais confiável. Não guardo IP nem aparelho de ninguém.
import { um, todos, roda, agora, ajuste, tudoOuNada } from './db.mjs';
import { assina, confere } from './cofre.mjs';
import { regras } from './regras.mjs';
import { emite } from './eventos.mjs';
import { anota, pegaContato } from './contatos.mjs';

const base = () => String(ajuste('url_publica', '') || '').replace(/\/+$/, '');
export const segue = (m, con) => { const r = regras().rastreio; return Boolean(base()) && con.tipo !== 'teste' && m.origem !== 'aviso' && r !== 'nada' && (r === 'tudo' || Boolean(m.campanha_id || m.automacao_id)); };
const solta = (u) => u.replace(/&amp;|&#38;|&#x26;/gi, '&'); const TEXTO_LINK = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|br|io|app|dev)\b)/i;
/** HTML que sai para o cliente. O que fica guardado e aparece no painel continua sem rastreio: abrir aqui não conta. */
export function marcaHtml(m) {
  const b = base(); let n = 0; const l = [];
  let h = m.html.replace(/<a\b([^>]*?)\bhref\s*=\s*("([^"]*)"|'([^']*)')([^>]*)>([\s\S]{0,3000}?)<\/a>/gi, (t, a, _q, d, s, z, dentro) => {
    const u = solta((d ?? s).trim()); if (!/^https?:\/\/[^\s]+$/i.test(u) || u.startsWith(`${b}/`) || l.length >= 200) return t;
    if (TEXTO_LINK.test(dentro.replace(/<[^>]*>/g, ''))) return t; // texto que mostra um site e leva para outro parece golpe: esse fica direto
    l.push(u); n = l.length; return `<a${a}href="${b}/r/c/${m.id}.${n}.${assina(`clicou:${m.id}:${n}`)}"${z}>${dentro}</a>`;
  });
  tudoOuNada(() => l.forEach((u, i) => roda('INSERT OR IGNORE INTO links VALUES (?,?,?)', m.id, i + 1, u)));
  const px = `<img src="${b}/r/a/${m.id}.${assina(`abriu:${m.id}`)}.gif" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`;
  h = /<\/body>/i.test(h) ? h.replace(/<\/body>(?![\s\S]*<\/body>)/i, (x) => px + x) : h + px; return h;
}
const ROBO = /bot\b|crawl|spider|scan|barracuda|proofpoint|mimecast|symantec|trendmicro|headless|python|curl|wget|go-http|java\//i;
function registra(id, tipo, url, ua) {
  const m = um("SELECT id,contato_id,assunto,automacao_id,campanha_id FROM mensagens WHERE id=? AND direcao='saida'", id); if (!m) return;
  const saiu = um('SELECT min(saiu_em) t FROM entregas WHERE mensagem_id=?', id)?.t; const auto = ROBO.test(ua || '') || !saiu || Date.now() - Date.parse(saiu) < 4000 ? 1 : 0; // logo depois de sair é antivírus conferindo
  const u = um('SELECT count(*) n, max(em) ult FROM rastros WHERE mensagem_id=? AND tipo=? AND url=? AND automatico=?', id, tipo, url, auto); if (u.n >= 50 || (u.ult && Date.now() - Date.parse(u.ult) < 60e3)) return;
  const primeira = !auto && !um('SELECT 1 x FROM rastros WHERE mensagem_id=? AND tipo=? AND automatico=0', id, tipo); roda('INSERT INTO rastros (mensagem_id,tipo,url,automatico,em) VALUES (?,?,?,?,?)', id, tipo, url, auto, agora());
  if (auto || !m.contato_id || (!primeira && tipo === 'abriu')) return; if (primeira) anota(m.contato_id, tipo, tipo === 'abriu' ? `Provavelmente abriu: ${m.assunto}` : `Clicou em um link de: ${m.assunto}`);
  emite(tipo, { contato: pegaContato(m.contato_id), mensagem_id: id, url, assunto: m.assunto });
}
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
export function rotasRastro(app, ritmo, erro) {
  app.get('/r/a/:t', ritmo('abriu', 600, 60e3), (req, res) => { const m = /^(msg_[a-f0-9]{18})\.([\w-]{27})\.gif$/.exec(req.params.t); if (req.method === 'GET' && m && confere(`abriu:${m[1]}`, m[2])) try { registra(m[1], 'abriu', '', req.headers['user-agent']); } catch (e) { console.error('[rastro]', e.message); } res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, private' }).end(GIF); });
  // Só leva para um endereço que estava no e-mail: não serve de atalho para golpe.
  app.get('/r/c/:t', ritmo('clicou', 300, 60e3), (req, res) => { const m = /^(msg_[a-f0-9]{18})\.(\d{1,3})\.([\w-]{27})$/.exec(req.params.t); const l = m && confere(`clicou:${m[1]}:${m[2]}`, m[3]) && um('SELECT url FROM links WHERE mensagem_id=? AND n=?', m[1], Number(m[2])); if (!l) return erro(res); if (req.method === 'GET') try { registra(m[1], 'clicou', l.url, req.headers['user-agent']); } catch (e) { console.error('[rastro]', e.message); } res.set('Cache-Control', 'no-store').redirect(302, new URL(l.url).href); });
}
export const resumoRastro = (id) => { const r = um("SELECT sum(tipo='abriu') a, sum(tipo='clicou') c, min(em) p, max(em) u FROM rastros WHERE mensagem_id=? AND automatico=0", id); return { aberturas: r.a || 0, cliques: r.c || 0, abriu_em: r.p, ultimo_em: r.u, links: r.c ? todos("SELECT url, count(*) n FROM rastros WHERE mensagem_id=? AND tipo='clicou' AND automatico=0 GROUP BY url ORDER BY n DESC LIMIT 5", id) : [] }; };
