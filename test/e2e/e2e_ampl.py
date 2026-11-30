"""AMPL : API (session + clé d'intégration) et terminal caché (ajout, liste, coller, frappe, fantôme)."""
import json, sys; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(); pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request
    assert r.get(B + '/api/copion').json()['items'] == []
    out = r.put(B + '/api/copion', headers=H, data=json.dumps({'items': [{'name': 'a', 'text': 'bonjour'}, {'name': 'vide', 'text': '  '}]})).json()
    assert len(out['items']) == 1 and out['items'][0]['id'], out
    # clé d'intégration refusée sans configuration
    assert r.get(B + '/api/integration/copion?user_id=x').status == 401
    r.put(B + '/api/copion', headers=H, data=json.dumps({'items': []}))
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.block', timeout=8000); pg.wait_for_timeout(600)
    ed = pg.locator('.block.t-paragraph .txt').first; ed.click()
    pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input')
    def cmd(t): pg.keyboard.type(t); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
    cmd('ajouter salut | Bonjour tout le monde')
    cmd('liste')
    assert 'salut' in pg.locator('[data-ampl]').inner_text()
    assert r.get(B + '/api/copion').json()['items'][0]['name'] == 'salut'
    cmd('coller 1')
    assert pg.locator('[data-ampl]').count() == 0
    pg.wait_for_timeout(200)
    assert 'Bonjour tout le monde' in pg.locator('.block').all_inner_texts().__str__(), 'coller'
    # frappe lettre par lettre
    ed.click(); pg.keyboard.press('End'); pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input')
    cmd('frappe 1 10'); pg.wait_for_timeout(1500)
    assert pg.locator('.block').all_inner_texts().__str__().count('Bonjour tout le monde') >= 2, 'frappe'
    # fantôme : on tape "xxx", il sort le texte
    ed.click(); pg.keyboard.press('End'); pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input')
    cmd('fantome 1'); pg.keyboard.type('z' * 21); pg.wait_for_timeout(300)
    t = pg.locator('.block').all_inner_texts().__str__()
    print('COUNT', t.count('Bonjour tout le monde'), 'z' in t.replace('zzzz','Z') and 'zzzz' in t); print(t[:300])
    assert t.count('Bonjour tout le monde') >= 3 and 'zzzz' not in t
    cmd_ok = True
    pg.keyboard.press('Control+Alt+k'); pg.keyboard.type('suppr 1'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    assert r.get(B + '/api/copion').json()['items'] == []
    print('erreurs', errs); assert not errs; print('OK'); br.close()
