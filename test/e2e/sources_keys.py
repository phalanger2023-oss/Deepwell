"""Ctrl+Alt+S : vérification des sources ; Ctrl+Alt+C / X : correcteur ; Ctrl+Alt+H et ? : liste des raccourcis."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1300, 'height': 850}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    import uuid; U = uuid.uuid4().hex[:6]
    page = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Synthèse'})).json()
    blocks = [
      {'id': 's1' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Voici mon avis.')]}},
      {'id': 's2' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Sadin, É. (2022). '), rt('L’ère de l’individu tyran', italic=True), rt('. Le Livre de poche.')]}},
      {'id': 's3' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Sadin É. (2022) Titre sans italique.')]}},
      {'id': 's4' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt("Bilteryst, A. (2013, 27 octobre). Trop d'enfants cassés dans les cours de récré. "), rt("L'Avenir", italic=True), rt(', 3.')]}},
    ]
    assert r.put(B + f"/api/pages/{page['id']}/blocks", headers=H, data=json.dumps({'blocks': blocks})).status == 200
    pg.goto(B + '/#/page/' + page['id']); pg.wait_for_selector('.editor .txt', timeout=8000); pg.wait_for_timeout(500)
    pg.click('.editor .txt >> nth=0'); pg.keyboard.press('Control+Alt+s'); pg.wait_for_selector('.modal .srcitem'); txt = pg.inner_text('.modal'); print(txt.replace('\n', ' | ')[:300])
    assert '2 conforme(s), 1 à corriger' in txt and pg.locator('.modal .srcitem').count() == 3 and 'Voici mon avis' not in txt
    assert 'Conforme au modèle' in txt and 'Livre' in txt and 'Article imprimé' in txt
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200); assert pg.locator('.modal').count() == 0
    # source fausse : proposition corrigée + « Remplacer dans le texte »
    page2 = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Fausse'})).json()
    bad = {'id': 'f1' + U, 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt("Bilteryst A. (2013, 27 Octobre) Trop d'enfants cassés dans les cours de récré. L'Avenir p. 3")]}}
    assert r.put(B + f"/api/pages/{page2['id']}/blocks", headers=H, data=json.dumps({'blocks': [bad]})).status == 200
    pg.goto(B + '/#/page/' + page2['id']); pg.wait_for_selector('.editor .txt', timeout=8000); pg.wait_for_timeout(500); pg.click('.editor .txt >> nth=0')
    pg.keyboard.press('Control+Alt+s'); pg.wait_for_selector('.modal .srcfix'); assert "L'Avenir, 3." in pg.inner_text('.modal .srcprop') and pg.locator('.modal .srcprop i').inner_text() == "L'Avenir"
    pg.click('.modal >> text=Remplacer dans le texte'); pg.wait_for_timeout(300); pg.keyboard.press('Escape'); pg.wait_for_timeout(2500)
    saved = r.get(B + f"/api/pages/{page2['id']}").json(); blk = [b_ for b_ in (saved.get('blocks') or saved.get('page', {}).get('blocks', [])) if b_['id'] == bad['id']][0]
    rts = blk['content']['rich_text']; print('SAUVE', [(x['plain_text'], x['annotations'].get('italic')) for x in rts])
    assert ''.join(x['plain_text'] for x in rts).endswith("L'Avenir, 3.") and any(x['annotations'].get('italic') and x['plain_text'] == "L'Avenir" for x in rts)
    pg.click('.editor .txt >> nth=0'); pg.keyboard.press('Control+Alt+s'); pg.wait_for_selector('.modal .srcitem'); assert 'Conforme au modèle' in pg.inner_text('.modal'); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.click('.editor .txt >> nth=0'); pg.keyboard.press('Control+Alt+p'); pg.wait_for_selector('.srcmemo'); pg.keyboard.press('Control+Alt+p'); pg.wait_for_timeout(200); assert pg.locator('.srcmemo').count() == 0
    pg.click('.editor .txt >> nth=0')
    pg.keyboard.press('Control+Alt+x'); pg.wait_for_timeout(200); sp = pg.evaluate("document.querySelector('.editor').spellcheck"); print('x', sp); assert sp is False
    pg.keyboard.press('Control+Alt+c'); pg.wait_for_timeout(200); sp = pg.evaluate("document.querySelector('.editor').spellcheck"); print('c', sp); assert sp is True
    pg.keyboard.press('Control+Alt+h'); pg.wait_for_selector('.modal dl.keys'); assert 'Ctrl + Alt + S' in pg.inner_text('.modal'); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.mouse.click(5, 5); pg.keyboard.press('?'); pg.wait_for_timeout(200); assert pg.locator('.modal').count() == 0  # plus de raccourci « ? »
    pg.click('.editor .txt >> nth=0'); pg.keyboard.type('?'); pg.wait_for_timeout(200); assert pg.locator('.modal').count() == 0
    print('erreurs', errs); assert not errs; print('OK'); b.close()
