import { Braces, Plus, X } from 'lucide-react'; import { Abas, Botao } from './base';
type Uma = { campo: string; op: string; valor: string }; export type Filtro = { juncao: 'todas' | 'alguma'; regras: (Uma | Filtro)[] };
type Campo = { id: string; nome: string; tipo: string; grupo?: string; ops?: Record<string, string>; livre?: boolean; dica?: string; opcoes?: { valor: string; nome: string }[] };
type Cat = { campos: Campo[]; grupos?: Record<string, string>; operadores: Record<string, string>; operadores_por_tipo: Record<string, string[]> };
const semValor = (op: string) => op === 'vazio' || op === 'preenchido'; const VAZIO: Filtro = { juncao: 'todas', regras: [] }; const ehGrupo = (r: any): r is Filtro => Array.isArray(r?.regras);
const opNome = (cat: Cat, c: Campo | undefined, op: string) => c?.ops?.[op] || cat.operadores[op] || '';
/** "Valor em reais é maior que 5000 e (Etiqueta contém vip ou Etapa do funil é Proposta)" */
export function frase(cat: Cat, f?: Filtro): string {
  if (!f?.regras?.length) return '';
  return f.regras.map((r) => { if (ehGrupo(r)) return `(${frase(cat, r)})`; const c = cat.campos.find((x) => x.id === r.campo); const v = c?.opcoes?.find((o) => o.valor === r.valor)?.nome || r.valor; return `${c?.nome || r.campo.replace('dados.', '')} ${opNome(cat, c, r.op)}${semValor(r.op) ? '' : ` ${v || '?'}`}`; }).join(f.juncao === 'alguma' ? ' ou ' : ' e ');
}
/** Qualquer regra de negócio montada sem código. Com `dados`, também olha o que chegou no fluxo. Um grupo é uma regra feita de regras. */
export function Regras({ cat, filtro, muda, dados, fundo = 1 }: { cat: Cat; filtro?: Filtro; muda: (f: Filtro) => void; dados?: boolean; fundo?: number }) {
  const f = filtro?.regras ? filtro : VAZIO; const troca = (i: number, r: any) => muda({ ...f, regras: f.regras.map((x, k) => (k === i ? r : x)) }); const tira = (i: number) => muda({ ...f, regras: f.regras.filter((_, k) => k !== i) });
  const nova = (): Uma => { const c = cat.campos.find((x) => x.id === 'valor') || cat.campos[0]; return { campo: c.id, op: cat.operadores_por_tipo[c.tipo][0], valor: '' }; };
  return <div className="regras">
    {f.regras.length > 1 && <Abas rotulo="Como juntar as regras" valor={f.juncao} muda={(j) => muda({ ...f, juncao: j })} itens={[{ id: 'todas', nome: 'Todas valem' }, { id: 'alguma', nome: 'Basta uma' }]} />}
    {f.regras.map((r, i) => (ehGrupo(r)
      ? <div key={i} className="regra is-grupo"><div className="fileira"><strong className="cresce">Grupo</strong><Botao tipo="liso" icone={X} aria-label={`Tirar o grupo ${i + 1}`} onClick={() => tira(i)} /></div><Regras cat={cat} dados={dados} fundo={fundo + 1} filtro={r} muda={(g) => troca(i, g)} /></div>
      : <Regra key={i} i={i} r={r} cat={cat} dados={dados} poe={(d) => troca(i, { ...r, ...d })} tira={() => tira(i)} />))}
    <div className="fileira"><Botao pequeno icone={Plus} onClick={() => muda({ ...f, regras: [...f.regras, nova()] })}>Regra</Botao>{fundo < 3 && f.regras.length > 0 && <Botao pequeno tipo="liso" icone={Braces} onClick={() => muda({ ...f, regras: [...f.regras, { juncao: f.juncao === 'todas' ? 'alguma' : 'todas', regras: [nova(), nova()] }] })}>Grupo</Botao>}</div></div>;
}
function Regra({ i, r, cat, dados, poe, tira }: { i: number; r: Uma; cat: Cat; dados?: boolean; poe: (d: Partial<Uma>) => void; tira: () => void }) {
  const c = cat.campos.find((x) => x.id === r.campo); const dado = !c; const ops = cat.operadores_por_tipo[c?.tipo || 'dado'] || []; const muitas = c?.id === 'tag'; const grupos = Object.entries(cat.grupos || { '': 'Cliente' });
  const mudaCampo = (v: string) => { const n = cat.campos.find((x) => x.id === v); poe({ campo: v === 'dados.' ? 'dados.entrada.' : v, op: cat.operadores_por_tipo[n?.tipo || 'dado'][0], valor: '' }); };
  return <div className="regra">
    <select className="ent" aria-label={`Regra ${i + 1}: campo`} value={dado ? 'dados.' : r.campo} onChange={(e) => mudaCampo(e.target.value)}>{grupos.map(([g, n]) => <optgroup key={g} label={n}>{cat.campos.filter((x) => (x.grupo || '') === g).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</optgroup>)}{dados && <optgroup label="Outros sistemas"><option value="dados.">Dado que chegou no fluxo</option></optgroup>}</select>
    <Botao tipo="liso" icone={X} aria-label={`Tirar a regra ${i + 1}`} onClick={tira} />
    {dado && <input className="ent is-todo" aria-label={`Regra ${i + 1}: nome do dado`} placeholder="dados.entrada.plano" value={r.campo} onChange={(e) => poe({ campo: e.target.value.startsWith('dados.') ? e.target.value : `dados.${e.target.value.replace(/^dados\.?/, '')}` })} />}
    <div className="regra-v"><select className="ent" aria-label={`Regra ${i + 1}: comparação`} value={r.op} onChange={(e) => poe({ op: e.target.value })}>{ops.map((o) => <option key={o} value={o}>{opNome(cat, c, o)}</option>)}</select>
      {!semValor(r.op) && (c?.opcoes && !muitas
        ? <select className="ent" aria-label={`Regra ${i + 1}: valor`} value={r.valor} onChange={(e) => poe({ valor: e.target.value })}><option value="">Escolha</option>{c.opcoes.map((o) => <option key={o.valor} value={o.valor}>{o.nome}</option>)}</select>
        : <><input className="ent" aria-label={`Regra ${i + 1}: valor`} placeholder={c?.dica} inputMode={c?.tipo === 'numero' ? 'decimal' : undefined} list={muitas ? 'op-tags' : undefined} value={r.valor} onChange={(e) => poe({ valor: e.target.value })} />{muitas && <datalist id="op-tags">{c!.opcoes!.map((o) => <option key={o.valor} value={o.valor} />)}</datalist>}</>)}</div></div>;
}
