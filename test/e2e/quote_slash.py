"""/citation : sur un bloc rempli, crée un NOUVEAU bloc citation (le texte reste dans son bloc) ; taille = texte normal."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
import uuid; U = uuid.uuid4().hex[:8]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 800}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    a = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Q'})).json()
    r.put(B + f"/api/pages/{a['id']}/blocks", headers=H, data=json.dumps({'blocks': [{'id': 'q' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Mon texte')]}}]}))
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.editor .txt'); pg.click('.editor .txt', position={'x': 3, 'y': 8}); pg.keyboard.press('End')
    pg.keyboard.type(' /citation'); pg.wait_for_timeout(500); pg.keyboard.press('Enter'); pg.wait_for_timeout(600)
    pg.keyboard.type('Une citation'); pg.wait_for_timeout(800)
    blocks = pg.evaluate("[...document.querySelectorAll('.editor .block')].map(b=>[b.className.match(/t-\\w+/)[0], b.querySelector('.txt').textContent])"); print(blocks)
    assert blocks[0] == ['t-paragraph', 'Mon texte '] and blocks[1] == ['t-quote', 'Une citation'], blocks
    sz = pg.evaluate("[getComputedStyle(document.querySelector('.t-paragraph .txt')).fontSize, getComputedStyle(document.querySelector('.t-quote .txt')).fontSize]"); print(sz); assert sz[0] == sz[1]
    pg.screenshot(path='/tmp/quote.png')
    print('erreurs', errs); assert not errs; print('OK'); b.close()
