"""P.CM.S. un jour sans cours : soleil, bande horaire, pluie datée, 4 périodes (météo simulée côté navigateur)."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
REPORT = json.load(open(os.environ.get('REPORT', '/tmp/report_free.json')))
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(viewport={'width': int(os.environ.get('W', 1100)), 'height': 1400}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    pid = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'P.CM.S.'})).json()['id']
    pg.goto(B + '/#/page/' + pid); pg.wait_for_timeout(800)
    pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input'); pg.fill('[data-ampl] input', '/p.cm.s'); pg.keyboard.press('Enter'); pg.wait_for_timeout(2000)
    pg.route(f'**/api/pcms/{pid}*', lambda rt: rt.fulfill(json=REPORT) if rt.request.method == 'GET' else rt.continue_())
    pg.keyboard.press('Escape'); pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector('.mono-hours', timeout=8000)
    t = pg.inner_text('.mono-day')
    assert 'Lever 8 h 38' in t and 'Coucher 16 h 39' in t and '8 h 01 de jour' in t, t[:300]
    assert pg.locator('.mh').count() == 16 and pg.locator('.mono-periods .mono-trip').count() == 4
    assert '11 h–14 h' in t and 'Meilleur créneau' in t and 'Brouillard' in t and 'Gel' in t, t
    assert [x for x in ['Matin', 'Midi', 'Après-midi', 'Soirée'] if x in t] == ['Matin', 'Midi', 'Après-midi', 'Soirée']
    assert 'Prochaine période' in pg.inner_text('.mono-head'), pg.inner_text('.mono-head')
    assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
    pg.screenshot(path=os.environ.get('SHOT', '/tmp/pcms_free.png'), full_page=True)
    assert not errs, errs
    br.close()
print('OK pcms_free')
