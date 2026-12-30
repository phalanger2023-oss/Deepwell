import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evalExpr, toLatex, PALETTE, MODELS, SUGGEST } from '../public/js/mathshort.js';
import { blocksToMarkdown } from '../server/addendum-md.js';

const T = (src, out) => assert.equal(toLatex(src), out, src);

test('fractions', () => {
  T('a/b', '\\frac{a}{b}'); T('x^2/3', '\\frac{x^2}{3}'); T('(a+b)/(c+d)', '\\frac{a+b}{c+d}'); T('a/b/c', '\\frac{\\frac{a}{b}}{c}');
  T('sin(x)/x', '\\frac{\\sin (x)}{x}'); T('P(A cap B)/P(B)', '\\frac{P(A \\cap B)}{P(B)}'); T('sqrt(2)/2', '\\frac{\\sqrt{2}}{2}'); T('n!/k!', '\\frac{n!}{k!}');
  T('1/2 m v^2', '\\frac{1}{2} m v^2'); T('a//b', 'a/b');
});
test('racines, exposants, indices', () => {
  T('sqrt(x^2+1)', '\\sqrt{x^2+1}'); T('sqrt[3](8)', '\\sqrt[3]{8}'); T('sqrt 2', '\\sqrt{2}'); T('x^(n+1)', 'x^{n+1}'); T('x^10', 'x^{10}'); T('e^-x', 'e^{-x}'); T('x_(i,j)', 'x_{i,j}'); T('x²+y³', 'x^2+y^3');
});
test('symboles, flèches, mots', () => {
  T('alpha + beta <= pi', '\\alpha + \\beta \\leq \\pi'); T('x->0', 'x\\to 0'); T('a<=>b', 'a\\Leftrightarrow b'); T('x in RR', 'x \\in \\mathbb{R}'); T('a != b', 'a \\neq b'); T('+-3', '\\pm 3');
  T('lim_(x->0) sin(x)/x = 1', '\\lim _{x\\to 0} \\frac{\\sin (x)}{x} = 1'); T('e^x = sum_(n=0)^inf x^n/n!', 'e^x = \\sum _{n=0}^\\infty \\frac{x^n}{n!}'); T('90deg', '90^\\circ');
  T('Delta = b^2 - 4ac', '\\Delta  = b^2 - 4ac'.replace('  ', ' '));
});
test('structures', () => {
  T('mat(1,2;3,4)', '\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}'); T('cases(x, x>0; -x, x<0)', '\\begin{cases} x & x>0 \\\\ -x & x<0 \\end{cases}');
  T('vec(v)', '\\vec{v}'); T('binom(n,k)', '\\binom{n}{k}'); T('abs(x)', '\\left|x\\right|'); T('"km/h"', '\\text{km/h}');
});
test('petits détails de saisie', () => { T('1,5 + 2', '1{,}5 + 2'); T('50 %', '50 \\%'); T('a*b', 'a\\cdot b'); });
test('le LaTeX écrit à la main reste intact', () => {
  T('\\frac{a}{b} + c/d', '\\frac{a}{b} + \\frac{c}{d}'); T('\\text{a/b} + 1', '\\text{a/b} + 1'); T('\\alpha^{2} + \\sqrt{x}', '\\alpha^{2} + \\sqrt{x}');
  T('\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}', '\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}'); T('\\int_0^1 x\\,dx', '\\int_0^1 x\\,dx');
});
test('entrées bizarres : jamais d’exception', () => {
  for (const s of ['', '/', '//', 'a/', '/b', '((', 'sqrt(', 'mat(', 'cases(;;', '"', '\\', '^', '_(', 'x^(', '$$', '\u0001 5 \u0002', 'a'.repeat(5000), '('.repeat(300)]) assert.equal(typeof toLatex(s), 'string');
  assert.equal(toLatex(null), ''); assert.equal(toLatex(undefined), '');
});
test('catalogue : aucun modèle ni symbole ne produit de marque interne', () => {
  for (const g of MODELS) for (const [, ins] of g.items) assert.ok(!/[\u0001\u0002]/.test(toLatex(ins)), ins);
  for (const t of PALETTE) for (const it of t.items) { assert.ok(it.t && typeof it.ins === 'string'); assert.ok(!/[\u0001\u0002]/.test(toLatex(it.ins)), it.ins); }
  assert.ok(SUGGEST.some((s) => s.k === 'alpha') && SUGGEST.some((s) => s.k === 'sqrt'));
});
test('export Markdown : LaTeX complet, en bloc et en ligne', () => {
  const md = blocksToMarkdown('T', [
    { id: '1', type: 'equation', parent_id: '', content: { expression: 'a/b + sqrt(x)' } },
    { id: '2', type: 'paragraph', parent_id: '', content: { rich_text: [{ type: 'text', plain_text: 'Soit ', text: { content: 'Soit ' } }, { type: 'equation', equation: { expression: 'x^2/3' }, plain_text: 'x^2/3' }] } },
  ]);
  assert.match(md, /\$\$ \\frac\{a\}\{b\} \+ \\sqrt\{x\} \$\$/); assert.match(md, /Soit \$\\frac\{x\^2\}\{3\}\$/);
});

test('calcul instantané', () => {
  assert.equal(evalExpr('12*(3+4)'), '84');
  assert.equal(evalExpr('2^10'), '1024');
  assert.equal(evalExpr('1,5+2,25'), '3,75');
  assert.equal(evalExpr('sqrt(16)+3'), '7');
  assert.equal(evalExpr('5!'), '120');
  assert.equal(evalExpr('50%*80'), '40');
  assert.equal(evalExpr('-2^2'), '-4');
  assert.equal(evalExpr('2(3+4)'), '14');
  assert.equal(evalExpr('sin(30deg)'), '0,5');
  for (const bad of ['', '3', 'x+1', '10/0', '2+', '(1+2', 'alert(1)', '1e999*9', '2 3']) assert.equal(evalExpr(bad), null, bad);
});

test('équations alignées', () => {
  T('align(x^2-1=0; =(x-1)(x+1))', '\\begin{aligned} x^2-1 &=0 \\\\ &=(x-1)(x+1) \\end{aligned}');
  T('align(a<=b; c>=d; g!=h)', '\\begin{aligned} a &\\leq b \\\\ c &\\geq d \\\\ g &\\neq h \\end{aligned}');
  T('align(f(x)=(a+b)^2; =a^2+2ab+b^2)', '\\begin{aligned} f(x) &=(a+b)^2 \\\\ &=a^2+2ab+b^2 \\end{aligned}');
});

test('texte entre guillemets espacé', () => {
  T('x=1 "ou" x=-1', 'x=1\\;\\text{ou}\\;x=-1');
  T('P("pile")=1/2', 'P(\\text{pile})=\\frac{1}{2}');
});
