"""/citation convertit le bloc en gardant son texte ; « # » au début d'un titre le monte d'un niveau ; boutons REDACTED dans la barre de sélection."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
U = uuid.uuid4().hex[:8]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 800}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    a = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Q'})).json()
    r.put(B + f"/api/pages/{a['id']}/blocks", headers=H, data=json.dumps({'blocks': [
        {'id': 'q' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Mon texte')]}},
        {'id': 'h' + U, 'parent_id': None, 'type': 'heading_2', 'content': {'rich_text': [rt('Mon titre')]}}]}))
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.editor .txt'); pg.wait_for_timeout(500)
    kinds = lambda: pg.evaluate("[...document.querySelectorAll('.editor .block')].map(b=>[b.className.match(/t-\\w+/)[0], b.querySelector('.txt').textContent.trim()])")
    pg.click('.t-paragraph .txt', position={'x': 3, 'y': 8}); pg.keyboard.press('End')
    pg.keyboard.type(' /citation'); pg.wait_for_timeout(500); pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
    k = kinds(); print(k); assert k[0] == ['t-quote', 'Mon texte'] and len(k) == 2, k
    pg.click('.t-heading_2 .txt', position={'x': 3, 'y': 8}); pg.keyboard.press('Home'); pg.keyboard.type('#'); pg.wait_for_timeout(500)
    k = kinds(); print(k); assert k[1] == ['t-heading_1', 'Mon titre'], k
    # boutons dans la barre de sélection
    pg.click('.t-quote .txt', click_count=3); pg.wait_for_timeout(500)
    pg.click('.fmt-bar button[title^="REDACTED"]'); pg.wait_for_timeout(500)
    assert pg.locator('.t-quote .c-expunged').count() == 1
    pg.click('.t-quote .txt', click_count=3); pg.wait_for_timeout(300)
    pg.click('.fmt-bar button[title^="Surlignage noir"]'); pg.wait_for_timeout(500)
    assert pg.locator('.t-quote .c-redacted').count() >= 1
    print('erreurs', errs); assert not errs; print('OK'); b.close()
