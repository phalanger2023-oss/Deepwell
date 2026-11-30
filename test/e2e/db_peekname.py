"""Renommer une ligne depuis l'aperçu latéral : le nom doit être à jour dans le tableau à la fermeture (et dans le menu clic droit)."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1300, 'height': 850}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    db = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Addenda2', 'kind': 'database'})).json()
    schema = {'Name': {'id': 'title', 'name': 'Name', 'type': 'title', 'title': {}}, 'Note': {'id': 'n', 'name': 'Note', 'type': 'rich_text', 'rich_text': {}}}
    r.patch(B + f"/api/pages/{db['id']}", headers=H, data=json.dumps({'schema': schema}))
    row = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Avant', 'parent_id': db['id']})).json()
    r.patch(B + f"/api/pages/{row['id']}", headers=H, data=json.dumps({'props': {'Name': {'type': 'title', 'title': [rt('Avant')]}}}))
    pg.goto(B + '/#/page/' + db['id']); pg.wait_for_selector('tbody tr', timeout=8000); pg.wait_for_timeout(500)
    pg.locator('tbody tr a.open-row').first.click(); pg.wait_for_selector('.peek-frame'); pg.wait_for_timeout(1500)
    fr = pg.frame_locator('.peek-frame'); t = fr.locator('.page-title, [data-title], h1[contenteditable], input.title').first
    print('titre aperçu:', t.inner_text() if t.count() else None)
    t.click(); pg.keyboard.press('Control+a'); pg.keyboard.type('Après modif'); pg.wait_for_timeout(1500)
    pg.click('.peek-head .icon-btn'); pg.wait_for_timeout(1500)
    cell = pg.locator('tbody tr').first.inner_text(); val = pg.locator('tbody tr input').first.input_value() if pg.locator('tbody tr input').count() else ''
    print('tableau:', repr(cell), repr(val)); assert 'Après modif' in cell + val
    print('erreurs', errs); assert not errs; print('OK'); b.close()
