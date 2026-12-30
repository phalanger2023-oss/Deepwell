/**
 * Écriture rapide des formules : on tape comme sur papier (a/b, x^2, sqrt(x), alpha, <=, ->…) et on obtient du LaTeX.
 * Module sans accès au navigateur : le même code sert à l'écran, à l'export Markdown et aux tests.
 * Le LaTeX déjà écrit (\frac{a}{b}, \text{…}, \begin{…}) reste intact : on peut mélanger les deux.
 */

const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega'.split(' ');
const GREEK_CAP = 'Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'.split(' ');
const FUNCS = 'sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth ln log exp min max sup det dim ker gcd lcm arg Pr lim limsup liminf'.split(' ');

/** Mots tapés → commande LaTeX. */
const WORDS = {
  varepsilon: '\\varepsilon', vartheta: '\\vartheta', varphi: '\\varphi', varrho: '\\varrho', varsigma: '\\varsigma',
  inf: '\\infty', oo: '\\infty', infty: '\\infty', sum: '\\sum', prod: '\\prod', int: '\\int', iint: '\\iint', iiint: '\\iiint', oint: '\\oint',
  partial: '\\partial', del: '\\partial', nabla: '\\nabla', forall: '\\forall', exists: '\\exists', nexists: '\\nexists',
  times: '\\times', cdot: '\\cdot', div: '\\div', pm: '\\pm', mp: '\\mp', circ: '\\circ', star: '\\star', oplus: '\\oplus', otimes: '\\otimes',
  neq: '\\neq', leq: '\\leq', geq: '\\geq', approx: '\\approx', equiv: '\\equiv', sim: '\\sim', simeq: '\\simeq', propto: '\\propto', cong: '\\cong',
  perp: '\\perp', parallel: '\\parallel', angle: '\\angle', triangle: '\\triangle', ldots: '\\ldots', cdots: '\\cdots', vdots: '\\vdots', ddots: '\\ddots',
  therefore: '\\therefore', because: '\\because', hbar: '\\hbar', ell: '\\ell', Re: '\\Re', Im: '\\Im', aleph: '\\aleph',
  subset: '\\subset', subseteq: '\\subseteq', supset: '\\supset', supseteq: '\\supseteq', cup: '\\cup', cap: '\\cap', notin: '\\notin',
  emptyset: '\\varnothing', setminus: '\\setminus', land: '\\land', lor: '\\lor', lnot: '\\lnot', neg: '\\neg',
  implies: '\\Rightarrow', iff: '\\Leftrightarrow', mapsto: '\\mapsto', quad: '\\quad', qquad: '\\qquad',
  RR: '\\mathbb{R}', NN: '\\mathbb{N}', ZZ: '\\mathbb{Z}', QQ: '\\mathbb{Q}', CC: '\\mathbb{C}', PP: '\\mathbb{P}',
  deg: '^\\circ', mod: '\\bmod', dd: '\\mathrm{d}',
};
for (const g of GREEK) WORDS[g] = '\\' + g;
for (const g of GREEK_CAP) WORDS[g] = '\\' + g;
for (const f of FUNCS) WORDS[f] = '\\' + f;
/** `in` seul n'est converti qu'entre deux espaces (c'est aussi un mot courant). */
const WORD_RE = /(?<![\\A-Za-z\u0001])([A-Za-z]{2,})(?![A-Za-z])/g;

