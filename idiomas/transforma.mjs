// Acha os textos da tela no código e troca por chamadas de tradução na hora de montar. O código continua em português.
// Só entra no pacote o que está no dicionário: classe de CSS, rota e texto de cliente nunca passam por aqui.
import ts from 'typescript';
const LETRA = /\p{L}{2}/u; const humano = (t) => LETRA.test(t) && (/\p{L}[,.:;!?)”"]* +[\p{L}\d{“(]/u.test(t) || /[áàâãéêíóôõúç]/i.test(t) || /^\p{Lu}\p{Ll}/u.test(t.trim()));
const FORA_ATR = new Set(['className', 'style', 'href', 'src', 'key', 'type', 'id', 'role', 'tipo', 'tom', 'icone', 'cor', 'autoComplete', 'inputMode', 'accept', 'viewBox', 'd', 'rel', 'target', 'name', 'htmlFor', 'fill', 'stroke', 'transform', 'points']);
const FORA_CHAMA = /^(L|api|useDados|useForm|usePrevia|vai|addEventListener|removeEventListener|require|matchMedia|querySelector|querySelectorAll|getItem|setItem|removeItem|includes|startsWith|endsWith|indexOf|split|closest|matches|getAttribute|setAttribute|test|execCommand|createElement|DateTimeFormat|toLocaleString|NumberFormat|RegExp|Event|CustomEvent|Set|join|useFaixa|lembra|has|get|toLocaleDateString|prepare|um|todos|roda|exec|temColuna|emite|escuta)$/;
const VISTO = new Set(['sub', 'rotulo', 'titulo', 'placeholder', 'aria-label', 'nome', 'dica', 'texto', 'title', 'certeza', 'legenda']);
/** Palavra solta em minúscula ("nenhum") só é texto quando vai direto para a tela. */
const naTela = (n) => { let p = n.parent; while (p && (ts.isConditionalExpression(p) || ts.isParenthesizedExpression(p) || ts.isTemplateSpan(p) || ts.isTemplateExpression(p) || (ts.isBinaryExpression(p) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind)))) p = p.parent; if (!p || !ts.isJsxExpression(p)) return false; return ts.isJsxAttribute(p.parent) ? VISTO.has(p.parent.name.getText()) : true; };
/** Espaço em JSX: quebra de linha some, como o React faz. */
const limpaJsx = (t) => { const l = t.split(/\r?\n/); return l.map((x, i) => { let y = x.replace(/\t/g, ' '); if (i) y = y.trimStart(); if (i < l.length - 1) y = y.trimEnd(); return y; }).filter(Boolean).join(' '); };
const ESC = { nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }; const solta = (t) => t.replace(/&(\w+);/g, (x, n) => ESC[n] ?? x);
/** `tem(chave)` decide se troca. Devolve o código novo e todas as chaves encontradas. */
export function transforma(codigo, arquivo, tem = () => true) {
  const f = ts.createSourceFile(arquivo, codigo, ts.ScriptTarget.Latest, true, /x$/.test(arquivo) ? ts.ScriptKind.TSX : ts.ScriptKind.TS); const chaves = []; let usou = false;
  const troca = (n, novo) => ({ de: n.getStart(f), ate: n.getEnd(), novo }); const filhos = (n) => { const l = []; ts.forEachChild(n, (c) => { l.push(...anda(c)); }); return l; };
  const aplica = (de, ate, l) => { let r = ''; let p = de; for (const x of l.sort((a, b) => a.de - b.de)) { r += codigo.slice(p, x.de) + x.novo; p = x.ate; } return r + codigo.slice(p, ate); };
  const texto = (n) => aplica(n.getStart(f), n.getEnd(), anda(n)); const quer = (k) => { chaves.push(k); if (!tem(k)) return false; usou = true; return true; };
  function anda(n) {
    if (ts.isImportDeclaration(n) || ts.isTypeNode(n) || ts.isExportDeclaration(n) || n.kind === ts.SyntaxKind.RegularExpressionLiteral) return [];
    if (ts.isJsxAttribute(n)) return FORA_ATR.has(n.name.getText(f)) || /^data-/.test(n.name.getText(f)) ? (n.initializer && ts.isJsxExpression(n.initializer) ? filhos(n.initializer).filter(() => false) : []) : n.initializer && ts.isStringLiteral(n.initializer) ? (() => { const k = solta(n.initializer.text); return humano(k) && quer(k) ? [troca(n.initializer, `{_t(${JSON.stringify(k)})}`)] : []; })() : filhos(n);
    if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
      const c = n.children.filter((x) => !(ts.isJsxText(x) && !limpaJsx(x.text)) && !(ts.isJsxExpression(x) && !x.expression)); let k = ''; const v = [];
      for (const x of c) if (ts.isJsxText(x)) k += solta(limpaJsx(x.text)); else { k += `{${v.length}}`; v.push(x); }
      const abre = ts.isJsxElement(n) ? anda(n.openingElement) : []; const temTexto = c.some((x) => ts.isJsxText(x) && LETRA.test(x.text));
      if (temTexto) { const g = k.trim(); if (quer(g)) { const antes = k.slice(0, k.indexOf(g)); const depois = k.slice(k.indexOf(g) + g.length); const vals = v.map((x) => (ts.isJsxExpression(x) ? (x.dotDotDotToken ? 'null' : `(${texto(x.expression)})`) : texto(x))); const ini = n.children[0].getFullStart(); const fim = n.children[n.children.length - 1].getEnd(); return [...abre, { de: ini, ate: fim, novo: `{_j(${JSON.stringify(g)},[${vals.join(',')}],${JSON.stringify(antes)},${JSON.stringify(depois)})}` }]; } }
      return [...abre, ...n.children.flatMap(anda)];
    }
    if (ts.isBinaryExpression(n) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.InKeyword].includes(n.operatorToken.kind)) return [n.left, n.right].filter((x) => !ts.isStringLiteral(x)).flatMap(anda);
    if (ts.isCaseClause(n)) return n.statements.flatMap(anda);
    if (ts.isElementAccessExpression(n)) return [...anda(n.expression), ...(ts.isStringLiteral(n.argumentExpression) ? [] : anda(n.argumentExpression))];
    if (ts.isPropertyAssignment(n)) return [...(ts.isComputedPropertyName(n.name) ? anda(n.name) : []), ...(ts.isStringLiteral(n.initializer) && FORA_ATR.has(n.name.getText(f)) ? [] : anda(n.initializer))];
    if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
      const e = n.expression; const nome = ts.isPropertyAccessExpression(e) ? e.name.text : e.getText(f); const fora = FORA_CHAMA.test(nome); const pl = nome === 'plural';
      return [...anda(e), ...(n.arguments || []).flatMap((a) => (ts.isStringLiteral(a) && pl ? (quer(a.text) ? [troca(a, `_t(${JSON.stringify(a.text)})`)] : []) : fora && (ts.isStringLiteralLike(a) || ts.isTemplateExpression(a)) ? [] : anda(a)))];
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) { if (ts.isTaggedTemplateExpression(n.parent)) return []; const k = n.text.trim(); return (humano(k) || /^\d+ \p{Ll}{3,}$/u.test(k) || (/^\p{Ll}[\p{L} ]{2,}$/u.test(k) && naTela(n))) && quer(k) ? [troca(n, n.text === k ? `_t(${JSON.stringify(k)})` : `(${JSON.stringify(n.text.slice(0, n.text.indexOf(k)))}+_t(${JSON.stringify(k)})+${JSON.stringify(n.text.slice(n.text.indexOf(k) + k.length))})`)] : []; }
    if (ts.isTemplateExpression(n)) {
      let k = n.head.text; n.templateSpans.forEach((x, i) => { k += `{${i}}${x.literal.text}`; }); const g = k.trim(); const so = n.head.text + n.templateSpans.map((x) => x.literal.text).join('#');
      if (humano(so) || /\p{L}{3,}/u.test(so.replace(/[\w-]*[/=:#.?&-][\w-]*/g, ''))) { if (quer(g)) { const a = k.slice(0, k.indexOf(g)); const d = k.slice(k.indexOf(g) + g.length); return [troca(n, `_t(${JSON.stringify(g)},[${n.templateSpans.map((x) => `(${texto(x.expression)})`).join(',')}],${JSON.stringify(a)},${JSON.stringify(d)})`)]; } }
      return n.templateSpans.flatMap((x) => anda(x.expression));
    }
    return filhos(n);
  }
  const l = f.statements.flatMap(anda); const novo = aplica(0, codigo.length, l); return { codigo: usou ? `import{_t,_j}from'/src/idioma';${novo}` : codigo, chaves: [...new Set(chaves)] };
}
