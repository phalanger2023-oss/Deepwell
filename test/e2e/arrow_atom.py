"""Bloc composé d'une seule mention de lien : ← depuis la droite va devant la mention (même bloc), puis seulement ensuite au bloc du dessus."""
import sys, json, uuid; sys.path.insert(0, 'test/e2e')
from dwh import *
def link(t, u): return {'type': 'text', 'text': {'content': t, 'link': {'url': u}}, 'annotations': {}, 'plain_text': t, 'href': u}
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context().new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request; u = uuid.uuid4().hex[:5]
    pg.route('**/api/linkmeta*', lambda route: route.fulfill(json={'title': 'Un titre de page', 'site': 'S', 'icon': '', 'description': ''}))
    bl = [{'id': f'h{u}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('bloc du dessus')]}},
          {'id': f'm{u}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [link('https://exemple.org/p', 'https://exemple.org/p')]}}]
    r.put(B + f'/api/pages/{pid}/blocks', headers=H, data=json.dumps({'blocks': bl}))
    pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector(f'[data-id="m{u}"] a'); pg.wait_for_timeout(1500)
    blk = lambda: pg.evaluate("()=>{const n=getSelection().anchorNode;return (n.nodeType===3?n.parentElement:n).closest('.block')?.dataset.id}")
    pg.locator(f'[data-id="m{u}"] .txt').click(position={'x': 640, 'y': 8}); pg.wait_for_timeout(200); print('départ', blk() == f'm{u}')
    pg.keyboard.press('End'); pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(200); b1 = blk(); print('après ←', b1); assert b1 == f'm{u}', 'doit rester dans le bloc, devant la mention'
    pg.keyboard.type('AVANT '); pg.wait_for_timeout(2500)
    s = [b for b in r.get(B + f'/api/pages/{pid}').json()['blocks'] if b['id'] == f'm{u}'][0]['content']['rich_text']; print([x['text']['content'] for x in s]); assert s[0]['text']['content'].startswith('AVANT')
    pg.keyboard.press('Home'); pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(200); assert blk() == f'h{u}', 'au bord : bloc du dessus'
    print('erreurs', errs); assert not errs; print('OK'); br.close()
