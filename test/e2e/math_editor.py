"""Éditeur de formules : écriture rapide, suggestions, palette, modèles, formule en ligne, enregistrement, export.
Serveur attendu : DATA_DIR=/tmp/dwdata PORT=3055 node server/index.js  (captures dans /tmp/shots)"""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright

OUT = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(OUT, exist_ok=True)
ok = []
def check(name, cond, extra=''):
    ok.append(bool(cond)); print(('OK  ' if cond else 'FAIL'), name, extra if not cond else '')

with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 1100, 'height': 900}); pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg)
    page = pg.request.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Maths'})).json()
    pg.request.put(B + f"/api/pages/{page['id']}/blocks", headers=H, data=json.dumps({'blocks': [{'id': 'm0', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': []}}]}))
    pg.goto(B + f"/#/page/{page['id']}"); pg.wait_for_selector('.block'); pg.wait_for_timeout(500)
    pg.click('.block .txt'); pg.keyboard.type('$$ ')
    pg.wait_for_selector('.eq-block'); pg.wait_for_timeout(200)
    check('« $$ » crée un bloc équation', pg.locator('[data-type=equation], .block:has(.eq-wrap)').count() >= 1)
    src = pg.locator('.eq-block').first
    pg.keyboard.type('a/b + sqrt(x)')
    pg.wait_for_timeout(500)
    check('parenthèse fermante enjambée', src.inner_text() == 'a/b + sqrt(x)', src.inner_text())
    check('fraction rendue', pg.locator('.eq-render .mfrac').count() == 1)
    pg.keyboard.type(' + alp'); pg.wait_for_timeout(300)
    check('suggestion alpha affichée', pg.locator('.eq-chip').count() >= 1)
    pg.screenshot(path=f'{OUT}/math_1_suggest.png')
    pg.keyboard.press('Tab'); pg.wait_for_timeout(300)
    check('Tab accepte la suggestion', src.inner_text().endswith('alpha'), src.inner_text())
    pg.keyboard.press('Alt+m'); pg.wait_for_timeout(500)
    check('Alt+M ouvre la palette', pg.locator('.eq-pal:not([hidden])').count() == 1)
    pg.wait_for_timeout(400); pg.screenshot(path=f'{OUT}/math_2_palette.png')
    pg.click('.eq-tab:has-text("Grec")'); pg.wait_for_timeout(300); pg.screenshot(path=f'{OUT}/math_3_grec.png')
    n0 = len(src.inner_text()); pg.locator('.eq-sym').nth(15).click(); pg.wait_for_timeout(200)
    check('un symbole de la palette est inséré', len(src.inner_text()) > n0)
    pg.click('.eq-tab:has-text("Modèles")'); pg.wait_for_timeout(600); pg.screenshot(path=f'{OUT}/math_4_modeles.png')
    pg.locator('.eq-model:has-text("Pythagore")').click(); pg.wait_for_timeout(300)
    check('un modèle est inséré', 'a^2 + b^2 = c^2' in src.inner_text())
    pg.keyboard.press('Alt+m'); pg.wait_for_timeout(300); pg.click('.eq-tab:has-text("Aide")'); pg.wait_for_timeout(200); pg.screenshot(path=f'{OUT}/math_5_aide.png')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check('Échap ferme la palette sans quitter', pg.locator('.eq-pal:not([hidden])').count() == 0 and pg.evaluate("document.activeElement.classList.contains('eq-block')"))
    # syntaxe incomplète : message
    pg.keyboard.press('Control+a'); pg.keyboard.type('x + \\foo'); pg.wait_for_timeout(1300)
    check('syntaxe incomplète signalée', pg.locator('.eq-wrap.bad').count() == 1)
    pg.screenshot(path=f'{OUT}/math_6_erreur.png')
    # calcul instantané
    pg.keyboard.press('Control+a'); pg.keyboard.type('12*(3+4)='); pg.wait_for_timeout(500)
    check('puce de calcul « 84 »', pg.locator('.eq-chip:has-text("84")').count() == 1)
    pg.screenshot(path=f'{OUT}/math_7_calcul.png')
    pg.keyboard.press('Tab'); pg.wait_for_timeout(300)
    check('Tab insère le résultat', src.inner_text() == '12*(3+4)=84', src.inner_text())
    # équations alignées
    pg.keyboard.press('Control+a'); pg.keyboard.type('align(2x+3=11; =8; x=4)'); pg.wait_for_timeout(700)
    check('équations alignées rendues', pg.locator('.eq-render .katex .mtable').count() >= 1 and pg.locator('.eq-wrap.bad').count() == 0)
    pg.screenshot(path=f'{OUT}/math_8_align.png')
    pg.keyboard.press('Control+a'); pg.keyboard.type('x^2/3 <= 1,5'); pg.wait_for_timeout(300)
    # Maj+Entrée : nouvelle équation ; Entrée : texte
    pg.keyboard.press('Shift+Enter'); pg.wait_for_timeout(400)
    check('Maj+Entrée crée une équation dessous', pg.locator('.eq-block').count() == 2)
    pg.keyboard.type('mat(1,2;3,4)'); pg.wait_for_timeout(300)
    pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    pg.keyboard.type('Soit $x^2/3$ puis fin'); pg.wait_for_timeout(600)
    check('formule en ligne créée avec $…$', pg.locator('.atom.eq').count() == 1)
    check('formule en ligne rendue', pg.locator('.atom.eq .katex').count() == 1)
    pg.click('.atom.eq'); pg.wait_for_selector('.eq-inline-pop'); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{OUT}/math_7_inline.png')
    pg.fill('.eq-in', 'sqrt(y)'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    check('formule en ligne modifiée', pg.locator('.atom.eq .katex-html:has-text("y")').count() == 1 and pg.locator('.eq-inline-pop').count() == 0)
    pg.mouse.click(10, 10); pg.wait_for_timeout(1500)
    pg.screenshot(path=f'{OUT}/math_8_page.png')
    got = pg.request.get(B + f"/api/pages/{page['id']}").json()
    eqs = [b['content'].get('expression') for b in got['blocks'] if b['type'] == 'equation']
    check('formules enregistrées', eqs == ['x^2/3 <= 1,5', 'mat(1,2;3,4)'], str(eqs))
    inl = json.dumps(got['blocks'])
    check('formule en ligne enregistrée', 'sqrt(y)' in inl)
    pg.reload(); pg.wait_for_selector('.eq-render .katex'); pg.wait_for_timeout(500)
    check('rechargement : rendu conservé', pg.locator('.eq-render .katex').count() == 2 and pg.locator('.atom.eq .katex').count() == 1)
    # export : toutes les formules prêtes
    ready = pg.evaluate("(async () => { const m = await import('/js/math.js'); await m.mathReady(); return document.querySelectorAll('.eq-render .katex, .atom.eq .katex').length; })()")
    check('mathReady attend le dessin', ready == 3, str(ready))
    # téléphone
    pg.set_viewport_size({'width': 390, 'height': 800}); pg.click('.eq-render >> nth=0'); pg.wait_for_timeout(300); pg.keyboard.press('Alt+m'); pg.wait_for_timeout(500)
    pg.screenshot(path=f'{OUT}/math_9_mobile.png')
    check('aucune erreur JavaScript', not errs, str(errs))
    br.close()
print('RESULT', 'OK' if all(ok) else 'ECHEC', sum(ok), '/', len(ok)); sys.exit(0 if all(ok) else 1)