/** Opérateurs à plusieurs signes, du plus long au plus court. */
const OPS = [
  ['<=>', '\\Leftrightarrow '], ['<->', '\\leftrightarrow '], ['|->', '\\mapsto '], ['==>', '\\Longrightarrow '], ['->', '\\to '], ['=>', '\\Rightarrow '], ['<=', '\\leq '], ['>=', '\\geq '],
  ['!=', '\\neq '], ['+-', '\\pm '], ['-+', '\\mp '], ['~=', '\\approx '], ['~~', '\\approx '], ['<<', '\\ll '], ['>>', '\\gg '], ['...', '\\ldots '], ['=/=', '\\neq '],
];
const UNICODE = { '²': '^2', '³': '^3', '°': '^\\circ ', '√': ' sqrt', '≤': '\\leq ', '≥': '\\geq ', '≠': '\\neq ', '≈': '\\approx ', '±': '\\pm ', '∞': '\\infty ', '×': '\\times ', '÷': '\\div ', '·': '\\cdot ', '→': '\\to ', '⇒': '\\Rightarrow ', '⇔': '\\Leftrightarrow ', '∈': '\\in ', '∉': '\\notin ', '∑': '\\sum ', '∫': '\\int ', '∂': '\\partial ', '∅': '\\varnothing ', '−': '-', '∩': '\\cap ', '∪': '\\cup ', '⊂': '\\subset ', '∀': '\\forall ', '∃': '\\exists ' };
/** Fonctions écrites avec des parenthèses : nom(argument) → commande à un argument. */
const WRAP = { vec: 'vec', hat: 'hat', bar: 'bar', dot: 'dot', ddot: 'ddot', tilde: 'tilde', overline: 'overline', underline: 'underline', bb: 'mathbb', cal: 'mathcal', bf: 'mathbf', text: 'text', rm: 'mathrm', overrightarrow: 'overrightarrow', widehat: 'widehat' };
const FN_CALLS = new Set(FUNCS);
/** Nom suivi de parenthèses qui forme un appel (f(x), P(B), sin(x)) et non un produit (x(a+b)). */
const isCall = (n) => FN_CALLS.has(n) || /^[A-Zfghuvw]$/.test(n);

const PH = (n) => `\u0001${n}\u0002`;
const PH_RE = /\u0001(\d+)\u0002/g;
const OPEN = { '(': ')', '[': ']', '{': '}' };

