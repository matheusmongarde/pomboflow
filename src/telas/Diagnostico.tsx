import { useState } from 'react'; import { ArrowLeft, Check, X } from 'lucide-react'; import { num, plural, quando, useDados } from '../api'; import { Abas, Botao, Espera, Mais } from '../ui/base'; import { Pilula } from '../ui/Kit';
export const CAMINHO: Record<string, [string, string]> = { condicao: ['Sim', 'Não'], esperar: ['Aconteceu', 'O prazo acabou'], chamar: ['Deu certo', 'Deu errado'] };
export const demora = (ms: number) => { const m = ms / 60e3; return m < 1 ? 'menos de 1 min' : m < 90 ? `${Math.round(m)} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} dias`; };
const EST: Record<string, [string, any]> = { andando: ['No fluxo', 'info'], terminou: ['Terminou', 'ok'], erro: ['Erro', 'erro'], parou: ['Parou', 'neutro'] };
/** Cada regra, quanto era na hora e se passou. */
export const Porque = ({ d }: { d: any[] }) => (d?.length ? <ul className="porque">{d.map((r, i) => <li key={i} className={r.ok ? 'is-ok' : 'is-nao'}>{r.ok ? <Check size={15} aria-label="Passou" /> : <X size={15} aria-label="Não passou" />}<span>{r.pede}{r.era !== '' && <small> · era {r.era}</small>}</span></li>)}</ul> : null);
/** O que aconteceu dentro de um bloco: quantos, por onde, quanto tempo e quem. */
export function QuemPassou({ id, passo, n, abre }: { id: string; passo: any; n: any; abre: (e: string) => void }) {
  const { dados: l, erro, busca } = useDados<any[]>(`/automacoes/${id}/passo/${passo.id}`, 8000); const [f, setF] = useState(''); if (!l) return <Espera erro={erro} tenta={busca} />; const c = CAMINHO[passo.tipo]; const v = f ? l.filter((x) => (f === 'erro' ? x.estado === 'erro' && !x.saiu_em : x.r === f)) : l;
  return <div className="pilha"><div className="raiox is-p">{[[num(n?.passaram || 0), 'Chegaram'], ...(n?.estao ? [[num(n.estao), 'Estão aqui']] : []), ...(n?.tempo_ms != null ? [[demora(n.tempo_ms), 'Tempo no meio']] : []), ...(n?.erros ? [[num(n.erros), 'Com erro']] : [])].map(([a, b]) => <span key={b}><strong>{a}</strong>{b}</span>)}</div>
    {n?.motivos?.map((m: any) => <p key={m.t} className="nota is-alerta">{m.t}{m.n > 1 && ` (${plural(m.n, 'vez', 'vezes')})`}</p>)}
    {c && (n?.sim > 0 || n?.nao > 0) && <Abas rotulo="Caminho" valor={f} muda={setF} itens={[{ id: '', nome: 'Todos' }, { id: 'sim', nome: c[0], n: n.sim }, { id: 'nao', nome: c[1], n: n.nao }]} />}
    {v.length ? <ul className="lista">{v.map((x) => <li key={x.execucao_id} className="is-topo"><button type="button" className="linha" onClick={() => abre(x.execucao_id)}><strong>{x.contato}</strong><span className="solto">{x.t}</span><Porque d={x.d} /></button><span className="menor">{quando(x.chegou_em)}{x.saiu_em && <><br />ficou {demora(Date.parse(x.saiu_em) - Date.parse(x.chegou_em))}</>}</span></li>)}</ul> : <p className="fala">Ninguém passou por aqui ainda.</p>}</div>;
}
/** O caminho inteiro de uma pessoa, com o que veio de fora. */
export function Passagem({ id, volta }: { id: string; volta: () => void }) {
  const { dados: x, erro, busca } = useDados<any>(`/execucoes/${id}`); if (!x) return <Espera erro={erro} tenta={busca} />; const dados = Object.keys(x.dados || {}).length > 0;
  return <div className="pilha"><div className="fileira"><Botao tipo="liso" icone={ArrowLeft} aria-label="Voltar" onClick={volta} /><strong className="cresce">{x.contato}</strong><Pilula tom={EST[x.estado]?.[1]}>{EST[x.estado]?.[0]}</Pilula></div>
    <ol className="passagem">{x.registro.map((r: any, i: number) => <li key={i} className={r.r === 'nao' ? 'is-nao' : r.r === 'sim' ? 'is-ok' : ''}><small>{quando(r.em)}{r.passo && ` · ${r.passo}`}</small><span>{r.t}</span><Porque d={r.d} /></li>)}</ol>
    {x.escondido ? <p className="menor">Os dados recebidos só aparecem para quem é dono da conta, porque o fluxo usa um segredo.</p> : dados && <Mais titulo="Dados recebidos"><pre className="jc" tabIndex={0}>{JSON.stringify(x.dados, null, 2).slice(0, 20000)}</pre></Mais>}</div>;
}
