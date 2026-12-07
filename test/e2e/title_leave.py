"""Titre tapé puis retour immédiat sur la page parente : le lien vers la sous-page affiche le nouveau titre (et il est bien enregistré)."""
import sys, json; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    parent = setup(pg); r = pg.request
    child = r.post(B + '/api/pages', headers=H, data=json.dumps({'parent_id': parent, 'title': 'Addendum [0007/2]-26-MTH : '})).json()['id']
    cur = r.get(B + f'/api/pages/{parent}').json()['blocks']
    blocks = [{'id': b['id'], 'parent_id': b['parent_id'], 'type': b['type'], 'content': b['content']} for b in cur]
    blocks.append({'id': 'lnk' + child[:8], 'parent_id': None, 'type': 'child_page', 'content': {'title': 'Addendum [0007/2]-26-MTH : ', 'page_id': child}})
    assert r.put(B + f'/api/pages/{parent}/blocks', headers=H, data=json.dumps({'blocks': blocks})).status == 200
    pg.goto(B + '/#/page/' + parent); pg.wait_for_selector('.block', timeout=8000); pg.wait_for_timeout(800)
    pg.goto(B + '/#/page/' + child); pg.wait_for_selector('h1.title', timeout=8000); pg.wait_for_timeout(600)
    t = pg.locator('h1.title'); t.click(); pg.keyboard.press('End'); pg.keyboard.type('Les fractions')
    pg.evaluate("location.hash = '#/page/" + parent + "'")  # départ immédiat, avant la pause de frappe
    pg.wait_for_selector('a.page-link[data-pid="%s"]' % child, timeout=8000); pg.wait_for_timeout(600)
    txt = pg.locator('a.page-link[data-pid="%s"]' % child).inner_text(); print(repr(txt)); assert 'Les fractions' in txt
    assert 'Les fractions' in r.get(B + f'/api/pages/{child}').json()['page']['title']
    print('erreurs', errs); assert not errs; print('OK'); br.close()
