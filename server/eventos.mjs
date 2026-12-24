// Avisos internos: "chegou e-mail", "mudou de etapa". Automações e webhooks escutam daqui.
const ouvintes = [];
export const escuta = (fn) => ouvintes.push(fn);
export function emite(tipo, dados) { for (const fn of ouvintes) { try { fn(tipo, dados); } catch (e) { console.error(`[evento ${tipo}]`, e.message); } } }
