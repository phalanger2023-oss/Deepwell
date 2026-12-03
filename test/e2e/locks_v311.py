"""Verrous 3.1.1 : réglage « mêmes codes », note, code récupérable (admin), reverrouiller, pas de champ password."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 800}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    call = lambda m, path, d=None: getattr(r, m)(B + path, headers=H, data=json.dumps(d or {}))
    a = call('post', '/api/pages', {'title': 'A'}).json(); c = call('post', '/api/pages', {'title': 'C'}).json()
    assert call('put', f"/api/pages/{a['id']}/lock", {'pin': 'abcd1', 'note': 'Journal perso'}).ok
    assert call('put', f"/api/pages/{c['id']}/lock", {'pin': 'abcd1'}).ok
    # sans réglage : débloquer A n'ouvre pas C
    assert call('post', f"/api/pages/{a['id']}/lock/unlock", {'pin': 'abcd1'}).ok
    assert call('get', f"/api/pages/{c['id']}").status == 423, 'C doit rester verrouillée'
    assert call('put', '/api/settings', {'lock_group_unlock': '1'}).ok
    assert call('get', f"/api/pages/{c['id']}").status == 200, 'groupé : C doit s ouvrir'
    assert call('put', '/api/settings', {'lock_group_unlock': '0'}).ok
    call('post', f"/api/pages/{a['id']}/lock/now")
    x = call('get', f"/api/pages/{a['id']}"); assert x.status == 423 and x.json().get('note') == 'Journal perso', x.text()
    assert call('get', f"/api/pages/{a['id']}/lock/code").status == 423
    call('post', f"/api/pages/{a['id']}/lock/unlock", {'pin': 'abcd1'})
    assert call('get', f"/api/pages/{a['id']}/lock/code").json()['code'] == 'abcd1'
    # UI : écran de code sans champ password + note visible
    call('post', f"/api/pages/{a['id']}/lock/now")
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.lock-screen'); pg.wait_for_timeout(400)
    assert pg.locator('.lock-screen input[type=password]').count() == 0 and 'Journal perso' in pg.inner_text('.lock-note')
    pg.fill('.lock-screen input', 'abcd1'); pg.keyboard.press('Enter'); pg.wait_for_selector('.lock-chip'); pg.wait_for_timeout(500)
    # clic droit sidebar : Reverrouiller ; « Afficher le code » seulement après la commande console
    def menu():
        pg.locator(f'.si[data-id="{a["id"]}"]').first.click(button='right'); pg.wait_for_timeout(300); return pg.inner_text('body')
    t = menu(); print('Reverrouiller' in t, 'Afficher le code' in t); assert 'Reverrouiller' in t and 'Afficher le code' not in t
    pg.keyboard.press('Escape')
    pg.evaluate("sessionStorage.setItem('dw_show_codes','1')")
    t = menu(); assert 'Afficher le code' in t
    pg.click('text=Afficher le code'); pg.wait_for_selector('.lock-code'); assert pg.inner_text('.lock-code') == 'abcd1'
    print('erreurs', errs); assert not errs; print('OK'); b.close()
