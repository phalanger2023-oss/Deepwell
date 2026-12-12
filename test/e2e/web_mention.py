"""Liens web : un lien nu s'affiche comme une mention (logo + titre) sans changer la donnée ; un lien au texte personnalisé reste un lien."""
import sys, json, uuid; sys.path.insert(0, 'test/e2e')
from dwh import *
PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
def link(t, u): return {'type': 'text', 'text': {'content': t, 'link': {'url': u}}, 'annotations': {}, 'plain_text': t, 'href': u}
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(); ctx.grant_permissions(['clipboard-read', 'clipboard-write']); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request; u = uuid.uuid4().hex[:5]
    pg.route('**/api/linkmeta*', lambda route: route.fulfill(json={'title': 'Titre du site', 'site': 'Site', 'icon': PX, 'description': ''}))
    rich = [rt('Voir '), link('https://exemple.org/page', 'https://exemple.org/page'), rt(' et '), link('cliquez ici', 'https://autre.org/x'), rt(' fin')]
    assert r.put(B + f'/api/pages/{pid}/blocks', headers=H, data=json.dumps({'blocks': [{'id': f'a{u}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': rich}}]})).status == 200
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector(f'[data-id="a{u}"] a.web-mention .wm-ico', timeout=8000); pg.wait_for_timeout(800)
    blk = pg.locator(f'[data-id="a{u}"]')
    assert blk.locator('a.web-mention').count() == 1 and 'Titre du site' in blk.locator('a.web-mention').inner_text()
    assert blk.locator('a:not(.web-mention)').count() == 1 and 'cliquez ici' in blk.inner_text(), 'le lien au texte personnalisé reste un lien'
    # édition d'un autre mot : la donnée du lien nu reste identique (texte = adresse)
    blk.click(); pg.keyboard.press('End'); pg.keyboard.type(' !'); pg.wait_for_timeout(2500)
    saved = [b for b in r.get(B + f'/api/pages/{pid}').json()['blocks'] if b['id'] == f'a{u}'][0]['content']['rich_text']
    bare = [x for x in saved if (x.get('text', {}).get('link') or {}).get('url') == 'https://exemple.org/page']
    assert bare and bare[0]['text']['content'] == 'https://exemple.org/page', saved
    assert any(x['text']['content'] == 'cliquez ici' for x in saved if x.get('text'))
    # collage d'une adresse : mention d'emblée
    pg.evaluate("navigator.clipboard.writeText('https://nouveau.example.com/a')")
    pg.keyboard.press('End'); pg.keyboard.press('Control+v'); pg.wait_for_timeout(900)
    assert blk.locator('a.web-mention').count() == 2, blk.inner_html()[:400]
    print('erreurs', errs); assert not errs; print('OK'); br.close()
