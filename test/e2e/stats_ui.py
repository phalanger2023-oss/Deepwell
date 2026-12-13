import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(viewport={'width': 1200, 'height': 900})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg)
    pg.goto(B + '/#/settings/stats'); pg.wait_for_timeout(500)
    pg.evaluate("""()=>{const b=[...document.querySelectorAll('button,.row,a,li')].find(x=>x.textContent.trim()==='Statistiques'); b&&b.click();}""")
    pg.wait_for_selector('.st-tile', timeout=8000)
    n = pg.locator('.st-tile').count(); assert n == 5, n
    for key in ['Utilisation', 'Contenu', 'Mises à jour', 'PDM', 'Système']:
        pg.locator('.st-tile', has_text=key).first.click()
        pg.wait_for_selector('.st-kpis', timeout=8000)
        assert pg.locator('.st-card').count() >= 1, key
        pg.locator('.st-bar button', has_text='Tous les thèmes').click(); pg.wait_for_selector('.st-tile')
    pg.locator('.st-tile', has_text='Utilisation').first.click(); pg.wait_for_selector('.st-kpis')
    pg.locator('.rel-chip', has_text='1 an').click(); pg.wait_for_timeout(500); assert pg.locator('.rel-chip.on', has_text='1 an').count() == 1
    assert not errs, errs
    print('OK stats ui'); br.close()
