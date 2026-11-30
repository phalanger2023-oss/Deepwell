"""Clic droit sur une ligne de base : menu complet, duplication, suppression."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1300, 'height': 850}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    db = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Addenda', 'kind': 'database'})).json()
    schema = {'Name': {'id': 'title', 'name': 'Name', 'type': 'title', 'title': {}}}
    assert r.patch(B + f"/api/pages/{db['id']}", headers=H, data=json.dumps({'schema': schema})).status == 200
    row = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Ligne A', 'parent_id': db['id']})).json()
    r.patch(B + f"/api/pages/{row['id']}", headers=H, data=json.dumps({'props': {'Name': {'type': 'title', 'title': [rt('Ligne A')]}}}))
    pg.goto(B + '/#/page/' + db['id']); pg.wait_for_selector('tbody tr', timeout=8000); pg.wait_for_timeout(500)
    pg.locator('tbody tr').first.click(button='right'); pg.wait_for_selector('.ctx-menu'); m = pg.inner_text('.ctx-menu'); print(m.replace('\n', ' | '))
    for w in ['Ouvrir', 'Renommer', 'Copier le lien', 'Dupliquer la ligne', 'Supprimer']: assert w in m, w
    pg.click('.ctx-menu button:has-text("Dupliquer la ligne")'); pg.wait_for_timeout(1200)
    n = pg.locator('tbody tr').count(); print('lignes', n); assert n == 2
    pg.locator('tbody tr').nth(1).click(button='right'); pg.wait_for_selector('.ctx-menu'); pg.click('.ctx-menu button:has-text("Supprimer")'); pg.wait_for_timeout(300)
    pg.click('.modal button:has-text("Supprimer"), .modal .btn.danger, .modal .btn.primary'); pg.wait_for_timeout(800)
    n = pg.locator('tbody tr').count(); print('après suppression', n); assert n == 1
    print('erreurs', errs); assert not errs; print('OK'); b.close()