/** Indice de la parenthèse fermante qui correspond à l'ouvrante en `i` (ou -1). */
function closeOf(s, i) {
  const open = s[i], close = OPEN[open]; let d = 0;
  for (let k = i; k < s.length; k++) { if (s[k] === open) d++; else if (s[k] === close && --d === 0) return k; }
  return -1;
}
/** Indice de l'ouvrante qui correspond à la fermante en `i` (ou -1). */
function openOf(s, i) {
  const close = s[i], open = Object.keys(OPEN).find((k) => OPEN[k] === close); let d = 0;
  for (let k = i; k >= 0; k--) { if (s[k] === close) d++; else if (s[k] === open && --d === 0) return k; }
  return -1;
}
/** Découpe `s` sur `sep` aux niveaux de parenthèses 0. */
function splitTop(s, sep) {
  const out = []; let d = 0, cur = '';
  for (const ch of s) {
    if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d--;
    if (ch === sep && d === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out;
}

const SCRIPT = '(?:[_^](?:\\u0001\\d+\\u0002|-?[A-Za-z0-9.]+|\\([^()]*\\)|\\{[^{}]*\\}))*';
const LEFT_ATOM = new RegExp(`(?:\\u0001\\d+\\u0002|\\\\[A-Za-z]+|[A-Za-z0-9.']+!?)${SCRIPT}$`);
const RIGHT_ATOM = new RegExp(`^-?(?:\\u0001\\d+\\u0002|\\\\[A-Za-z]+(?:\\{[^{}]*\\})?|[A-Za-z0-9.']+!?)${SCRIPT}`);

/** Cherche le premier « / » à transformer en fraction. Renvoie { start, end, num, den } ou null. */
function findFraction(s) {
  for (let p = 0; p < s.length; p++) {
    if (s[p] !== '/') continue;
    // opérande de gauche
    let i = p; while (i > 0 && s[i - 1] === ' ') i--;
    let ls, num;
    if (i > 0 && (s[i - 1] === ')' || s[i - 1] === '}' || s[i - 1] === ']')) {
      const o = s[i - 1] === ']' ? -1 : openOf(s, i - 1);
      if (o < 0) continue;
      const inner = s.slice(o + 1, i - 1); ls = o; num = inner;
      const name = /([A-Za-z]+)$/.exec(s.slice(0, o))?.[1];
      if (s[i - 1] === ')' && name && isCall(name)) { ls = o - name.length; num = s.slice(ls, i); }
    } else {
      const m = LEFT_ATOM.exec(s.slice(0, i)); if (!m) continue;
      ls = m.index; num = m[0];
    }
    // opérande de droite
    let j = p + 1; while (j < s.length && s[j] === ' ') j++;
    let re, den;
    if (s[j] === '(' || s[j] === '{') {
      const c = closeOf(s, j); if (c < 0) continue;
      den = s.slice(j + 1, c); re = c + 1;
    } else {
      const m = RIGHT_ATOM.exec(s.slice(j)); if (!m) continue;
      den = m[0]; re = j + den.length;
      const name = /^[A-Za-z]+$/.exec(den)?.[0];
      if (name && isCall(name) && s[re] === '(') { const c = closeOf(s, re); if (c > 0) { den = s.slice(j, c + 1); re = c + 1; } }
    }
    if (!num.trim() || !den.trim()) continue;
    return { start: ls, end: re, num, den };
  }
  return null;
}


/** Une ligne d'équations alignées : le signe « = » (ou < > ≤ ≥ ≠…) de plus haut niveau reçoit l'alignement. Une ligne qui commence par « = » continue la précédente. */
function alignRow(r, store) {
  let depth = 0;
  for (let i = 0; i < r.length; i++) {
    const c = r[i];
    if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
    else if (!depth && (c === '=' || c === '<' || c === '>') && r[i - 1] !== '<' && r[i - 1] !== '-' && r[i - 1] !== '=' && r[i - 1] !== '/') {
      // début de l'opérateur : on remonte d'un caractère pour « <= », « >= », « != »
      let a = i; if (c === '=' && (r[i - 1] === '!' || r[i - 1] === '>' )) a = i - 1;
      if (c === '=' && r[i + 1] === '>') continue;   // « => » est une flèche, pas une relation
      return `${conv(r.slice(0, a), store)} &${conv(r.slice(a), store)}`;
    }
  }
  return `& ${conv(r, store)}`;
}

function conv(src, store) {
  const keep = (tex) => { store.push(tex); return PH(store.length - 1); };
  let s = String(src ?? '');
  // 1. à protéger : texte entre guillemets, \text{…} et autres arguments qui ne sont pas des maths
  s = s.replace(/(\s?)"([^"]*)"(\s?)/g, (_, a, t, b) => keep(`${a ? '\\;' : ''}\\text{${t.replace(/[{}\\]/g, '')}}${b ? '\\;' : ''}`));
  s = s.replace(/\\(?:text|textbf|textit|mathrm|mathbf|operatorname|mbox|begin|end|label|tag)\s*\{[^{}]*\}/g, (m) => keep(m));
  s = s.replace(/\/\//g, () => keep('/'));
  s = s.replace(/(?<!\\)%/g, () => keep('\\%'));
  for (const [k, v] of Object.entries(UNICODE)) if (s.includes(k)) s = s.split(k).join(v);
  // 2. matrices et systèmes : mat(1,2;3,4), cases(x, x>0; -x, x<0)
  for (let guard = 0; guard < 40; guard++) {
    const m = /(?<![\\A-Za-z\u0001])(mat|pmat|bmat|vmat|Vmat|cases|align|binom|frac|abs|norm|ceil|floor)\(/.exec(s); if (!m) break;
    const op = m.index + m[0].length - 1, cl = closeOf(s, op); if (cl < 0) break;
    const inner = s.slice(op + 1, cl), name = m[1];
    let out;
    if (name === 'cases') out = `\\begin{cases} ${splitTop(inner, ';').map((r) => splitTop(r, ',').map((c) => conv(c.trim(), store)).join(' & ')).join(' \\\\ ')} \\end{cases}`;
    else if (/mat$/.test(name)) { const env = { mat: 'pmatrix', pmat: 'pmatrix', bmat: 'bmatrix', vmat: 'vmatrix', Vmat: 'Vmatrix' }[name]; out = `\\begin{${env}} ${splitTop(inner, ';').map((r) => splitTop(r, ',').map((c) => conv(c.trim(), store)).join(' & ')).join(' \\\\ ')} \\end{${env}}`; }
    else if (name === 'binom' || name === 'frac') { const [a, b = ''] = splitTop(inner, ','); out = `\\${name}{${conv(a, store)}}{${conv(b, store)}}`; }
    else if (name === 'align') out = `\\begin{aligned} ${splitTop(inner, ';').map((r) => alignRow(r.trim(), store)).join(' \\\\ ')} \\end{aligned}`;
    else if (name === 'abs') out = `\\left|${conv(inner, store)}\\right|`;
    else if (name === 'norm') out = `\\left\\lVert ${conv(inner, store)}\\right\\rVert`;
    else if (name === 'ceil') out = `\\left\\lceil ${conv(inner, store)}\\right\\rceil`;
    else out = `\\left\\lfloor ${conv(inner, store)}\\right\\rfloor`;
    s = s.slice(0, m.index) + keep(out) + s.slice(cl + 1);
  }
  // 3. racines et accents : sqrt(x), sqrt[3](x), sqrt x, vec(v), hat(x)…
  for (let guard = 0; guard < 40; guard++) {
    const m = /(?<![\\A-Za-z\u0001])(sqrt|rac|root)(?:\[([^\]]*)\])?\(/.exec(s); if (!m) break;
    const op = m.index + m[0].length - 1, cl = closeOf(s, op); if (cl < 0) break;
    const n = m[2] ? `[${conv(m[2], store)}]` : '';
    s = s.slice(0, m.index) + keep(`\\sqrt${n}{${conv(s.slice(op + 1, cl), store)}}`) + s.slice(cl + 1);
  }
  s = s.replace(/(?<![\\A-Za-z\u0001])(?:sqrt|rac)\s*(-?[A-Za-z0-9.]+|\u0001\d+\u0002)/g, (_, t) => keep(`\\sqrt{${conv(t, store)}}`));
  const wrapRe = new RegExp(`(?<![\\\\A-Za-z\\u0001])(${Object.keys(WRAP).join('|')})\\(`);
  for (let guard = 0; guard < 40; guard++) {
    const m = wrapRe.exec(s); if (!m) break;
    const op = m.index + m[0].length - 1, cl = closeOf(s, op); if (cl < 0) break;
    const inner = s.slice(op + 1, cl);
    s = s.slice(0, m.index) + keep(`\\${WRAP[m[1]]}{${m[1] === 'text' ? inner.replace(/[{}\\]/g, '') : conv(inner, store)}}`) + s.slice(cl + 1);
  }
  // 4. fractions : a/b, (a+b)/(c+d), x^2/3, sin(x)/x…  (de gauche à droite ; chaque fraction devient un bloc)
  for (let guard = 0; guard < 80; guard++) {
    const f = findFraction(s); if (!f) break;
    const part = (t) => (/^\u0001\d+\u0002$/.test(t.trim()) ? t.trim() : conv(t.trim(), store));
    s = s.slice(0, f.start) + keep(`\\frac{${part(f.num)}}{${part(f.den)}}`) + s.slice(f.end);
  }
  // 5. exposants et indices : x^(n+1) → x^{n+1}, x^10 → x^{10}, e^-x → e^{-x}
  for (let guard = 0; guard < 60; guard++) {
    const m = /([\^_])\(/.exec(s); if (!m) break;
    const op = m.index + 1, cl = closeOf(s, op); if (cl < 0) break;
    s = s.slice(0, m.index) + m[1] + keep(`{${conv(s.slice(op + 1, cl), store)}}`) + s.slice(cl + 1);
  }
  s = s.replace(/([\^_])(-?\d+(?:\.\d+)?|-[A-Za-z])/g, (m, a, b) => (b.length > 1 ? `${a}{${b}}` : m));
  // 6. signes à plusieurs caractères, puis mots (lettres grecques, fonctions, ensembles…)
  for (const [k, v] of OPS) if (s.includes(k)) s = s.split(k).join(v);
  s = s.replace(/(?<=\s)in(?=\s)/g, '\\in ');
  s = s.replace(WORD_RE, (m) => (WORDS[m] !== undefined ? WORDS[m] + ' ' : m));
  s = s.replace(/(?<![*\\])\*(?!\*)/g, '\\cdot ');
  s = s.replace(/(\d),(\d)/g, '$1{,}$2'); // virgule décimale : pas d'espace après la virgule
  return s;
}

/** Texte tapé (écriture rapide, LaTeX permis) → LaTeX complet. */
export function toLatex(src) {
  const store = [];
  let s = conv(src, store);
  for (let i = 0; i < 12 && /\u0001\d+\u0002/.test(s); i++) s = s.replace(PH_RE, (_, n) => store[Number(n)] ?? '');
  return s.replace(/[ \t]{2,}/g, ' ').trim();
}

/** Calcul instantané : évalue une expression numérique tapée (sans eval). Renvoie le résultat formaté (virgule décimale) ou null. */
export function evalExpr(src) {
  let t = String(src ?? '').toLowerCase().replace(/\s+/g, '')
    .replace(/×|·|\*/g, '*').replace(/÷/g, '/').replace(/²/g, '^2').replace(/³/g, '^3').replace(/√/g, 'sqrt').replace(/π/g, 'pi').replace(/(\d),(\d)/g, '$1.$2').replace(/−/g, '-');
  if (!t || /[^0-9a-z+\-*/^().!%]/.test(t)) return null;
  let i = 0, complex = false;
  const FN = { sqrt: Math.sqrt, rac: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, ln: Math.log, log: Math.log10, exp: Math.exp, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round };
  const CONST = { pi: Math.PI, e: Math.E, deg: Math.PI / 180 };
  const fail = () => { throw new Error('x'); };
  function expr() { let v = term(); while (t[i] === '+' || t[i] === '-') { complex = true; const o = t[i++]; const r = term(); v = o === '+' ? v + r : v - r; } return v; }
  function term() {
    let v = unary();
    for (;;) {
      if (t[i] === '*' || t[i] === '/') { complex = true; const o = t[i++]; const r = unary(); if (o === '/' && r === 0) fail(); v = o === '*' ? v * r : v / r; }
      else if (t[i] === '(' || /[a-z]/.test(t[i] || '')) { complex = true; v *= power(); }   // 2(3+4), 2pi
      else return v;
    }
  }
  function unary() { if (t[i] === '-') { i++; complex = true; return -unary(); } if (t[i] === '+') { i++; return unary(); } return power(); }
  function power() { const b = postfix(); if (t[i] === '^') { i++; complex = true; const e = unary(); return Math.pow(b, e); } return b; }
  function postfix() {
    let v = atom();
    for (;;) {
      if (t[i] === '!') { i++; complex = true; if (!Number.isInteger(v) || v < 0 || v > 170) fail(); let f = 1; for (let k = 2; k <= v; k++) f *= k; v = f; }
      else if (t[i] === '%') { i++; complex = true; v /= 100; }
      else return v;
    }
  }
  function atom() {
    if (t[i] === '(') { i++; complex = true; const v = expr(); if (t[i++] !== ')') fail(); return v; }
    let m = /^\d+(\.\d+)?|^\.\d+/.exec(t.slice(i));
    if (m) { i += m[0].length; return parseFloat(m[0]); }
    m = /^[a-z]+/.exec(t.slice(i)); if (!m) fail();
    // plus long nom connu d'abord (« sqrt », « sin »…), sinon constante
    const name = m[0];
    if (FN[name]) { i += name.length; complex = true; if (t[i] !== '(') fail(); i++; const v = expr(); if (t[i++] !== ')') fail(); return FN[name](v); }
    for (const k of Object.keys(CONST).sort((a, b) => b.length - a.length)) if (name.startsWith(k)) { i += k.length; complex = true; return CONST[k]; }
    return fail();
  }
  try {
    const v = expr();
    if (i !== t.length || !complex || !Number.isFinite(v)) return null;
    const r = Number(v.toPrecision(10));
    const out = String(r);
    if (/e/i.test(out)) return null;
    return out.replace('.', ',');
  } catch { return null; }
}

/** Texte lisible (recherche, aperçu) : la formule telle que tapée. */
export const plainOf = (src) => String(src ?? '').trim();

// ———————————————————— catalogue : palette, suggestions, modèles ————————————————————
const sym = (t, ins, k = '', c = 0) => ({ t, ins, k, c });
const GREEK_TEX = (w) => `\\${w}`;
export const PALETTE = [
  { id: 'base', label: 'Courant', items: [
    sym('\\frac{a}{b}', '/', 'fraction frac diviser', 0), sym('x^{n}', '^', 'puissance exposant carré', 0), sym('x_{n}', '_', 'indice', 0), sym('\\sqrt{x}', 'sqrt()', 'racine carrée rac', 1),
    sym('\\sqrt[n]{x}', 'sqrt[3]()', 'racine n-ième cubique', 1), sym('\\sum', 'sum_(i=1)^n ', 'somme sigma'), sym('\\int', 'int_a^b ', 'intégrale'), sym('\\lim', 'lim_(x->0) ', 'limite'),
    sym('\\pm', '+-', 'plus ou moins'), sym('\\cdot', '*', 'point produit fois'), sym('\\times', 'times ', 'fois produit croix'), sym('\\div', 'div ', 'divisé'),
    sym('\\leq', '<=', 'inférieur ou égal plus petit'), sym('\\geq', '>=', 'supérieur ou égal plus grand'), sym('\\neq', '!=', 'différent'), sym('\\approx', '~=', 'environ approx'),
    sym('\\infty', 'inf ', 'infini'), sym('\\to', '->', 'flèche tend vers'), sym('\\Rightarrow', '=>', 'implique'), sym('\\Leftrightarrow', '<=>', 'équivaut si et seulement si'),
    sym('x^\\circ', 'deg ', 'degré angle'), sym('|x|', 'abs()', 'valeur absolue', 1), sym('\\binom{n}{k}', 'binom(n,k)', 'combinaison binomial'), sym('\\overrightarrow{AB}', 'overrightarrow(AB)', 'vecteur AB'),
  ] },
  { id: 'grec', label: 'Grec', items: [...GREEK, 'varepsilon', 'varphi', ...GREEK_CAP].map((w) => sym(GREEK_TEX(w), w + ' ', w)) },
  { id: 'rel', label: 'Relations', items: [
    ['\\leq', '<='], ['\\geq', '>='], ['\\neq', '!='], ['\\approx', '~='], ['\\equiv', 'equiv '], ['\\sim', 'sim '], ['\\propto', 'propto '], ['\\ll', '<<'], ['\\gg', '>>'], ['\\cong', 'cong '], ['\\parallel', 'parallel '], ['\\perp', 'perp '],
    ['\\pm', '+-'], ['\\mp', '-+'], ['\\times', 'times '], ['\\div', 'div '], ['\\cdot', '*'], ['\\circ', 'circ '], ['\\angle', 'angle '], ['\\triangle', 'triangle '],
  ].map(([t, i]) => sym(t, i, i)) },
  { id: 'logique', label: 'Ensembles', items: [
    ['\\mathbb{R}', 'RR '], ['\\mathbb{N}', 'NN '], ['\\mathbb{Z}', 'ZZ '], ['\\mathbb{Q}', 'QQ '], ['\\mathbb{C}', 'CC '], ['\\in', ' in '], ['\\notin', 'notin '], ['\\subset', 'subset '], ['\\subseteq', 'subseteq '],
    ['\\cup', 'cup '], ['\\cap', 'cap '], ['\\varnothing', 'emptyset '], ['\\setminus', 'setminus '], ['\\forall', 'forall '], ['\\exists', 'exists '], ['\\land', 'land '], ['\\lor', 'lor '], ['\\neg', 'neg '], ['\\therefore', 'therefore '], ['\\because', 'because '],
  ].map(([t, i]) => sym(t, i, i)) },
  { id: 'fleches', label: 'Flèches', items: [
    ['\\to', '->'], ['\\leftarrow', 'leftarrow '], ['\\leftrightarrow', '<->'], ['\\Rightarrow', '=>'], ['\\Leftrightarrow', '<=>'], ['\\mapsto', '|->'], ['\\uparrow', '\\uparrow '], ['\\downarrow', '\\downarrow '], ['\\nearrow', '\\nearrow '], ['\\searrow', '\\searrow '],
  ].map(([t, i]) => sym(t, i, i)) },
  { id: 'structures', label: 'Structures', items: [
    sym('\\vec{v}', 'vec()', 'vecteur', 1), sym('\\hat{x}', 'hat()', 'chapeau', 1), sym('\\bar{x}', 'bar()', 'barre moyenne', 1), sym('\\dot{x}', 'dot()', 'point dérivée', 1), sym('\\tilde{x}', 'tilde()', 'tilde', 1),
    sym('\\lVert x\\rVert', 'norm()', 'norme', 1), sym('\\lceil x\\rceil', 'ceil()', 'plafond', 1), sym('\\lfloor x\\rfloor', 'floor()', 'partie entière plancher', 1),
    sym('\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', 'mat(a,b;c,d)', 'matrice', 1), sym('\\begin{cases}x&\\\\y&\\end{cases}', 'cases(x, x>0; y, x<0)', 'système cas accolade'),
    sym('\\text{texte}', '"texte"', 'texte mot guillemets'), sym('\\partial', 'partial ', 'dérivée partielle'), sym('\\nabla', 'nabla ', 'nabla gradient'), sym('\\ldots', '...', 'points de suspension'),
  ] },
  { id: 'fonctions', label: 'Fonctions', items: FUNCS.filter((f) => !/^(limsup|liminf|Pr|sup|gcd|lcm|arg|ker|dim|det|coth)$/.test(f)).map((f) => sym(`\\${f}`, f + '() ', f, 2)) },
];
/** Modèles de formules (menu discret : dernier onglet du panneau). */
export const MODELS = [
  { g: 'Algèbre', items: [
    ['Second degré (solutions)', 'x = (-b +- sqrt(b^2-4ac))/(2a)'], ['Discriminant', 'Delta = b^2 - 4ac'], ['Identité (a+b)²', '(a+b)^2 = a^2 + 2ab + b^2'], ['Identité (a−b)²', '(a-b)^2 = a^2 - 2ab + b^2'], ['Différence de carrés', 'a^2 - b^2 = (a-b)(a+b)'],
    ['Binôme de Newton', '(a+b)^n = sum_(k=0)^n binom(n,k) a^(n-k) b^k'], ['Suite arithmétique (somme)', 'S_n = n(u_0 + u_(n-1))/2'], ['Suite géométrique (somme)', 'S_n = u_0 (1-q^n)/(1-q)'], ['Moyenne', 'bar(x) = (sum_(i=1)^n x_i)/n'], ['Logarithme (produit)', 'log(ab) = log a + log b'],
    ['Résoudre étape par étape', 'align(2x+3=11; 2x=8; x=4)'], ['Développer et réduire', 'align((x+2)^2=x^2+4x+4)'],
  ] },
  { g: 'Géométrie', items: [
    ['Pythagore', 'a^2 + b^2 = c^2'], ['Aire du disque', 'A = pi r^2'], ['Circonférence', 'C = 2 pi r'], ['Volume de la sphère', 'V = 4/3 pi r^3'], ['Volume du cylindre', 'V = pi r^2 h'], ['Aire du triangle', 'A = (b h)/2'],
    ['Distance entre deux points', 'd = sqrt((x_2-x_1)^2 + (y_2-y_1)^2)'], ['Milieu d’un segment', 'M((x_1+x_2)/2, (y_1+y_2)/2)'], ['Théorème de Thalès', 'AM/AB = AN/AC = MN/BC'], ['Loi des cosinus', 'c^2 = a^2 + b^2 - 2ab cos gamma'],
  ] },
  { g: 'Analyse', items: [
    ['Dérivée (définition)', "f'(x) = lim_(h->0) (f(x+h)-f(x))/h"], ['Dérivée d’un produit', "(uv)' = u'v + uv'"], ['Dérivée d’un quotient', "(u/v)' = (u'v - uv')/v^2"], ['Intégrale (primitive)', 'int_a^b f(x) dx = F(b) - F(a)'],
    ['Limite remarquable', 'lim_(x->0) sin(x)/x = 1'], ['Exponentielle (série)', 'e^x = sum_(n=0)^inf x^n/n!'], ['Formule d’Euler', 'e^(i pi) + 1 = 0'], ['Sinus² + cosinus²', 'sin^2 x + cos^2 x = 1'],
  ] },
  { g: 'Sciences', items: [
    ['Vitesse', 'v = d/t'], ['Force (Newton)', 'F = m a'], ['Énergie cinétique', 'E_c = 1/2 m v^2'], ['Loi d’Ohm', 'U = R I'], ['Masse volumique', 'rho = m/V'], ['Équivalence masse-énergie', 'E = m c^2'], ['Loi des gaz parfaits', 'P V = n R T'],
  ] },
  { g: 'Statistiques', items: [
    ['Probabilité', 'P(A) = ("cas favorables")/("cas possibles")'], ['Probabilité conditionnelle', 'P(A|B) = P(A cap B)/P(B)'], ['Écart type', 'sigma = sqrt(1/n sum_(i=1)^n (x_i - bar(x))^2)'], ['Pourcentage', 'p = ("partie")/("total") * 100 %'],
  ] },
];
/** Mots proposés pendant la frappe : { k: mot tapé, tex: aperçu, ins: texte inséré, c: retour du curseur }. */
export const SUGGEST = (() => {
  const out = [];
  for (const w of [...GREEK, ...GREEK_CAP, 'varepsilon', 'varphi']) out.push({ k: w, tex: `\\${w}`, ins: w, c: 0 });
  for (const f of FUNCS) out.push({ k: f, tex: `\\${f}`, ins: `${f}()`, c: 1 });
  const more = { sqrt: ['\\sqrt{x}', 'sqrt()', 1], vec: ['\\vec{v}', 'vec()', 1], hat: ['\\hat{x}', 'hat()', 1], bar: ['\\bar{x}', 'bar()', 1], abs: ['|x|', 'abs()', 1], norm: ['\\lVert x\\rVert', 'norm()', 1], binom: ['\\binom{n}{k}', 'binom(,)', 2], mat: ['\\begin{pmatrix}\\cdot\\end{pmatrix}', 'mat()', 1], cases: ['\\begin{cases}\\cdot\\end{cases}', 'cases()', 1],
    sum: ['\\sum', 'sum_(i=1)^n', 0], prod: ['\\prod', 'prod_(i=1)^n', 0], int: ['\\int', 'int_a^b', 0], infinity: ['\\infty', 'inf', 0], partial: ['\\partial', 'partial', 0], nabla: ['\\nabla', 'nabla', 0], forall: ['\\forall', 'forall', 0], exists: ['\\exists', 'exists', 0],
    times: ['\\times', 'times', 0], approx: ['\\approx', 'approx', 0], subset: ['\\subset', 'subset', 0], emptyset: ['\\varnothing', 'emptyset', 0], therefore: ['\\therefore', 'therefore', 0], implies: ['\\Rightarrow', 'implies', 0], iff: ['\\Leftrightarrow', 'iff', 0], deg: ['x^\\circ', 'deg', 0] };
  for (const [k, [tex, ins, c]] of Object.entries(more)) out.push({ k, tex, ins, c });
  return out;
})();
