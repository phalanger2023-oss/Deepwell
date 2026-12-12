"""«Placer dans la page» : uniquement dans les entrées d'une base scolaire."""
import sys, json; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context().new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    root = setup(pg); r = pg.request
    sch = {'Name': {'id': 'title', 'name': 'Name', 'type': 'title', 'title': {}}}
    out = {}
    for label, school in (('normale', False), ('scolaire', True)):
        db = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Base ' + label, 'kind': 'database'})).json()['id']
        props = {'dw_school': {'enabled': True, 'options': {'drive': True}}} if school else {}
        r.patch(B + f'/api/pages/{db}', headers=H, data=json.dumps({'props': props, 'schema': sch}))
        row = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Entrée', 'parent_id': db})).json()['id']
        pg.goto(B + '/#/page/' + row); pg.reload(); pg.wait_for_selector('.txt, .page-title, h1', timeout=8000); pg.wait_for_timeout(2500)
        out[label] = pg.locator('.sf-move').count(); print(label, out[label])
    assert out['normale'] == 0 and out['scolaire'] == 1, out
    print('erreurs', errs); assert not errs; print('OK'); br.close()
