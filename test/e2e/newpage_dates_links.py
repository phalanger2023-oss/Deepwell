"""Modèle : @Aujourd'hui / @Maintenant remplacés à la CRÉATION ; « Nouvelle ligne » avec modèle par défaut ouvre la page ; flèches -> <- ; un seul lien par page cible."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
TM = lambda k: {'type': 'mention', 'mention': {'type': 'template_mention', 'template_mention': {'type': 'template_mention_date', 'template_mention_date': k}}, 'annotations': {}, 'plain_text': '@' + k}
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1300, 'height': 850}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request; U = uuid.uuid4().hex[:6]
    post = lambda path, d=None: r.post(B + path, headers=H, data=json.dumps(d or {})).json()
    # --- un seul lien par page cible ---
    host = post('/api/pages', {'title': 'Hôte'}); child = post('/api/pages', {'parent_id': host['id'], 'title': 'Enfant'})
    blk = lambda i: {'id': f'cp{i}{U}', 'parent_id': None, 'type': 'child_page', 'content': {'title': 'Enfant', 'page_id': child['id']}}
    assert r.put(B + f"/api/pages/{host['id']}/blocks", headers=H, data=json.dumps({'blocks': [blk(1), blk(2), blk(3)]})).status == 200
    got = r.get(B + f"/api/pages/{host['id']}").json(); bl = got.get('blocks') or got['page']['blocks']
    print([x['type'] for x in bl]); assert [x['type'] for x in bl] == ['child_page', 'paragraph', 'paragraph']
    assert bl[1]['content']['rich_text'][0]['mention']['page']['id'] == child['id']
    # --- modèle avec @Aujourd'hui et @Maintenant ---
    db = post('/api/pages', {'title': 'Cours', 'kind': 'database'})
    schema = {'Name': {'id': 'title', 'name': 'Name', 'type': 'title', 'title': {}}}
    assert r.patch(B + f"/api/pages/{db['id']}", headers=H, data=json.dumps({'schema': schema, 'views': [{'id': 'v1', 'name': 'Table', 'type': 'table'}]})).status == 200
    tpl = post(f"/api/pages/{db['id']}/templates", {'title': 'Cours du jour'})
    tb = [{'id': f't1{U}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Date : '), TM('today'), rt(' / '), TM('now')]}}]
    assert r.put(B + f"/api/pages/{tpl['id']}/blocks", headers=H, data=json.dumps({'blocks': tb})).status == 200
    pr = r.get(B + f"/api/pages/{db['id']}").json(); props = dict(pr.get('props') or pr.get('page', {}).get('props') or {}); props['dw_default_template'] = tpl['id']
    assert r.patch(B + f"/api/pages/{db['id']}", headers=H, data=json.dumps({'props': props})).status == 200
    pg.goto(B + '/#/page/' + db['id']); pg.wait_for_selector('.dbv-tools', timeout=8000); pg.wait_for_timeout(500)
    pg.click('.dbv-tools button:has-text("Nouvelle ligne")'); pg.wait_for_timeout(1500)
    kids = r.get(B + f"/api/pages/{db['id']}").json()['children']; assert len(kids) >= 1, kids
    new = next(k for k in kids if k['id'] != tpl['id'] and k.get('kind', 'page') != 'template'); full = r.get(B + f"/api/pages/{new['id']}").json(); fb = full.get('blocks') or full['page']['blocks']
    rts = fb[0]['content']['rich_text']; dates = [x for x in rts if x['type'] == 'mention' and x['mention']['type'] == 'date']; print('DATES', [d['mention']['date']['start'] for d in dates])
    assert len(dates) == 2 and len(dates[0]['mention']['date']['start']) == 10 and 'T' in dates[1]['mention']['date']['start'], dates
    assert pg.locator('.peek, .peek-panel, [class*=peek]').count() >= 1 or '/page/' + new['id'] in pg.url, 'page ouverte directement'
    # clic droit : menu des modèles
    pg.keyboard.press('Escape'); pg.goto(B + '/#/page/' + db['id']); pg.wait_for_selector('.dbv-tools'); pg.wait_for_timeout(400)
    pg.click('.dbv-tools button:has-text("Nouvelle ligne")', button='right'); pg.wait_for_timeout(400); assert 'Cours du jour' in pg.inner_text('body'), 'menu des modèles'
    # --- flèches ---
    ar = post('/api/pages', {'title': 'Flèches'}); assert r.put(B + f"/api/pages/{ar['id']}/blocks", headers=H, data=json.dumps({'blocks': [{'id': f'ar{U}', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('x')]}}]})).status == 200
    pg.keyboard.press('Escape'); pg.goto(B + '/#/page/' + ar['id']); pg.reload(); pg.wait_for_selector('.editor .txt', timeout=8000); pg.wait_for_timeout(600)
    pg.locator('.editor .txt').first.click(); pg.keyboard.press('End'); pg.keyboard.type(' a->b c<-d e<->f'); pg.wait_for_timeout(300)
    t = pg.locator('.editor').inner_text(); print('FL', repr(t[-30:])); assert 'a→b c←d e↔f' in t
    print('erreurs', errs); assert not errs; print('OK'); b.close()
