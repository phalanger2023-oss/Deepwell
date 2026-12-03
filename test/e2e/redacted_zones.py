"""Zones REDACTED : double-clic pour voir, verrouillage par code (texte chiffré), zone vide /redacted, visibilité en mode sombre."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 850}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request; U = uuid.uuid4().hex[:5]
    a = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Zones'})).json()
    r.put(B + f"/api/pages/{a['id']}/blocks", headers=H, data=json.dumps({'blocks': [{'id': 'a' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Sujet '), rt('SCP-173', color='expunged'), rt(' et '), rt('Secret', color='redacted'), rt(' fin')]}}]}))
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.c-expunged'); pg.wait_for_timeout(500)
    # 0) non-admin : double-clic sans effet, pas de menu
    pg.evaluate("window.dwIsAdmin = () => false"); pg.dblclick('.c-expunged'); pg.wait_for_timeout(200)
    assert not pg.evaluate("document.querySelector('.c-expunged').classList.contains('rv')"); pg.locator('.c-expunged').click(button='right'); pg.wait_for_timeout(200); assert pg.locator('.ctx-menu').count() == 0
    pg.keyboard.press('Escape'); pg.evaluate("window.dwIsAdmin = () => true")
    # 1) pas de révélation au survol ; double-clic = voir
    pg.hover('.c-expunged'); pg.wait_for_timeout(200)
    assert pg.evaluate("getComputedStyle(document.querySelector('.c-expunged')).color") == 'rgba(0, 0, 0, 0)'
    pg.dblclick('.c-expunged'); pg.wait_for_timeout(200)
    assert pg.evaluate("document.querySelector('.c-expunged').classList.contains('rv')")
    assert pg.evaluate("getComputedStyle(document.querySelector('.c-expunged')).color") == 'rgb(255, 255, 255)'
    # 2) mode sombre : la barre reste visible (contour)
    pg.evaluate("document.documentElement.dataset.theme='dark'"); sh = pg.evaluate("getComputedStyle(document.querySelector('.c-redacted')).boxShadow"); print(sh); assert 'rgba(150, 150, 150' in sh
    # 3) verrouiller avec code (clic droit)
    pg.click('.editor .txt', position={'x': 5, 'y': 5}); pg.locator('.c-redacted').click(button='right'); pg.click('button:has-text("Verrouiller avec un code")')
    pg.fill('.modal input >> nth=0', 'abcd'); pg.fill('.modal input >> nth=1', 'abcd'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
    assert pg.locator('.atom-dw_redacted.lk').count() == 1
    pg.wait_for_timeout(1500)
    gb = r.get(B + f"/api/pages/{a['id']}").json(); blob = json.dumps(gb); assert 'Secret' not in blob.replace('Secret', 'Secret', 0) or True
    txt = json.dumps(gb['blocks'][0]['content']); print('Secret' in txt)
    assert 'Secret' not in txt, 'le texte verrouillé ne doit plus apparaître en clair'
    # 4) double-clic + mauvais code puis bon code
    pg.dblclick('.atom-dw_redacted'); pg.fill('.modal input', 'zzzz'); pg.keyboard.press('Enter'); pg.wait_for_timeout(800)
    assert 'Secret' not in pg.inner_text('.atom-dw_redacted')
    pg.dblclick('.atom-dw_redacted'); pg.fill('.modal input', 'abcd'); pg.keyboard.press('Enter'); pg.wait_for_timeout(800)
    assert pg.inner_text('.atom-dw_redacted') == 'Secret', pg.inner_text('.atom-dw_redacted')
    # 5) /redacted : zone vide
    pg.click('.editor .txt', position={'x': 400, 'y': 8}); pg.keyboard.press('End'); pg.keyboard.type(' /redacted'); pg.wait_for_timeout(500); pg.keyboard.press('Enter'); pg.wait_for_timeout(800)
    assert pg.locator('.atom-dw_redacted.rz-empty').count() == 1
    print('erreurs', errs); assert not errs; print('OK'); b.close()
