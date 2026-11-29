import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1300, 'height': 900}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg)
    blocks = pg.request.get(B + f'/api/pages/{pid}', headers=H).json()['blocks']
    h1 = next(x for x in blocks if x['type'] == 'heading_1')
    r = pg.request.post(B + f'/api/pages/{pid}/comments', headers=H, data=json.dumps({'body': 'Pourquoi rouge ?', 'block_id': h1['id'], 'quote': 'rouge', 'anchor': 6}))
    assert r.status == 200, r.text()
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.block', timeout=8000); pg.wait_for_timeout(1200)
    print('surlignage', pg.evaluate("CSS.highlights.has('cm-hl')")); assert pg.evaluate("CSS.highlights.has('cm-hl')")
    rc = pg.evaluate("(()=>{const r=[...CSS.highlights.get('cm-hl')][0];const q=r.getBoundingClientRect();return [q.x+q.width/2,q.y+q.height/2,r.toString()]})()")
    print('texte surligné', rc[2]); assert rc[2] == 'rouge'
    pg.mouse.move(rc[0] - 80, rc[1]); pg.wait_for_timeout(120); pg.mouse.move(rc[0], rc[1]); pg.wait_for_timeout(300)
    vis = pg.evaluate("(()=>{const t=document.querySelector('.cm-tip');return t&&!t.hidden?t.textContent:null})()"); print('bulle', vis)
    assert vis and 'Pourquoi rouge' in vis
    pg.mouse.move(rc[0], rc[1] + 200); pg.wait_for_timeout(300)
    assert pg.evaluate("document.querySelector('.cm-tip').hidden"), 'bulle masquée hors du texte'
    pg.mouse.click(rc[0], rc[1]); pg.wait_for_timeout(500)
    assert pg.locator('.comments-drawer').count() == 1, 'clic ouvre le panneau'
    print('erreurs', errs); assert not errs; print('OK'); b.close()
