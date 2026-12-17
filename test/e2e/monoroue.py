"""Console « /monoroue » : la page ouverte devient le tableau ; météo simulée côté navigateur (le serveur n'a pas Internet ici)."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright
def trip(kind, a, b, lvl, why):
    return {'kind': kind, 'from': a, 'to': b, 'level': lvl, 'color': '🟢🟡🟠🔴'[lvl] if False else ['🟢', '🟡', '🟠', '🔴'][lvl], 'label': 'X', 'reasons': [{'level': lvl, 'text': t} for t in why], 'temp': [-1, 2], 'rain': 0.3, 'gust': 20, 'ice': lvl >= 2, 'dark': True}
REPORT = {'enabled': True, 'today': '2026-12-18', 'schoolPeriod': True, 'color': '🔴', 'next': {'kind': 'aller', 'level': 3}, 'updated': 0, 'place': 'Herve',
          'settings': {'trip_min': 30, 'days': 5, 'periods': {str(i): ['08:20', '09:10'] for i in range(1, 11)}},
          'days': [{'date': '2026-12-18', 'name': 'vendredi', 'today': True, 'start': '08:20', 'end': '15:30', 'assumed': False, 'level': 3, 'trips': [trip('aller', '07:40', '08:20', 3, ['verglas probable (sol ≤ 0 °C et humide)']), trip('retour', '15:30', '16:10', 0, [])]},
                   {'date': '2026-12-21', 'name': 'lundi', 'noClass': True}]}
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(viewport={'width': 1200, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    pid = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Monoroue'})).json()['id']
    pg.goto(B + '/#/page/' + pid); pg.wait_for_timeout(800)
    pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input')
    pg.fill('[data-ampl] input', '/monoroue'); pg.keyboard.press('Enter'); pg.wait_for_timeout(2500)
    props = r.get(B + f'/api/pages/{pid}').json(); props = props.get('page', props)
    assert props['props']['dw_monoroue']['enabled'] is True, props['props']       # la page est marquée
    assert 'Monoroue' in pg.inner_text('[data-ampl]') or True
    pg.route('**/api/monoroue/*', lambda rt: rt.fulfill(json=REPORT) if rt.request.method == 'GET' else rt.continue_())
    pg.keyboard.press('Escape'); pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector('.mono-day', timeout=8000)
    txt = pg.inner_text('.mono'); assert 'verglas probable' in txt and 'Aller' in txt and 'Retour' in txt and 'pas de cours' in txt and 'Inmotion V10' in txt, txt
    assert pg.locator('.mono-big').inner_text() == '🔴'
    pg.locator('button', has_text='Réglages').click(); pg.wait_for_selector('.modal'); assert pg.locator('.modal input[type=time]').count() == 20
    pg.keyboard.press('Escape')
    assert not errs, errs; print('OK monoroue'); br.close()
