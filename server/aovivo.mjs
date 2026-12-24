// Empurra para a tela que algo mudou. Vai só o aviso, nunca o conteúdo do e-mail: a tela busca o que precisa pelo caminho de sempre.
import { escuta } from './eventos.mjs'; import { Falha } from './db.mjs';
const abertos = new Set(); const NOSSOS = new Set(['caixa_mudou', 'entrega_mudou', 'email_criado']); let junta = null; let tipos = new Set(); let conversas = new Set();
escuta((tipo, d) => { // um disparo muda mil entregas por minuto: junta tudo num aviso só
  if (!NOSSOS.has(tipo) || !abertos.size) return; tipos.add(tipo); if (d?.conversa_id && conversas.size < 20) conversas.add(d.conversa_id); if (junta) return;
  junta = setTimeout(() => { const t = `data: ${JSON.stringify({ tipos: [...tipos], conversas: [...conversas] })}\n\n`; junta = null; tipos = new Set(); conversas = new Set(); for (const a of abertos) a.res.write(t); }, 150); junta.unref();
});
/** `vale` confere de novo a sessão: quem saiu ou foi removido para de ouvir. */
export const rotaAoVivo = (vale) => (req, res) => {
  const meus = [...abertos].filter((a) => a.quem === req.usuario.id); if (meus.length >= 12) meus[0].fecha(); if (abertos.size >= 300) throw new Falha('Muitas telas abertas ao mesmo tempo.', 503);
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' }); res.flushHeaders(); res.write('retry: 3000\n\n');
  const a = { res, quem: req.usuario.id, fecha: () => { clearInterval(t); abertos.delete(a); res.end(); } }; const t = setInterval(() => { if (!vale(req)) return a.fecha(); res.write(': oi\n\n'); }, 20e3); t.unref(); abertos.add(a); res.on('close', a.fecha); res.on('error', a.fecha);
};
export const calaTodos = () => { clearTimeout(junta); junta = null; for (const a of [...abertos]) a.fecha(); };
