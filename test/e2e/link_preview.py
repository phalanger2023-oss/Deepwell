"""Marque-page : logo du site + titre de la page (aperçu façon Notion), mémorisé dans le bloc."""
import sys, json, uuid; sys.path.insert(0, 'test/e2e')
from dwh import *
PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context().new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request; u = uuid.uuid4().hex[:5]; calls = []
    def meta(route):
        calls.append(route.request.url); route.fulfill(json={'url': 'https://exemple.org/a', 'host': 'exemple.org', 'title': 'Ma page de test', 'site': 'Site Démo', 'description': 'Une courte description.', 'icon': PX})
    pg.route('**/api/linkmeta*', meta)
    assert r.put(B + f'/api/pages/{pid}/blocks', headers=H, data=json.dumps({'blocks': [{'id': f'bk{u}', 'parent_id': None, 'type': 'bookmark', 'content': {'url': 'https://exemple.org/a', 'caption': []}}]})).status == 200
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.bookmark.rich .bm-ico', timeout=8000)
    card = pg.locator('.bookmark.rich').first
    assert 'Ma page de test' in card.inner_text() and 'Site Démo' in card.inner_text() and 'Une courte description.' in card.inner_text(), card.inner_text()
    assert card.locator('img.bm-ico').get_attribute('src').startswith('data:image/png')
    pg.wait_for_timeout(2500)
    saved = [b for b in r.get(B + f'/api/pages/{pid}').json()['blocks'] if b['id'] == f'bk{u}'][0]['content']; print(saved.get('meta', {}).get('title'))
    assert saved['meta']['title'] == 'Ma page de test' and saved['meta']['icon'].startswith('data:')
    n = len(calls); pg.reload(); pg.wait_for_selector('.bookmark.rich .bm-ico'); pg.wait_for_timeout(800)
    assert len(calls) == n, 'pas de nouvelle requête : les infos sont déjà dans le bloc'
    print('erreurs', errs); assert not errs; print('OK'); br.close()
