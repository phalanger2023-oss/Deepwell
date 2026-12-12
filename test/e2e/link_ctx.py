"""Clic droit sur un lien : transformations ; page de statistiques : liste des liens suivis triable + détail."""
import sys, json, uuid; sys.path.insert(0, 'test/e2e')
from dwh import *
def link(t, u): return {'type': 'text', 'text': {'content': t, 'link': {'url': u}}, 'annotations': {}, 'plain_text': t, 'href': u}
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context(viewport={'width': 1300, 'height': 800}).new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request; u = uuid.uuid4().hex[:5]
    pg.route('**/api/linkmeta*', lambda route: route.fulfill(json={'title': 'Titre', 'site': 'S', 'icon': '', 'description': ''}))
    urls = ['https://exemple.org/a', 'https://exemple.org/b']
    bl = [{'id': f'a{u}{i}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('début '), link(x, x), rt(' fin')]}} for i, x in enumerate(urls)]
    r.put(B + f'/api/pages/{pid}/blocks', headers=H, data=json.dumps({'blocks': bl}))
    pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector(f'[data-id="a{u}0"] a'); pg.wait_for_timeout(800)
    def saved(i): return [b for b in r.get(B + f'/api/pages/{pid}').json()['blocks'] if b['id'] == f'a{u}{i}'][0]
    def menu(i):
        pg.locator(f'[data-id="a{u}{i}"] a').first.click(button='right'); pg.wait_for_selector('.ctx-menu'); return pg.locator('.ctx-menu button').all_inner_texts()
    t = menu(0); print(t); assert any('Mention' in x for x in t) and any('Texte brut' in x for x in t) and any('Marque-page' in x for x in t) and any('Intégration' in x for x in t)
    pg.locator('.ctx-menu button', has_text='Texte brut').click(); pg.wait_for_timeout(2500)
    s = saved(0)['content']['rich_text']; print([x['text']['content'] for x in s]); assert not any((x.get('text', {}).get('link')) for x in s) and 'https://exemple.org/a' in ''.join(x['text']['content'] for x in s)
    menu(1); pg.locator('.ctx-menu button', has_text='Marque-page').click(); pg.wait_for_timeout(2500)
    types = [b['type'] for b in r.get(B + f'/api/pages/{pid}').json()['blocks']]; print(types); assert 'bookmark' in types
    # suivi + statistiques
    pg.reload(); pg.wait_for_timeout(1200)
    for x in urls: r.put(B + '/api/admin/activity/links', headers=H, data=json.dumps({'page_id': pid, 'url': x, 'on': True}))
    for x, n in ((urls[0], 1), (urls[1], 3)):
        for k in range(n): r.post(B + '/api/activity/link', headers=H, data=json.dumps({'page_id': pid, 'url': x, 'via': 'ctrl' if k else 'clic'}))
    pg.reload(); pg.wait_for_selector('.block'); pg.evaluate("()=>1")
    pg.evaluate("""()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title==='Plus');b.click()}"""); pg.get_by_text('Statistiques de la page').first.click(); pg.wait_for_selector('.stats .st-card')
    if pg.locator('.stats .check input').is_checked(): pg.uncheck('.stats .check input')
    pg.wait_for_selector('.lk-item')
    rows = pg.locator('.lk-url').all_inner_texts(); print('rows', rows)
    pg.select_option('.lk-head select', 'clicks'); pg.wait_for_timeout(300); rows = pg.locator('.lk-url').all_inner_texts(); assert rows[0].endswith('/b'), rows
    pg.select_option('.lk-head select', 'none'); pg.wait_for_timeout(300); assert pg.locator('.lk-url').all_inner_texts()[0].endswith('/a')
    pg.locator('.lk-row').first.click(); pg.wait_for_selector('.lk-detail .db-table'); tx = pg.locator('.lk-detail .db-table').inner_text(); print(tx); assert 'Quand' in tx and 'Comment' in tx
    print('erreurs', errs); assert not errs; print('OK'); br.close()
