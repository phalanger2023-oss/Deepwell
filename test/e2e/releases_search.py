import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(viewport={'width': 1200, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); pg.goto(B + '/#/releases'); pg.reload(); pg.wait_for_selector('.rel-search', timeout=8000)
    total = pg.locator('details.rel').count(); assert total > 3, total
    pg.fill('.rel-search', 'STATISTIQUES'); pg.wait_for_timeout(300)  # majuscules : trouvé quand même
    n = pg.locator('.rel mark').count(); assert n >= 1, n
    assert pg.locator('details.rel').count() < total and pg.locator('details.rel[open]').count() == pg.locator('details.rel').count()
    assert 'trouvée' in pg.inner_text('.rel-found')
    for t in pg.locator('.rel li').all_inner_texts(): assert 'statistiques' in t.lower(), t  # seules les lignes qui contiennent le mot restent
    pg.fill('.rel-search', 'etoile zzzzqq'); pg.wait_for_timeout(200); assert 'Aucune entrée' in pg.inner_text('.rel-list')
    pg.fill('.rel-search', 'systeme mise a jour'); pg.wait_for_timeout(200)  # sans accents, plusieurs mots : « système » et « à » trouvés
    assert pg.locator('.rel mark').count() >= 1
    pg.press('.rel-search', 'Escape'); pg.wait_for_timeout(200); assert pg.locator('details.rel').count() == total
    assert not errs, errs; print('OK releases search'); br.close()
