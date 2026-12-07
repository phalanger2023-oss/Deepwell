"""« ? » (ou « , » AZERTY) ouvre la liste des raccourcis hors saisie ; rien dans un bloc de texte."""
import sys; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg)
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.block', timeout=8000); pg.wait_for_timeout(800)
    pg.locator('.block .txt').first.click(); pg.keyboard.type('a?b,c')
    assert pg.locator('.sc-list').count() == 0, 'ne doit pas s’ouvrir en écrivant'
    pg.keyboard.press('Escape'); pg.evaluate("document.activeElement.blur()"); pg.mouse.click(5, 400); pg.keyboard.press(',')
    pg.wait_for_selector('.sc-list'); assert pg.locator('.sc-list kbd').count() > 15
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200); assert pg.locator('.sc-list').count() == 0
    pg.keyboard.press('F1'); pg.wait_for_selector('.sc-list'); pg.keyboard.press('Escape')
    print('erreurs', errs); assert not errs; print('OK'); br.close()
