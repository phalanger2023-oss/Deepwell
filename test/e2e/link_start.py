"""Bloc qui commence par un lien web : on peut placer le curseur devant (Début / clic à gauche) et écrire avant."""
import sys, json, uuid; sys.path.insert(0, 'test/e2e')
from dwh import *
def link(t, u): return {'type': 'text', 'text': {'content': t, 'link': {'url': u}}, 'annotations': {}, 'plain_text': t, 'href': u}
pop = []
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context().new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request; u = uuid.uuid4().hex[:5]
    pg.context.on('page', lambda q: pop.append(q))
    pg.route('**/api/linkmeta*', lambda route: route.fulfill(json={'title': 'Titre', 'site': 'S', 'icon': '', 'description': ''}))
    for i, rich in enumerate([[link('https://exemple.org/p', 'https://exemple.org/p'), rt(' suite')], [link('lien perso', 'https://exemple.org/q'), rt(' suite')]]):
        r.put(B + f'/api/pages/{pid}/blocks', headers=H, data=json.dumps({'blocks': [{'id': f'a{u}{i}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': rich}}]}))
        pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector(f'[data-id="a{u}{i}"] a', timeout=8000); pg.wait_for_timeout(800)
        pop.clear()
        blk = pg.locator(f'[data-id="a{u}{i}"] .txt'); blk.click(position={'x': 1, 'y': 8}); pg.keyboard.type('AVANT '); pg.wait_for_timeout(2500)
        assert not pop, ('ouvert', [q.url for q in pop])
        saved = [b for b in r.get(B + f'/api/pages/{pid}').json()['blocks'] if b['id'] == f'a{u}{i}'][0]['content']['rich_text']
        print(i, [x['text']['content'] for x in saved if x.get('text')])
        assert saved[0]['text']['content'].startswith('AVANT') and not saved[0]['text'].get('link'), saved
        assert any((x.get('text', {}).get('link') or {}).get('url', '').startswith('https://exemple.org/') for x in saved), 'le lien est conservé'
    print('erreurs', errs); assert not errs; print('OK'); br.close()
