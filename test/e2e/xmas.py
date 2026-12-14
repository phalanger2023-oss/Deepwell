import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(viewport={'width': 1200, 'height': 800}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.clock.set_fixed_time('2026-12-14T10:00:00')
    setup(pg); pg.goto(B + '/'); pg.wait_for_timeout(600)
    st = lambda: pg.evaluate("document.documentElement.dataset.xmas || ''")
    assert st() == 'snow'                                                  # automatique en décembre
    assert pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()").lower() == '#cf3b31'
    assert pg.evaluate("getComputedStyle(document.documentElement,'::before').height") == '22px'
    var = lambda n: pg.evaluate("n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim()", n)
    assert var('--bg').lower() == '#fffcf8' and var('--sidebar-bg').lower() == '#f1ede3'      # couleurs d'interface de Noël
    pg.screenshot(path='/tmp/dwxmas.png')
    pg.evaluate("localStorage.setItem('dw_theme','dark'); document.documentElement.dataset.theme='dark'"); assert var('--bg').lower() == '#13211a' and var('--accent').lower() == '#ef6a60'
    pg.screenshot(path='/tmp/dwxmas_dark.png')
    pg.evaluate("localStorage.setItem('dw_theme','black'); document.documentElement.dataset.theme='black'"); assert var('--bg') == '#000'   # noir profond inchangé
    pg.evaluate("localStorage.removeItem('dw_theme'); document.documentElement.dataset.theme=''")
    pg.goto(B + '/#/settings/appearance'); pg.wait_for_timeout(800)
    sel = pg.locator('select:has(option[value="calm"])'); sel.select_option('off'); pg.wait_for_timeout(200); assert st() == ''
    sel.select_option('calm'); pg.wait_for_timeout(200); assert st() == 'calm'
    sel.select_option('on'); pg.wait_for_timeout(200); assert st() == 'snow'
    sel.select_option('auto')
    pg.clock.set_fixed_time('2026-07-10T10:00:00'); pg.reload(); pg.wait_for_timeout(800); assert st() == ''   # hors saison
    assert not errs, errs; print('OK xmas'); br.close()
