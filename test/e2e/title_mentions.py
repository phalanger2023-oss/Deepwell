"""@ dans les titres : Maintenant/Aujourd'hui (repères dans un modèle, résolus à la création), classement par pertinence, clic sur une date du titre."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 800}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    post = lambda path, d=None: r.post(B + path, headers=H, data=json.dumps(d or {})).json()
    db = post('/api/pages', {'title': 'Base titres', 'kind': 'database'})
    for i in range(5): post('/api/pages', {'title': f'Maintenant plus tard {i}'})
    tpl = post(f"/api/pages/{db['id']}/templates", {'title': 'Cours'})
    pg.goto(B + '/#/page/' + tpl['id']); pg.wait_for_selector('h1.title'); pg.wait_for_timeout(600)
    pg.click('h1.title'); pg.keyboard.press('End'); pg.keyboard.type(' du @Maint'); pg.wait_for_timeout(900)
    first = pg.inner_text('.title-mention button.sel'); print(first.replace('\n', ' | ')); assert 'Maintenant' in first
    pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
    assert pg.locator('h1.title .atom-template_mention').count() == 1 and '@Maintenant' in pg.inner_text('h1.title')
    new = post(f"/api/pages/{db['id']}/from-template/{tpl['id']}", {})
    print(new['title']); assert '@Maintenant' not in new['title'] and 'T' in new['title'] or '20' in new['title']
    # page normale : @Hier dans le titre puis clic sur la date
    n = post('/api/pages', {'title': 'Normal'}); pg.goto(B + '/#/page/' + n['id']); pg.wait_for_selector('h1.title'); pg.click('h1.title'); pg.keyboard.type('Jour @Hier'); pg.wait_for_timeout(800)
    assert 'Hier' in pg.inner_text('.title-mention button.sel'); pg.keyboard.press('Enter'); pg.wait_for_timeout(600)
    pg.click('h1.title .atom-date'); pg.wait_for_selector('.modal'); assert pg.locator('.modal input[type=time]').count() >= 1
    pg.keyboard.press('Escape')
    print('erreurs', errs); assert not errs; print('OK'); b.close()
