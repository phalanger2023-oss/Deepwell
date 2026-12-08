"""Calendrier d'une base : le « + » d'un jour ouvre la même fenêtre que le Kanban (titre, modèle, propriétés au choix), le jour est imposé."""
import sys, json; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    db = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Agenda test', 'kind': 'database'})).json()['id']
    schema = {'Name': {'id': 'title', 'name': 'Name', 'type': 'title', 'title': {}},
              'Date': {'id': 'dt', 'name': 'Date', 'type': 'date', 'date': {}},
              'Matière': {'id': 'mt', 'name': 'Matière', 'type': 'select', 'select': {'options': [{'id': 'o1', 'name': 'Maths', 'color': 'blue'}, {'id': 'o2', 'name': 'Français', 'color': 'red'}]}},
              'Fait': {'id': 'fa', 'name': 'Fait', 'type': 'checkbox', 'checkbox': {}}}
    assert r.patch(B + f'/api/pages/{db}', headers=H, data=json.dumps({'schema': schema, 'views': [{'id': 'v-cal', 'name': 'Calendrier', 'type': 'calendar', 'date_prop': 'Date'}]})).status == 200
    pg.goto(B + '/#/page/' + db); pg.wait_for_selector('.cal-cell', timeout=8000); pg.wait_for_timeout(600)
    cell = pg.locator('.cal-cell:not(.other)').nth(9); day = cell.get_attribute('data-day')
    cell.hover(); cell.locator('.cal-plus').click(); pg.wait_for_selector('.create-form', timeout=5000)
    labels = pg.locator('.create-form .create-field > span').all_inner_texts(); print(labels)
    assert 'Matière' in labels and 'Fait' in labels and 'Date' not in labels, labels
    pg.fill('input.input[placeholder^="Titre"]', 'Contrôle de maths')
    pg.locator('.create-form .create-field', has_text='Matière').locator('select, .select-btn, [role=combobox], .pe-select, button').first.click(); pg.wait_for_timeout(300)
    pg.get_by_text('Maths', exact=True).last.click(); pg.wait_for_timeout(300)
    pg.locator('.create-form .create-field', has_text='Fait').locator('input[type=checkbox]').check()
    pg.get_by_role('button', name='Créer').click(); pg.wait_for_timeout(1500)
    rows = [x for x in r.get(B + f'/api/pages/{db}/rows').json()] if False else None
    ch = r.get(B + f'/api/pages/{db}/children').json() if False else None
    item = pg.locator(f'.cal-cell[data-day="{day}"] .cal-item'); assert item.count() == 1, 'élément dans le bon jour'
    print(item.inner_text())
    print('erreurs', errs); assert not errs; print('OK'); br.close()
