"""Couleur du texte / surlignage : petit menu en grilles ; la dernière couleur est proposée en haut."""
import sys, json, uuid; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request; u = uuid.uuid4().hex[:5]
    assert r.put(B + f'/api/pages/{pid}/blocks', headers=H, data=json.dumps({'blocks': [{'id': f'a{u}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Bonjour le monde')]}}]})).status == 200
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector(f'[data-id="a{u}"]', timeout=8000); pg.wait_for_timeout(800)
    def sel():
        pg.evaluate("""(u) => { const a = document.querySelector(`[data-id="a${u}"] .txt`); a.focus(); const r = document.createRange(); r.selectNodeContents(a); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange')); }""", u); pg.wait_for_timeout(300)
    sel(); pg.locator('.fmt-bar button[aria-label^="Couleur"], .fmt-bar button[title^="Couleur"]').first.click(); pg.wait_for_selector('.cp-grid')
    assert pg.locator('.cp-tile').count() == 20, pg.locator('.cp-tile').count()  # « dernière couleur » dépend désormais des réglages du compte (synchronisés)
    pg.locator('.cp-tile[title="Texte rouge"]').click(); assert pg.locator(f'[data-id="a{u}"] [data-c="red"]').count() == 1; pg.wait_for_timeout(2500)
    txt = r.get(B + f'/api/pages/{pid}').json()['blocks']; b = [x for x in txt if x['id'] == f'a{u}'][0]; print(json.dumps(b['content'])[:400]); assert 'red' in json.dumps(b['content']['rich_text'])
    sel(); pg.locator('.fmt-bar button[aria-label^="Couleur"], .fmt-bar button[title^="Couleur"]').first.click(); pg.wait_for_selector('.cp-last'); assert 'rouge' in pg.locator('.cp-last').inner_text().lower()
    print('erreurs', errs); assert not errs; print('OK'); br.close()
