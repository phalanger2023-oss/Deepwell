"""Clic droit sur le lien principal d'une sous-page : « Dupliquer la page » ; une mention n'a pas ce menu."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 850}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request; U = uuid.uuid4().hex[:5]
    post = lambda path, d=None: r.post(B + path, headers=H, data=json.dumps(d or {})).json()
    host = post('/api/pages', {'title': 'Hôte2'}); ch = post('/api/pages', {'parent_id': host['id'], 'title': 'Enfant2'})
    r.put(B + f"/api/pages/{host['id']}/blocks", headers=H, data=json.dumps({'blocks': [{'id': 'c' + U, 'parent_id': None, 'type': 'child_page', 'content': {'title': 'Enfant2', 'page_id': ch['id']}}]}))
    pg.goto(B + '/#/page/' + host['id']); pg.wait_for_selector('.page-link[data-kind="child_page"]', timeout=8000); pg.wait_for_timeout(500)
    pg.locator('.page-link[data-kind="child_page"]').click(button='right'); pg.wait_for_selector('button:has-text("Dupliquer la page")', timeout=4000)
    n0 = len(r.get(B + '/api/pages/tree').json()['pages'])
    pg.click('button:has-text("Dupliquer la page")'); pg.wait_for_timeout(1500)
    n1 = len(r.get(B + '/api/pages/tree').json()['pages']); print(n0, n1); assert n1 == n0 + 1
    print('erreurs', errs); assert not errs; print('OK'); b.close()
