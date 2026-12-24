// Peças de formulário usadas nas telas de ajuste.
import { useEffect, useState } from 'react'; import { api, useDados } from '../api'; import { Botao, Chave, Espera, useFaz } from './base';
/** Carrega, edita e salva um pedaço dos ajustes. O botão só acende quando há o que salvar. */
export function useForm(url: string) { const { dados, erro, busca } = useDados(url); const [f, setF] = useState<any>(null); const [sujo, setSujo] = useState(false); const { faz, vez } = useFaz(); useEffect(() => { if (dados && !sujo) setF(dados); }, [dados]); const p = (d: any) => { setF((x: any) => ({ ...x, ...d })); setSujo(true); }; const salva = (ok: string, corpo: any = f) => faz(async () => { await api(url, 'PUT', corpo); setSujo(false); setF(await api(url)); }, ok); return { f, p, salva, vez, sujo, faz, busca, espera: <Espera erro={erro} tenta={busca} /> }; }
export const Salva = ({ x, ok }: { x: any; ok: string }) => <div className="fileira fim"><Botao tipo="forte" disabled={x.vez || !x.sujo} onClick={() => x.salva(ok)}>{x.sujo ? 'Salvar' : 'Salvo'}</Botao></div>;
export const Liga = ({ v, muda, nome, sub }: { v: boolean; muda: (v: boolean) => void; nome: string; sub?: string }) => <label className="liga"><span className="linha"><strong>{nome}</strong>{sub && <span className="solto">{sub}</span>}</span><Chave rotulo={nome} ligada={v} muda={muda} /></label>;
export const horas = (de: number, n = 24) => Array.from({ length: n }, (_, h) => <option key={h + de} value={h + de}>{h + de}h</option>);
export const SEM = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
