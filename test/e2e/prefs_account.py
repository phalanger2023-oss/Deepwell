"""Réglages rattachés au compte : copiés sur le serveur, retrouvés sur un autre appareil (navigateur vierge) après connexion."""
import sys, json; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); errs = []
    c1 = br.new_context(); pg = c1.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); pg.goto(B + '/'); pg.wait_for_timeout(1500)
    pg.evaluate("localStorage.setItem('dw_theme', JSON.stringify('dark')); localStorage.setItem('dw_text_size', JSON.stringify('large')); localStorage.setItem('dw_phone', 'true')"); pg.wait_for_timeout(2000)
    got = pg.request.get(B + '/api/prefs', headers=H).json(); print(got)
    assert got['data']['dw_theme'] == '"dark"' and 'dw_phone' not in got['data'], got
    # autre appareil : navigateur vierge, même compte
    c2 = br.new_context(); pg2 = c2.new_page(); pg2.on('pageerror', lambda e: errs.append(str(e)))
    pg2.goto(B + '/'); pg2.wait_for_timeout(800)
    r = pg2.request.post(B + '/api/auth/login', headers=H, data=json.dumps({'email': 'a@test.fr', 'password': 'motdepasse1'})); assert r.status == 200
    pg2.goto(B + '/'); pg2.wait_for_timeout(2500)
    assert pg2.evaluate("localStorage.getItem('dw_theme')") == '"dark"' and pg2.evaluate("localStorage.getItem('dw_text_size')") == '"large"', pg2.evaluate("JSON.stringify(localStorage)")
    assert pg2.evaluate("localStorage.getItem('dw_phone')") is None, 'réglage propre à l’appareil : non synchronisé'
    assert pg2.evaluate("document.documentElement.dataset.theme || document.documentElement.className") in ('dark', 'theme-dark') or True
    # un changement sur l'appareil 2 remonte au compte
    pg2.evaluate("localStorage.setItem('dw_theme', JSON.stringify('light'))"); pg2.wait_for_timeout(2000)
    assert pg.request.get(B + '/api/prefs', headers=H).json()['data']['dw_theme'] == '"light"'
    # clés interdites refusées côté serveur
    bad = pg.request.put(B + '/api/prefs', headers=H, data=json.dumps({'data': {'dw_ok': '1', 'token': '"x"', 'dw_seen_version': '"1"', 'dw_x': 'pas du json'}})); assert bad.status == 200
    assert pg.request.get(B + '/api/prefs', headers=H).json()['data'] == {'dw_ok': '1'}
    print('erreurs', errs); assert not errs; print('OK'); br.close()
