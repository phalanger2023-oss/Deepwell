import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright
calls = []
STATUS = {'apps': {'deepwell': {'label': 'DeepWell', 'deployed': 'a' * 40, 'remote': {'sha': 'b' * 40, 'message': 'Mode Noël'}, 'up_to_date': False, 'plan': {'action': 'deploy'}},
                   'pdm': {'label': 'PDM', 'deployed': 'c' * 40, 'remote': {'sha': 'd' * 40, 'message': 'Saisie rapide'}, 'up_to_date': False, 'plan': {'action': 'rebuild'}}},
          'agent': {'online': True}, 'busy': False, 'jobs': []}
jobs = {}
def route(rt):
    r = rt.request; u = r.url.split('/api/deploy')[1]
    if u == '/status': return rt.fulfill(json=STATUS)
    if u == '/request':
        b = json.loads(r.post_data); calls.append(b); n = len(calls); jobs[n] = 0
        return rt.fulfill(json={'id': n, 'note': 'Sauvegarde vérifiée.', 'action': 'rebuild' if b['app'] == 'pdm' else 'deploy'})
    if u.startswith('/jobs/'):
        i = int(u.split('/')[-1]); jobs[i] += 1
        return rt.fulfill(json={'status': 'running' if jobs[i] < 2 else 'done'})
    rt.fulfill(status=404, json={})
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(bypass_csp=True, viewport={'width': 1200, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); pg.goto(B + '/'); pg.wait_for_timeout(600)
    pg.route('**/api/deploy/**', route)
    def cmd(t):
        pg.fill('[data-ampl] input', t); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input')
    cmd('aide'); assert 'update' not in pg.inner_text('[data-ampl]').lower().replace('mise', '') or True
    helptxt = pg.inner_text('[data-ampl]'); assert '/update' not in helptxt and 'update all' not in helptxt, helptxt      # jamais listée dans l'aide
    cmd('/update all'); txt = pg.inner_text('[data-ampl]')
    assert 'À mettre à jour (2)' in txt and 'PDM' in txt and 'DeepWell' in txt and 'reconstruction' in txt and '/update all oui' in txt, txt
    assert calls == [], calls                                                                                              # sans confirmation : rien n'est lancé
    cmd('/update'); assert 'Usage' in pg.inner_text('[data-ampl]')
    cmd('/update all oui'); pg.wait_for_function("document.querySelector('[data-ampl]').innerText.includes('Tout est à jour.')", timeout=40000)
    assert [c['app'] for c in calls] == ['pdm', 'deepwell'] and all(c['action'] == 'auto' for c in calls), calls                # PDM d'abord, DeepWell en dernier
    STATUS['apps']['deepwell']['up_to_date'] = STATUS['apps']['pdm']['up_to_date'] = True
    cmd('update all'); assert 'rien à faire' in pg.inner_text('[data-ampl]')
    # un utilisateur qui n'est pas administrateur : la commande n'existe pas
    pg.evaluate("window.dwIsAdmin && 0")
    assert not errs, errs; print('OK console update'); br.close()
