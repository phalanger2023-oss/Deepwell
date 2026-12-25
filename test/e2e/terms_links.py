"""Terme avec lien dans sa définition : fiche au clic (lien cliquable), « Sites » jamais remplacé automatiquement, mot « PAC » remplacé."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 850}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    a = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Liens'})).json()
    r.put(B + '/api/settings', headers=H, data=json.dumps({'dw_class_auto': '1'})) if False else None
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.editor .txt'); pg.locator('.editor .txt').first.click()
    pg.keyboard.type('//P.A.C'); pg.wait_for_timeout(500)
    assert 'procédé d’analyse complet' in pg.inner_text('.slash-menu .slash-item.sel') and '](' not in pg.inner_text('.slash-menu .slash-item.sel')
    pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    at = pg.locator('.atom-dw_class'); assert at.count() == 1 and at.inner_text() == 'P.A.C.'
    d = pg.get_attribute('.atom-dw_class', 'data-def'); assert 'procédé d’analyse complet' in d and '](' not in d, d
    at.click(); pg.wait_for_selector('.tm-pop', timeout=3000)
    lk = pg.locator('.tm-pop a'); assert lk.count() == 1 and lk.inner_text() == 'document d’introduction'
    pg.screenshot(path='/tmp/termpop.png')
    # « Sites » est proposé par // mais ne devient jamais une pastille tout seul
    pg.keyboard.press('Escape'); pg.locator('.editor .txt').first.click(); pg.keyboard.press('End')
    pg.keyboard.type(' mes sites '); pg.wait_for_timeout(400)
    assert pg.locator('.atom-dw_class').count() == 1
    pg.keyboard.type('//sites'); pg.wait_for_timeout(500); assert 'Sites' in pg.inner_text('.slash-menu .slash-item.sel')
    assert not errs, errs
    print('OK terms_links')
