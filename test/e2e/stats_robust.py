"""Statistiques de page : s'affichent, et une erreur serveur est montrée dans la fenêtre (pas de fermeture silencieuse)."""
import sys, json; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context(viewport={'width': 1300, 'height': 900}).new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector('.block, .txt'); pg.wait_for_timeout(1000)
    openStats = lambda: (pg.evaluate("()=>{[...document.querySelectorAll('button')].find(x=>x.title==='Plus').click()}"), pg.get_by_text('Statistiques de la page').first.click())
    r = pg.request
    for i in range(6):
        u = f'https://exemple.org/page-{i}/' + 'x' * 160
        r.put(B + '/api/admin/activity/links', headers=H, data=json.dumps({'page_id': pid, 'url': u, 'on': True}))
        for k in range(3): r.post(B + '/api/activity/link', headers=H, data=json.dumps({'page_id': pid, 'url': u}))
    openStats(); pg.wait_for_selector('.stats .st-card'); assert pg.locator('.st-card').count() == 6
    box = pg.evaluate("()=>{const m=document.querySelector('.modal').getBoundingClientRect();return [m.left,m.right,innerWidth]}"); print('fenêtre', box); assert box[0] >= 0 and box[1] <= box[2] + 1, 'la fenêtre dépasse de l’écran'
    pg.locator('.lk-row').first.click(); pg.wait_for_selector('.lk-detail .db-table'); 
    assert pg.locator('.stats-tbl').count() >= 2, 'tableaux au style des bases de données'
    before = pg.locator('.st-card .st-v').first.inner_text(); pg.check('.stats .check input'); pg.wait_for_timeout(800)
    after = pg.locator('.st-card .st-v').first.inner_text(); print('consultations', before, '->', after); assert before == '1' and after == '0', (before, after)
    pg.uncheck('.stats .check input'); pg.wait_for_timeout(800)  # le choix est mémorisé avec le compte : on le remet
    pg.keyboard.press('Escape')
    pg.route('**/api/admin/activity/page/*', lambda route: route.fulfill(status=500, json={'error': 'panne simulée'}))
    openStats(); pg.wait_for_selector('.stats pre'); print(pg.locator('.stats').inner_text()); assert 'panne simulée' in pg.locator('.stats').inner_text()
    pg.unroute('**/api/admin/activity/page/*'); pg.get_by_text('Réessayer').click(); pg.wait_for_selector('.stats .st-card')
    print('erreurs', errs); assert not errs; print('OK'); br.close()
