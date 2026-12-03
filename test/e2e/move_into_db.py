"""Déplacer une page dans une base de données : menu Pages / Bases de données, glisser-déposer (barre latérale et vue), et sortir une ligne."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 850}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    call = lambda m, path, d=None: getattr(r, m)(B + path, headers=H, data=json.dumps(d or {}))
    db = call('post', '/api/pages', {'title': 'BaseCible', 'kind': 'database'}).json()
    a = call('post', '/api/pages', {'title': 'PageAlpha'}).json(); c = call('post', '/api/pages', {'title': 'PageGamma'}).json()
    par = lambda i: call('get', f'/api/pages/{i}').json()['page']['parent_id'] if 'page' in call('get', f'/api/pages/{i}').json() else call('get', f'/api/pages/{i}').json().get('parent_id')
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_timeout(1200)
    # 1) menu clic droit dans la barre latérale -> Déplacer vers… -> onglet Bases de données
    pg.locator('.si-title:has-text("PageAlpha")').first.click(button='right'); pg.click('text=Déplacer vers…'); pg.wait_for_selector('.mv-tabs')
    pg.click('.mv-tab:has-text("Bases de données")'); pg.wait_for_timeout(200); pg.click('.mv-row:has-text("BaseCible")'); pg.wait_for_timeout(1200)
    assert par(a['id']) == db['id'], par(a['id'])
    # 2) glisser-déposer depuis la barre latérale sur la base (vue)
    pg.goto(B + '/#/page/' + db['id']); pg.wait_for_selector('.db-host, .page', timeout=8000); pg.wait_for_timeout(1000)
    pg.evaluate("""(id) => { const dt = new DataTransfer(); dt.setData('text/dw-page', id); const host = [...document.querySelectorAll('*')].find(e => e._dwDrop); host.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); host.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }""", c['id'])
    pg.wait_for_timeout(1200); assert par(c['id']) == db['id']
    # 3) menu d'une ligne -> Déplacer vers… -> racine
    pg.reload(); pg.wait_for_selector('text=PageAlpha', timeout=8000); pg.wait_for_timeout(800)
    pg.locator('text=PageAlpha').first.click(button='right'); pg.click('text=Déplacer vers…'); pg.wait_for_selector('.mv'); pg.click('.mv-row:has-text("Racine")'); pg.wait_for_timeout(1200)
    assert not par(a['id']), par(a['id'])
    print('erreurs', errs); assert not errs; print('OK'); b.close()
