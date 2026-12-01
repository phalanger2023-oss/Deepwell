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
    cmd('liste'); t0 = pg.locator('[data-ampl]').inner_text(); assert 'commande inconnue : liste' in t0, t0  # verrouillé par défaut
    cmd('aide'); t0 = pg.locator('[data-ampl]').inner_text(); assert 'citation' in t0 and 'coller N' not in t0, t0
    cmd('date'); cmd('de 6'); assert '🎲' in pg.locator('[data-ampl]').inner_text()
    cmd('7274'); assert 'mode mémo activé' in pg.locator('[data-ampl]').inner_text()
    cmd('aide'); assert 'coller N' in pg.locator('[data-ampl]').inner_text() and 'Ctrl+Alt+1' in pg.locator('[data-ampl]').inner_text()
    cmd('ajouter salut / Bonjour tout le monde')
    cmd('liste')
    assert 'salut' in pg.locator('[data-ampl]').inner_text()
    assert r.get(B + '/api/copion').json()['items'][0]['name'] == 'salut'
    cmd('coller 1')
    assert pg.locator('[data-ampl]').count() == 0
    pg.wait_for_timeout(200)
    assert 'Bonjour tout le monde' in pg.locator('.block').all_inner_texts().__str__(), 'coller'
    # frappe lettre par lettre
    ed.click(); pg.keyboard.press('End'); pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input')
    cmd('frappe 1 10'); pg.wait_for_timeout(4000)
    assert pg.locator('.block').all_inner_texts().__str__().count('Bonjour tout le monde') >= 2, 'frappe'
    # fantôme : on tape "xxx", il sort le texte
    ed.click(); pg.keyboard.press('End'); pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input')
    cmd('fantome 1'); pg.keyboard.type('z' * 21); pg.wait_for_timeout(300)
    t = pg.locator('.block').all_inner_texts().__str__()
    print('COUNT', t.count('Bonjour tout le monde'), 'z' in t.replace('zzzz','Z') and 'zzzz' in t); print(t[:300])
    assert t.count('Bonjour tout le monde') >= 3 and 'zzzz' not in t
    # raccourci direct : Ctrl+Alt+1 arme la note 1, aucune fenêtre ; les touches tapées écrivent la note lettre par lettre
    ed.click(); pg.keyboard.press('End'); pg.keyboard.press('Control+Alt+1'); pg.wait_for_timeout(300)
    assert pg.locator('[data-ampl]').count() == 0
    pg.keyboard.type('qsdf'); pg.wait_for_timeout(200)
    t2 = pg.locator('.block').all_inner_texts().__str__(); assert 'Bonj' in t2[len(t) if False else 0:] and 'qsdf' not in t2
    pg.keyboard.type('x' * 17); pg.wait_for_timeout(200)
    assert pg.locator('.block').all_inner_texts().__str__().count('Bonjour tout le monde') >= 4
    pg.keyboard.press('Control+Alt+1'); pg.keyboard.type('ab'); pg.keyboard.press('Control+Alt+0'); pg.keyboard.type('Z'); pg.wait_for_timeout(200)
    assert 'Z' in pg.locator('.block').all_inner_texts().__str__()  # Ctrl+Alt+0 arrête : la touche suivante s'écrit normalement
    cmd_ok = True
    pg.keyboard.press('Control+Alt+k'); pg.keyboard.type('suppr 1'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    assert r.get(B + '/api/copion').json()['items'] == []
    if not pg.locator('[data-ampl]').count(): pg.keyboard.press('Control+Alt+k')
    pg.wait_for_selector('[data-ampl] input'); cmd('7274'); assert 'mode mémo désactivé' in pg.locator('[data-ampl]').inner_text(); cmd('liste'); assert 'commande inconnue : liste' in pg.locator('[data-ampl]').inner_text().split('mode mémo désactivé')[-1]
    print('erreurs', errs); assert not errs; print('OK'); br.close()
