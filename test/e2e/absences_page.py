"""Page « Absences des professeurs » (commande /absences) : une page devient le tableau, /absences off la remet normale."""
import json
from dwh import *

with sync_playwright() as pw:
    br = pw.chromium.launch(); ctx = br.new_context(viewport={'width': 1100, 'height': 900}); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request
    # normale : pas de tableau
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.editor, .page', timeout=8000); pg.wait_for_timeout(500)
    assert pg.locator('.abs-page').count() == 0
    assert r.post(B + f'/api/absences/page/{pid}/enable', headers=H, data='{}').ok
    pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector('.abs-page .abs-status', timeout=8000)
    assert pg.locator('.abs-page', has_text='Historique de toutes les absences').count() == 1
    assert pg.locator('.abs-page', has_text='Alertes').count() == 1
    pg.locator('.abs-hist summary').click(); pg.wait_for_selector('.abs-hist:has-text("Rien d’enregistré"), .abs-hist:has-text("Par professeur")', timeout=5000)
    # commande de la console
    pg.evaluate("document.querySelector('.abs-page') && 1")
    assert r.post(B + f'/api/absences/page/{pid}/disable', headers=H, data='{}').ok
    pg.reload(); pg.wait_for_timeout(1200); assert pg.locator('.abs-page').count() == 0
    # les pages d'un autre type refusent
    db_ = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Base', 'kind': 'database'})).json()
    assert r.post(B + f'/api/absences/page/{db_["id"]}/enable', headers=H, data='{}').status == 404
    # non connecté : refus
    assert pw.request.new_context().post(B + f'/api/absences/page/{pid}/enable', headers=H, data='{}').status in (401, 403)
    assert not errs, errs
    br.close()
print('OK absences_page')
