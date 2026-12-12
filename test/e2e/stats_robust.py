"""Statistiques de page : s'affichent, et une erreur serveur est montrée dans la fenêtre (pas de fermeture silencieuse)."""
import sys, json; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context(viewport={'width': 1300, 'height': 900}).new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector('.block, .txt'); pg.wait_for_timeout(1000)
    openStats = lambda: (pg.evaluate("()=>{[...document.querySelectorAll('button')].find(x=>x.title==='Plus').click()}"), pg.get_by_text('Statistiques de la page').first.click())
    openStats(); pg.wait_for_selector('.stats .st-card'); assert pg.locator('.st-card').count() == 6; pg.keyboard.press('Escape')
    pg.route('**/api/admin/activity/page/*', lambda route: route.fulfill(status=500, json={'error': 'panne simulée'}))
    openStats(); pg.wait_for_selector('.stats pre'); print(pg.locator('.stats').inner_text()); assert 'panne simulée' in pg.locator('.stats').inner_text()
    pg.unroute('**/api/admin/activity/page/*'); pg.get_by_text('Réessayer').click(); pg.wait_for_selector('.stats .st-card')
    print('erreurs', errs); assert not errs; print('OK'); br.close()
