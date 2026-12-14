"""Calendrier : volet des épinglés (à la main + règles « et/ou »), visible aussi à sa date, sorties automatiques, côté au choix, tactile."""
import sys, json, datetime; sys.path.insert(0, 'test/e2e')
from dwh import *
today = datetime.date.today(); iso = lambda d: d.isoformat()
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(has_touch=True, viewport={'width': 1300, 'height': 900}); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    db = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Agenda épingles', 'kind': 'database'})).json()['id']
    opt = lambda *n: {'options': [{'id': f'o{i}', 'name': x, 'color': 'blue'} for i, x in enumerate(n)]}
    schema = {'Name': {'id': 'title', 'name': 'Name', 'type': 'title', 'title': {}}, 'Date': {'id': 'dt', 'name': 'Date', 'type': 'date', 'date': {}},
              'Type': {'id': 'ty', 'name': 'Type', 'type': 'select', 'select': opt('Devoir', 'Contrôle')}, 'Matière': {'id': 'mt', 'name': 'Matière', 'type': 'select', 'select': opt('Maths', 'Français')}}
    views = [{'id': 'v-cal', 'name': 'Calendrier', 'type': 'calendar', 'date_prop': 'Date'}]
    assert r.patch(B + f'/api/pages/{db}', headers=H, data=json.dumps({'schema': schema, 'views': views})).status == 200
    def mk(title, typ, mat, d):
        pid = r.post(B + '/api/pages', headers=H, data=json.dumps({'parent_id': db, 'title': title})).json()['id']
        props = {'Name': {'type': 'title', 'title': [rt(title)]}, 'Date': {'type': 'date', 'date': {'start': iso(d), 'end': None, 'time_zone': None}},
                 'Type': {'type': 'select', 'select': {'name': typ}}, 'Matière': {'type': 'select', 'select': {'name': mat}}}
        assert r.patch(B + f'/api/pages/{pid}', headers=H, data=json.dumps({'props': props})).status == 200; return pid
    A = mk('Devoir maths', 'Devoir', 'Maths', today); Bf = mk('Devoir français', 'Devoir', 'Français', today); C = mk('Contrôle maths', 'Contrôle', 'Maths', today)
    D = mk('Vieux devoir', 'Devoir', 'Maths', today - datetime.timedelta(days=2))
    titles = lambda: [t.strip() for t in pg.locator('.pin-item .pin-t').all_inner_texts()]
    pg.goto(B + '/#/page/' + db); pg.wait_for_selector('.cal-cell', timeout=8000); pg.wait_for_timeout(700)
    assert pg.locator('.pin-pane').count() == 1 and titles() == [], titles()
    # règle : Type = Devoir ET Matière = Maths (réglée par la fenêtre)
    pg.locator('.pin-head button', has_text='Règles').tap(); pg.wait_for_selector('.pin-rules')
    def cond(i, prop, val, join=None):
        if i: pg.locator('.pin-rules button', has_text='Ajouter une condition').tap()
        row = pg.locator('.pin-rule').nth(i)
        if join: row.locator('select').first.select_option(join)
        row.locator('select[aria-label="Propriété"]').select_option(prop); pg.wait_for_timeout(100)
        row.locator('select[aria-label="Valeur"]').select_option(val)
    pg.locator('.pin-rules button', has_text='Ajouter une condition').tap(); cond(0, 'Type', 'Devoir'); cond(1, 'Matière', 'Maths', 'and')
    pg.locator('.pin-rules-foot .primary').tap(); pg.wait_for_timeout(900)
    assert titles() == ['Devoir maths'], titles()                        # D est passé, B/C ne correspondent pas
    # visible aussi à sa date
    assert pg.locator(f'.cal-cell[data-day="{iso(today)}"] .cal-item', has_text='Devoir maths').count() == 1
    # épinglage à la main (tactile) de C
    pg.locator(f'.cal-cell[data-day="{iso(today)}"] .cal-item', has_text='Contrôle maths').locator('.cal-pin').tap(); pg.wait_for_timeout(900)
    assert sorted(titles()) == ['Contrôle maths', 'Devoir maths'], titles()
    # « ou » : ajoute Type = Contrôle OU … → Bf reste dehors
    # désépingler C à la main
    pg.locator('.pin-item', has_text='Contrôle maths').locator('.pin-off').tap(); pg.wait_for_timeout(900); assert titles() == ['Devoir maths']
    # retirer l'automatique A du volet (sans toucher à la règle) puis il reste dans la grille
    pg.locator('.pin-item', has_text='Devoir maths').locator('.pin-off').tap(); pg.wait_for_timeout(900); assert titles() == []
    assert pg.locator(f'.cal-cell[data-day="{iso(today)}"] .cal-item', has_text='Devoir maths').count() == 1
    # ses valeurs changent : l'exclusion s'oublie, il ne correspond plus -> reste hors du volet ; remettre -> revient
    def setmat(pid, m):
        cur = r.get(B + f'/api/pages/{pid}').json()['page']['props']; cur['Matière'] = {'type': 'select', 'select': {'name': m}}
        assert r.patch(B + f'/api/pages/{pid}', headers=H, data=json.dumps({'props': cur})).status == 200
    setmat(A, 'Français'); pg.reload(); pg.wait_for_selector('.cal-cell'); pg.wait_for_timeout(900); assert titles() == []
    setmat(A, 'Maths'); pg.reload(); pg.wait_for_selector('.cal-cell'); pg.wait_for_timeout(900); assert titles() == ['Devoir maths'], titles()
    # épinglé à la main puis les valeurs ne correspondent plus à la règle : reste (manuel) ; sa date passe : part
    pg.locator(f'.cal-cell[data-day="{iso(today)}"] .cal-item', has_text='Devoir français').locator('.cal-pin').tap(); pg.wait_for_timeout(900)
    assert sorted(titles()) == ['Devoir français', 'Devoir maths'], titles()
    cur = r.get(B + f'/api/pages/{Bf}').json()['page']['props']; cur['Date'] = {'type': 'date', 'date': {'start': iso(today - datetime.timedelta(days=1)), 'end': None, 'time_zone': None}}
    assert r.patch(B + f'/api/pages/{Bf}', headers=H, data=json.dumps({'props': cur})).status == 200
    pg.reload(); pg.wait_for_selector('.cal-cell'); pg.wait_for_timeout(900); assert titles() == ['Devoir maths'], titles()
    # côté + repli
    x = lambda sel: pg.locator(sel).bounding_box()['x']
    assert x('.pin-pane') > x('.cal-main'), 'à droite par défaut'
    pg.evaluate("localStorage.setItem('dw_pin_side','left'); window.dispatchEvent(new Event('dw-refresh-page'))"); pg.wait_for_timeout(900)
    assert x('.pin-pane') < x('.cal-main'), 'à gauche'
    pg.locator('.pin-toggle').first.tap(); pg.wait_for_timeout(500); assert pg.locator('.pin-pane.closed').count() == 1 and pg.locator('.pin-list').count() == 0
    pg.reload(); pg.wait_for_selector('.cal-cell'); pg.wait_for_timeout(700); assert pg.locator('.pin-pane.closed').count() == 1   # le repli est retenu
    pg.locator('.pin-toggle').first.tap(); pg.wait_for_timeout(500); assert titles() == ['Devoir maths']
    pg.screenshot(path='/tmp/dwpins.png')
    print('erreurs', errs); assert not errs, errs; print('OK pins'); br.close()
