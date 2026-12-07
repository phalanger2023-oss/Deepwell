"""Sélection de texte sur plusieurs blocs → liste à puces / numérotée / à cocher, dans l'ordre de la page."""
import sys, json; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request
    import uuid; u = uuid.uuid4().hex[:5]
    blocks = [{'id': f'{k}{u}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt(t)]}} for k, t in zip('abcd', ['Alpha', 'Bravo', 'Charlie', 'Delta'])]
    assert r.put(B + f'/api/pages/{pid}/blocks', headers=H, data=json.dumps({'blocks': blocks})).status == 200
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector(f'[data-id="a{u}"]', timeout=8000); pg.wait_for_timeout(800)
    def select_abc():
        pg.evaluate("""(u) => { const a = document.querySelector(`[data-id="a${u}"] .txt`), c = document.querySelector(`[data-id="c${u}"] .txt`); a.focus();
          const r = document.createRange(); r.setStart(a.firstChild, 1); r.setEnd(c.firstChild, 3); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange')); }""", u)
        pg.wait_for_timeout(300)
    def pick(label):
        pg.locator('.fmt-bar button[aria-label^="Mettre les blocs"]').click(); pg.wait_for_timeout(200)
        pg.locator('.fmt-pop .fp-item', has_text=label).click(); pg.wait_for_timeout(500)
    types = lambda: [b['type'] for b in r.get(B + f'/api/pages/{pid}').json()['blocks'] if b['id'][1:] == u]
    select_abc(); pick('Liste numérotée'); pg.wait_for_timeout(1500)
    nums = pg.evaluate("[...document.querySelectorAll('.block.t-numbered_list_item .lead')].map(e => e.dataset.g)"); print(nums)
    assert nums[:3] == ['1.', '2.', '3.'], nums
    select_abc(); pick('Liste à cocher'); pg.wait_for_timeout(1500)
    select_abc(); pick('Liste à puces'); pg.wait_for_timeout(1500)
    assert types() == ['bulleted_list_item'] * 3 + ['paragraph'], types()
    texts = pg.evaluate("[...document.querySelectorAll('.block .txt')].slice(0,4).map(e => e.textContent)"); assert texts == ['Alpha', 'Bravo', 'Charlie', 'Delta'], texts
    print('erreurs', errs); assert not errs; print('OK'); br.close()
