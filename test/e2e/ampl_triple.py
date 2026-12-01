"""Console : en mode mémo, 3 appuis rapides sur Ctrl+Alt+1 collent la note d'un coup ; hors mode mémo, rien ne se passe."""
import json, sys; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request
    r.put(B + '/api/copion', headers=H, data=json.dumps({'items': [{'name': 'n', 'text': 'Texte de test'}]}))
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.block', timeout=8000); pg.wait_for_timeout(600)
    ed = pg.locator('.block.t-paragraph .txt').first; ed.click()
    size = lambda: len(''.join(pg.locator('.block').all_inner_texts()))
    n0 = size()
    for _ in range(3): pg.keyboard.press('Control+Alt+1')  # verrouillé : rien
    pg.keyboard.type('qq'); pg.wait_for_timeout(300); m = (size() - n0) // 2; assert m >= 1 and size() == n0 + 2 * m, 'verrouillé'  # m : un bloc imbriqué est compté plusieurs fois
    pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input'); pg.keyboard.type('7274'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    pg.keyboard.press('Control+Alt+k'); pg.wait_for_timeout(300); ed.click(); pg.wait_for_timeout(1000)
    n1 = size()
    for _ in range(3): pg.keyboard.press('Control+Alt+1')
    pg.wait_for_timeout(400); assert size() == n1 + len('Texte de test') * m, (n1, size())
    pg.keyboard.type('zz'); pg.wait_for_timeout(300); assert size() == n1 + len('Texte de test') * m + 2 * m  # le fantôme est arrêté
    print('erreurs', errs); assert not errs; print('OK'); br.close()
