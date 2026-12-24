// Uma ligação aberta por conta: o provedor avisa na hora em que o e-mail chega (IMAP IDLE). A leitura de minuto em minuto continua por baixo, para quando a ligação cai.
import { um } from './db.mjs'; import { clienteImap, listaConexoes } from './conexoes.mjs'; import { leCaixa } from './entrada.mjs';
const vigias = new Map(); const MENOR = 5e3; const MAIOR = 5 * 60e3; let ligado = true; let proxima = 0;
function vigia(id, chave) {
  const v = { chave, vivo: true, cli: null, t: null, le: null, espera: MENOR, voltou: false, atento: false };
  const conta = () => listaConexoes().find((c) => c.id === id); const le = () => { clearTimeout(v.le); v.le = setTimeout(() => { const c = conta(); if (v.vivo && c) leCaixa(c).catch((e) => console.error('[vigia]', e.message)); }, 120); };
  const liga = async () => {
    const c = conta(); if (!v.vivo || !c) return; const desde = Date.now(); let cli;
    try {
      cli = v.cli = clienteImap(c, { socketTimeout: 120e3, maxIdleTime: 9 * 60e3 }); const caiu = new Promise((r) => cli.once('close', r)); await cli.connect(); await cli.mailboxOpen('INBOX', { readOnly: true });
      cli.on('exists', (x) => { if (x.count > x.prevCount) le(); }); v.atento = true; if (v.voltou) le(); // o que chegou enquanto estava fora
      cli.idle().catch(() => {}); await caiu;
    } catch (e) { if (e?.authenticationFailed) v.espera = MAIOR; } // senha errada: insistir pode bloquear a conta no provedor
    v.atento = false; v.voltou = true; try { cli?.close(); } catch { /* já caiu */ } if (!v.vivo) return; if (Date.now() - desde > 60e3) v.espera = MENOR; v.t = setTimeout(liga, v.espera); v.t.unref(); v.espera = Math.min(MAIOR, v.espera * 2);
  };
  v.para = () => { v.vivo = false; clearTimeout(v.t); clearTimeout(v.le); try { v.cli?.close(); } catch { /* já caiu */ } }; liga(); return v;
}
/** Passa de tempos em tempos: liga quem falta, troca quem mudou de senha ou endereço, solta quem saiu. */
export function cuidaVigias(agora = false) {
  if (!ligado || (!agora && Date.now() < proxima)) return; proxima = Date.now() + 3e3; const quer = new Map(listaConexoes().filter((c) => c.ativa && c.tipo === 'smtp' && c.config.imap).map((c) => { const l = um('SELECT config,segredo FROM conexoes WHERE id=?', c.id); return [c.id, `${l?.config}|${l?.segredo}`]; }));
  for (const [id, v] of vigias) if (quer.get(id) !== v.chave) { v.para(); vigias.delete(id); } for (const [id, k] of quer) if (!vigias.has(id)) vigias.set(id, vigia(id, k));
}
export const atento = (id) => Boolean(vigias.get(id)?.atento);
export const comecaVigias = () => { ligado = true; proxima = 0; }; export const paraVigias = () => { ligado = false; for (const v of vigias.values()) v.para(); vigias.clear(); };
