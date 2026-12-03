"""Lignes de base de données : clic droit → Reverrouiller maintenant après déverrouillage ; la note du verrou est préremplie et modifiable ; écran du code avec la note."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 800}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    call = lambda m, path, d=None: getattr(r, m)(B + path, headers=H, data=json.dumps(d or {}))
    db = call('post', '/api/pages', {'title': 'Base L', 'kind': 'database'}).json()
    row = call('post', '/api/pages', {'title': 'Ligne secrete', 'parent_id': db['id']}).json()
    assert call('put', f"/api/pages/{row['id']}/lock", {'pin': 'abcd1', 'note': 'Journal intime'}).ok
    assert call('post', f"/api/pages/{row['id']}/lock/unlock", {'pin': 'abcd1'}).ok  # déverrouillée pour cette session
    pg.goto(B + '/#/page/' + db['id']); pg.wait_for_selector('text=Ligne secrete'); pg.wait_for_timeout(800)
    pg.locator('text=Ligne secrete').first.click(button='right'); pg.wait_for_timeout(500)
    menu = pg.inner_text('body'); print('Reverrouiller maintenant' in menu, 'la note' in menu)
    assert 'Reverrouiller maintenant' in menu and 'la note' in menu
    # la note est préremplie dans « Modifier »
    pg.click('text=Modifier le code, la durée ou la note'); pg.wait_for_selector('.modal textarea'); assert pg.input_value('.modal textarea') == 'Journal intime'
    pg.fill('.modal textarea', 'Journal intime v2'); pg.locator('.modal input').first.fill('abcd1'); pg.click('.modal button.primary'); pg.wait_for_timeout(800)
    assert call('get', f"/api/pages/{row['id']}/lock").json()['note'] == 'Journal intime v2'
    # reverrouiller
    pg.locator('text=Ligne secrete').first.click(button='right'); pg.wait_for_timeout(500); pg.click('text=Reverrouiller maintenant'); pg.wait_for_timeout(1000)
    x = call('get', f"/api/pages/{row['id']}"); assert x.status == 423 and x.json()['note'] == 'Journal intime v2', x.status
    pg.goto(B + '/#/page/' + row['id']); pg.wait_for_selector('.lock-screen'); assert 'Journal intime v2' in pg.inner_text('.lock-note')
    # puces sur la page ouverte : durée actuelle visible, modification, reverrouillage
    call('post', f"/api/pages/{row['id']}/lock/unlock", {'pin': 'abcd1'}); call('put', f"/api/pages/{row['id']}/lock", {'pin': '', 'current_pin': 'abcd1', 'idle_min': 45})
    pg.goto(B + '/#/page/' + db['id']); pg.wait_for_timeout(500); pg.goto(B + '/#/page/' + row['id']); pg.wait_for_timeout(1500); pg.screenshot(path='/tmp/lc.png'); pg.wait_for_selector('.lock-chips')
    assert 'Auto : 45 min' in pg.inner_text('.lock-chips'), pg.inner_text('.lock-chips')
    pg.click('.lock-chips >> text=modifier'); pg.wait_for_selector('.modal select'); assert pg.eval_on_selector('.modal select', 'e=>e.value') == '45'; assert pg.input_value('.modal textarea') == 'Journal intime v2'
    pg.keyboard.press('Escape'); pg.evaluate("document.querySelector('.modal-back, .modal')?.remove()")
    pg.click('.lock-chips >> text=reverrouiller'); pg.wait_for_selector('.lock-screen')
    print('erreurs', errs); assert not errs; print('OK'); b.close()
