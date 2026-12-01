"""Fenêtre « Nouvelle carte » : on peut choisir les propriétés avant la création (la colonne du Kanban l'emporte)."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1300, 'height': 850}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    db = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Cours', 'kind': 'database'})).json()
    sel = lambda n, i: {'id': i, 'name': n, 'type': 'select', 'select': {'options': [{'name': 'Maths', 'color': 'blue'}, {'name': 'Français', 'color': 'red'}]}}
    schema = {'Name': {'id': 'title', 'name': 'Name', 'type': 'title', 'title': {}},
              'Statut': {'id': 'st', 'name': 'Statut', 'type': 'select', 'select': {'options': [{'name': 'À faire', 'color': 'gray'}, {'name': 'Fait', 'color': 'green'}]}},
              'Matière': sel('Matière', 'mt'), 'Note': {'id': 'nt', 'name': 'Note', 'type': 'number', 'number': {}}}
    views = [{'id': 'v2', 'name': 'Kanban', 'type': 'board', 'group_by': 'Statut'}]
    assert r.patch(B + f"/api/pages/{db['id']}", headers=H, data=json.dumps({'schema': schema, 'views': views})).status == 200
    pg.goto(B + '/#/page/' + db['id']); pg.wait_for_selector('.kb-add', timeout=8000); pg.wait_for_timeout(500)
    pg.locator('.kb-add').nth(1).click(); pg.wait_for_selector('.modal'); txt = pg.inner_text('.modal'); print(txt.replace('\n', ' | ')[:200])
    assert 'Matière' in txt and 'Note' in txt and 'Statut' not in txt.split('Propriétés')[1]
    pg.fill('.modal input.input', 'Devoir 1'); pg.fill('.modal input[type=number]', '17')
    pg.locator('.modal .create-field', has_text='Matière').locator('.opt-trigger').click(); pg.wait_for_timeout(300)
    pg.get_by_text('Maths', exact=True).last.click(); pg.wait_for_timeout(200)
    pg.click('.modal button:has-text("Créer")'); pg.wait_for_timeout(1200)
    row = next(x for x in r.get(B + f"/api/pages/{db['id']}").json()['children'] if x['title'] == 'Devoir 1')
    pr = r.get(B + f"/api/pages/{row['id']}").json(); pr = pr.get('props') or pr.get('page', {}).get('props'); print(json.dumps(pr, ensure_ascii=False)[:300])
    assert pr['Statut']['select']['name'] == 'Fait' and pr['Matière']['select']['name'] == 'Maths' and pr['Note']['number'] == 17
    print('erreurs', errs); assert not errs; print('OK'); b.close()
