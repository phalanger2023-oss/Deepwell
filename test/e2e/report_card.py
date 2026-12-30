"""Statut du serveur › carte « Rapport pour Claude » : sans Drive connecté, l'activation est refusée proprement ; l'aperçu du rapport est lisible."""
import sys, json
sys.path.insert(0, 'test/e2e')
from dwh import *
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(viewport={'width': 1200, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    st = r.get(B + '/api/admin/report').json(); assert st['enabled'] is False and st['drive'] is False, st
    res = r.post(B + '/api/admin/report', headers=H, data=json.dumps({'enabled': True})); assert res.status == 400, res.status
    prev = r.get(B + '/api/admin/report/preview'); assert prev.status == 200 and '# DeepWell — rapport serveur' in prev.text() and '## Alertes en cours' in prev.text()
    pg.goto(B + '/#/settings/server'); pg.wait_for_selector('.st-report'); pg.wait_for_timeout(800)
    assert 'Connecte d’abord ton Google Drive' in pg.locator('.st-report').inner_text() or 'configuré' in pg.locator('.st-report').inner_text(), pg.locator('.st-report').inner_text()
    pg.screenshot(path='/tmp/ui/report_card.png')
    assert not errs, errs
    print('OK rapport serveur'); br.close()
