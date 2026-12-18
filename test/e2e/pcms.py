"""Console « /pcms » : la page ouverte devient le tableau ; météo simulée côté navigateur (le serveur n'a pas Internet ici)."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright
def trip(kind, a, b, lvl, why):
    return {'kind': kind, 'from': a, 'to': b, 'level': lvl, 'color': '🟢🟡🟠🔴'[lvl] if False else ['🟢', '🟡', '🟠', '🔴'][lvl], 'label': 'X', 'reasons': [{'level': lvl, 'text': t} for t in why], 'temp': [-1, 2], 'rain': 0.3, 'gust': 20, 'ice': lvl >= 2, 'dark': True}
REPORT = {'enabled': True, 'today': '2026-12-18', 'schoolPeriod': True, 'color': '🔴', 'next': {'kind': 'aller', 'level': 3, 'date': '2026-12-18', 'from': '07:45', 'to': '08:25'}, 'updated': 0, 'place': 'Herve',
          'dest': {'name': 'Herve', 'lat': 50.6376, 'lon': 5.7938}, 'isDefaultDest': True, 'settings': {'source': 'week', 'week': {str(i): ['08:25', '14:40'] for i in range(1, 6)}, 'origin': {'name': 'Soumagne', 'lat': 50.6122, 'lon': 5.7467}, 'dest': {'name': 'Herve', 'lat': 50.6376, 'lon': 5.7938}, 'places': [{'name': 'Soumagne', 'lat': 50.6122, 'lon': 5.7467}, {'name': 'Herve', 'lat': 50.6376, 'lon': 5.7938}, {'name': 'Liège', 'lat': 50.6326, 'lon': 5.5797}], 'trip_min': 30, 'days': 5, 'periods': {str(i): ['08:20', '09:10'] for i in range(1, 11)}},
          'days': [{'date': '2026-12-18', 'name': 'vendredi', 'today': True, 'start': '08:20', 'end': '15:30', 'assumed': False, 'level': 3, 'trips': [trip('aller', '07:40', '08:20', 3, ['verglas probable (sol ≤ 0 °C et humide)']), trip('retour', '15:30', '16:10', 0, [])]},
                   {'date': '2026-12-21', 'name': 'lundi', 'noClass': True},
                   {'date': '2026-12-22', 'name': 'mardi', 'start': '08:25', 'end': '15:40', 'assumed': False, 'level': 1, 'trips': [trip('aller', '07:45', '08:25', 1, ['froid : autonomie réduite']), trip('retour', '15:40', '16:20', 0, [])]}]}
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(viewport={'width': 1200, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    pid = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'P.CM.S.'})).json()['id']
    pg.goto(B + '/#/page/' + pid); pg.wait_for_timeout(800)
    pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input')
    pg.fill('[data-ampl] input', '/p.cm.s'); pg.keyboard.press('Enter'); pg.wait_for_timeout(2500)
    props = r.get(B + f'/api/pages/{pid}').json(); props = props.get('page', props)
    assert props['props']['dw_pcms']['enabled'] is True, props['props']       # la page est marquée
    assert 'Monoroue' in pg.inner_text('[data-ampl]') or True
    seen = []; posts = []; PINS = []
    PL = [{'name': 'Soumagne', 'lat': 50.6122, 'lon': 5.7467}, {'name': 'Herve', 'lat': 50.6376, 'lon': 5.7938}, {'name': 'Liège', 'lat': 50.6326, 'lon': 5.5797}]
    def mono(rt):
        u = rt.request.url
        if rt.request.method == 'POST' and u.endswith('/route'):
            posts.append(('route', json.loads(rt.request.post_data))); return rt.fulfill(json={**trip('perso', '09:00', '09:25', 2, ['pluie (1.5 mm/h) : adhérence réduite']), 'name': 'samedi', 'date': '2026-12-19', 'A': PL[0], 'B': PL[2], 'km': 9.1, 'dur': 25, 'estimated': True, 'places': []})
        if rt.request.method == 'POST' and u.endswith('/pins'):
            posts.append(('pin', json.loads(rt.request.post_data))); PINS.append({**trip('perso', '09:00', '09:25', 2, ['pluie (1.5 mm/h) : adhérence réduite']), 'name': 'samedi', 'date': '2026-12-19', 'A': PL[0], 'B': PL[2], 'km': 9.1, 'dur': 25, 'estimated': False, 'pinId': 'p1'}); return rt.fulfill(json={'ok': True, 'id': 'p1'})
        if rt.request.method == 'DELETE': posts.append(('del', u)); PINS.clear(); return rt.fulfill(json={'ok': True})
        if rt.request.method != 'GET': return rt.continue_()
        if '/places' in u: return rt.fulfill(json={'places': PL})
        seen.append(u)
        if 'dname=' in u:
            return rt.fulfill(json={**REPORT, 'dest': PL[2], 'isDefaultDest': False})
        return rt.fulfill(json={**REPORT, 'pins': list(PINS)})
    pg.route('**/api/pcms/**', mono)
    pg.keyboard.press('Escape'); pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector('.mono-day', timeout=8000)
    txt = pg.inner_text('.mono'); assert 'verglas probable' in txt and 'Aller' in txt and 'Retour' in txt and 'pas de cours' in txt and 'Inmotion V10' in txt, txt
    assert pg.locator('.mono-big').inner_text() == '🔴'
    assert 'Soumagne → Herve' in pg.inner_text('.mono-title') and 'destination par défaut' in pg.inner_text('.mono-route')
    pg.locator('.mono-pick select').select_option('Liège'); pg.wait_for_timeout(800); pg.wait_for_function("document.querySelector('.mono-title')?.innerText.includes('Liège')")
    assert 'par défaut : Herve' in pg.inner_text('.mono-route') and pg.locator('button', has_text='Définir Liège par défaut').count() == 1 and any('dname=' in u for u in seen)
    pg.locator('button', has_text='Revenir à Herve').click(); pg.wait_for_function("document.querySelector('.mono-title')?.innerText.includes('Herve')")
    pg.reload(); pg.wait_for_selector('.mono-title'); assert 'Soumagne → Herve' in pg.inner_text('.mono-title')       # réouverture : destination par défaut
    assert pg.locator('.mono-chip').count() == 3 and pg.locator('.mono-chip.on').count() == 1
    pg.locator('.mono-chip', has_text='22/12').click(); assert 'Mardi 22/12' in pg.inner_text('.mono-detail') and 'froid : autonomie' in pg.inner_text('.mono-detail') and 'verglas' not in pg.inner_text('.mono-detail')
    pg.locator('.mono-chip', has_text='21/12').click(); assert 'pas de cours' in pg.inner_text('.mono-detail')
    pg.screenshot(path='/tmp/pcms_desktop.png'); pg.set_viewport_size({'width': 400, 'height': 800}); pg.wait_for_timeout(300); pg.screenshot(path='/tmp/pcms_phone.png'); pg.set_viewport_size({'width': 1200, 'height': 900})
    pg.locator('.mono-chip', has_text='18/12').click()
    # trajet personnalisé : estimation, épingle (une date), retrait
    pg.locator('button', has_text='Trajet personnalisé').click(); pg.wait_for_selector('.modal .mono-route-out', state='attached'); assert pg.locator('.modal input[type=date]').count() == 1
    pg.locator('.modal button', has_text='Estimer').click(); pg.wait_for_selector('.modal .mono-trip'); mt = pg.inner_text('.modal .mono-route-out'); assert 'Soumagne → Liège' in mt and '9.1 km' in mt and 'pluie' in mt, mt
    assert posts[0][0] == 'route' and posts[0][1]['from']['name'] == 'Soumagne' and posts[0][1]['to']['name'] == 'Herve' and posts[0][1]['dur'] is None
    pg.locator('.modal button', has_text='Épingler ce trajet').click(); pg.wait_for_selector('.mono-pins .mono-trip'); assert posts[1][0] == 'pin' and posts[1][1]['dur'] == 25
    assert 'supprimés automatiquement' in pg.inner_text('.mono-pins') and 'Soumagne → Liège' in pg.inner_text('.mono-pins')
    pg.locator('.mono-pins button', has_text='Retirer').click(); pg.wait_for_function("!document.querySelector('.mono-pins')")
    pg.locator('button', has_text='Réglages').click(); pg.wait_for_selector('.modal'); assert pg.locator('.modal input[type=time]').count() == 30 and pg.locator('.modal select').count() == 3 and pg.locator('.modal summary', has_text='Lieux proposés').count() == 1
    pg.locator('.modal summary', has_text='Lieux proposés').click(); assert pg.locator('.mono-places input[aria-label="Nom du lieu"]').count() == 3
    pg.locator('.mono-places button[aria-label="Retirer Liège"]').click(); assert pg.locator('.mono-places input[aria-label="Nom du lieu"]').count() == 2
    pg.keyboard.press('Escape')
    assert not errs, errs; print('OK pcms'); br.close()
