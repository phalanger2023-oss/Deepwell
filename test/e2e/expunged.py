"""Expurgé : barre noire [DONNÉES EXPURGÉES] côté lecture, texte clair au survol en édition."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request; U = uuid.uuid4().hex[:5]
    a = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Exp'})).json()
    r.put(B + f"/api/pages/{a['id']}/blocks", headers=H, data=json.dumps({'blocks': [{'id': 'a' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Sujet '), rt('SCP-173', color='expunged'), rt(' fin')]}}]}))
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.c-expunged'); pg.wait_for_timeout(500)
    cs = pg.evaluate("(()=>{const e=document.querySelector('.c-expunged');const c=getComputedStyle(e),a=getComputedStyle(e,'::after');return [c.backgroundColor,c.color,a.content]})()"); print(cs)
    assert cs[0] in ('rgb(17, 17, 17)', 'rgb(0, 0, 0)') and 'REDACTED' in cs[2]
    print('erreurs', errs); assert not errs; print('OK'); b.close()
