import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_context(viewport={'width': 1300, 'height': 900}).new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    a = setup(pg)
    blocks = pg.request.get(B + f'/api/pages/{a}', headers=H).json()['blocks']; h1 = next(x for x in blocks if x['type'] == 'heading_1')
    pg.request.post(B + f'/api/pages/{a}/comments', headers=H, data=json.dumps({'body': 'Note A', 'block_id': h1['id'], 'quote': 'rouge', 'anchor': 6}))
    c = pg.request.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Page B'})); bid = c.json()['id']
    pg.goto(B + '/#/page/' + a); pg.wait_for_timeout(1500)
    assert pg.evaluate("CSS.highlights.has('cm-hl')"); pg.locator('.comments-drawer').count() == 0
    rc = pg.evaluate("(()=>{const q=[...CSS.highlights.get('cm-hl')][0].getBoundingClientRect();return [q.x+q.width/2,q.y+q.height/2]})()"); pg.mouse.click(rc[0], rc[1])
    pg.wait_for_timeout(400); print('panneau ouvert', pg.locator('.comments-drawer').count()); assert pg.locator('.comments-drawer').count() == 1
    pg.evaluate(f"location.hash='#/page/{bid}'"); pg.wait_for_timeout(1500)
    print('panneau', pg.locator('.comments-drawer').count(), 'surlignage', pg.evaluate("CSS.highlights.has('cm-hl')"), 'tip', pg.locator('.cm-tip').count(), 'badge', pg.evaluate("(()=>{const e=document.querySelector('#cm-count');return e?!e.hidden:false})()"))
    assert pg.locator('.comments-drawer').count() == 0 and not pg.evaluate("CSS.highlights.has('cm-hl')") and pg.locator('.cm-tip').count() <= 1
    assert not pg.evaluate("(()=>{const e=document.querySelector('#cm-count');return e?!e.hidden:false})()")
    pg.evaluate(f"location.hash='#/page/{a}'"); pg.wait_for_timeout(1500)
    assert pg.evaluate("CSS.highlights.has('cm-hl')"), 'revenir sur A : le surlignage est de retour'
    # navigation rapide A -> B avec A lent : B doit rester affiché
    pg.route(f'**/api/pages/{a}', lambda r: (pg.wait_for_timeout(1200), r.continue_()))
    pg.evaluate(f"location.hash='#/'"); pg.wait_for_timeout(300)
    pg.evaluate(f"location.hash='#/page/{a}'"); pg.wait_for_timeout(200); pg.evaluate(f"location.hash='#/page/{bid}'"); pg.wait_for_timeout(2500)
    t = pg.evaluate("document.querySelector('.title')?.textContent"); print('titre final', t); assert t == 'Page B', t
    print('erreurs', errs); assert not errs; print('OK'); b.close()
