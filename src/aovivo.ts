// O servidor avisa que algo mudou e as telas abertas se atualizam. Só uma aba segura a ligação e repassa às outras: o navegador limita quantas podem existir.
const conta = (d: any) => dispatchEvent(new CustomEvent('vivo', { detail: d })); const NOME = 'pomboflow-ao-vivo';
export function comecaAoVivo() {
  let fim = false; let solta = () => {}; let es: EventSource | null = null; let t: any = 0; const canal = 'BroadcastChannel' in window ? new BroadcastChannel(NOME) : null; const passa = (d: any) => { conta(d); canal?.postMessage(d); }; if (canal) canal.onmessage = (e) => conta(e.data);
  const abre = () => { if (fim) return; let caiu = false; es = new EventSource('/api/ao-vivo'); es.onmessage = (e) => { try { passa(JSON.parse(e.data)); } catch { /* aviso quebrado */ } }; es.onopen = () => { if (caiu) passa({ tipos: ['voltou'], conversas: [] }); caiu = false; }; es.onerror = () => { caiu = true; if (es?.readyState === EventSource.CLOSED) { clearTimeout(t); t = setTimeout(abre, 8000); } }; };
  const ac = new AbortController(); if (navigator.locks) navigator.locks.request(NOME, { signal: ac.signal }, () => new Promise<void>((r) => { if (fim) return r(); solta = r; abre(); })).catch(() => {}); else abre();
  return () => { fim = true; clearTimeout(t); es?.close(); canal?.close(); solta(); ac.abort(); };
}
