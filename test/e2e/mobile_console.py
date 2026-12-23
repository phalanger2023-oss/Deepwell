"""Téléphone : bouton « Console » du pied de barre (équivalent de Ctrl+Alt+K), pas de débordement horizontal, terminal à l'écran, pas de bouton sur ordinateur."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); errs = []
    ctx = b.new_context(viewport={'width': 390, 'height': 800}, is_mobile=True, has_touch=True, device_scale_factor=2); pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.editor .txt'); pg.wait_for_timeout(800)
    sw, iw = pg.evaluate("[document.documentElement.scrollWidth, innerWidth]"); assert sw <= iw + 1, (sw, iw)
    pg.evaluate("document.body.classList.add('sidebar-open')"); pg.wait_for_timeout(400)
    btn = pg.locator('.si-btn.mob-only'); assert btn.count() == 1 and btn.is_visible()
    btn.click(); pg.wait_for_timeout(500)
    assert pg.locator('[data-ampl]').count() == 1, 'console ouverte'
    box = pg.evaluate("(()=>{const r=document.querySelector('[data-ampl]').getBoundingClientRect();return [r.left,r.right,r.bottom,innerWidth,innerHeight]})()"); print(box)
    assert box[0] >= 0 and box[1] <= box[3] and box[2] <= box[4], box
    assert not pg.evaluate("document.body.classList.contains('sidebar-open')"), 'la barre se referme'
    pg.keyboard.type('date'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    assert pg.evaluate("document.querySelector('[data-ampl]').innerText.length") > 20
    pg.screenshot(path='/tmp/m3.png')
    # la croix de la console la referme (le bouton du pied de barre est sous la console)
    pg.click('[data-ampl] button[aria-label="Fermer la console"]'); pg.wait_for_timeout(300)
    assert pg.locator('[data-ampl]').count() == 0
    # ordinateur : le bouton n'apparaît pas
    d = b.new_page(viewport={'width': 1300, 'height': 800}); setup(d); d.goto(B + '/#/page/' + pid); d.wait_for_selector('.editor .txt'); d.wait_for_timeout(500)
    assert not d.locator('.si-btn.mob-only').is_visible()
    print('erreurs', errs); assert not errs; print('OK'); b.close()
