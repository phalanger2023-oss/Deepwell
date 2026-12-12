"""Calendrier : clic droit sur un élément -> menu (changer la date, renommer, supprimer…)."""
import sys, json; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    db = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Agenda ctx', 'kind': 'database'})).json()['id']
    schema = {'Name': {'id': 'title', 'name': 'Name', 'type': 'title', 'title': {}}, 'Date': {'id': 'dt', 'name': 'Date', 'type': 'date', 'date': {}}}
    r.patch(B + f'/api/pages/{db}', headers=H, data=json.dumps({'schema': schema, 'views': [{'id': 'v-cal', 'name': 'Calendrier', 'type': 'calendar', 'date_prop': 'Date'}]}))
    pg.goto(B + '/#/page/' + db); pg.wait_for_selector('.cal-cell', timeout=8000); pg.wait_for_timeout(600)
    cells = pg.locator('.cal-cell:not(.other)'); d1, d2 = cells.nth(9).get_attribute('data-day'), cells.nth(14).get_attribute('data-day')
    cells.nth(9).hover(); cells.nth(9).locator('.cal-plus').click(); pg.wait_for_selector('input.input[placeholder^="Titre"]'); pg.fill('input.input[placeholder^="Titre"]', 'Devoir X'); pg.get_by_role('button', name='Créer').click(); pg.wait_for_timeout(1500)
    it = pg.locator(f'.cal-cell[data-day="{d1}"] .cal-item'); assert it.count() == 1
    it.first.click(button='right'); pg.wait_for_selector('.ctx-menu, .pop-menu, [class*=menu]:has-text("Changer la date")', timeout=4000)
    pg.get_by_text('Changer la date…').click(); pg.wait_for_timeout(400)
    inp = pg.locator('.modal input, dialog input, input.input').last; inp.fill('1999-13-45'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    assert pg.locator(f'.cal-cell[data-day="{d1}"] .cal-item').count() == 1, 'date invalide : rien ne bouge'
    pg.locator(f'.cal-cell[data-day="{d1}"] .cal-item').first.click(button='right'); pg.get_by_text('Changer la date…').click(); pg.wait_for_timeout(400)
    inp = pg.locator('.modal input, dialog input, input.input').last; inp.fill(d2); pg.keyboard.press('Enter'); pg.wait_for_timeout(1200)
    assert pg.locator(f'.cal-cell[data-day="{d2}"] .cal-item').count() == 1 and pg.locator(f'.cal-cell[data-day="{d1}"] .cal-item').count() == 0, 'élément déplacé'
    pg.locator(f'.cal-cell[data-day="{d2}"] .cal-item').first.click(button='right'); pg.get_by_text('Supprimer', exact=True).click(); pg.wait_for_timeout(400)
    pg.get_by_role('button', name='Confirmer').click(); pg.wait_for_timeout(1000)
    assert pg.locator('.cal-item').count() == 0, 'supprimé'
    print('erreurs', errs); assert not errs; print('OK'); br.close()
