"""Ctrl K : clic droit (ou touche Menu) sur un résultat = menu d'actions (supprimer, déplacer…) ; la liste se met à jour."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(bypass_csp=True, viewport={'width': 1200, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    for t in ('Zebulon alpha', 'Zebulon beta'): r.post(B + '/api/pages', headers=H, data=json.dumps({'title': t}))
    pg.goto(B + '/'); pg.wait_for_timeout(800)
    pg.keyboard.press('Control+k'); pg.wait_for_selector('.palette-input'); pg.fill('.palette-input', 'Zebulon'); pg.wait_for_selector('.pal-item')
    pg.wait_for_function("document.querySelectorAll('.pal-item').length >= 2")
    n0 = pg.locator('.pal-item').count()
    pg.locator('.pal-item', has_text='Zebulon alpha').click(button='right'); pg.wait_for_selector('.ctx-menu.pop')
    menu = pg.inner_text('.ctx-menu.pop'); assert 'Déplacer vers' in menu and 'Mettre à la corbeille' in menu and 'Renommer' in menu and 'Dupliquer' in menu, menu
    assert pg.locator('.palette').count() == 1                                   # la recherche reste ouverte
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200); assert pg.locator('.ctx-menu.pop').count() == 0 and pg.locator('.palette').count() == 1  # Échap ferme d'abord le menu
    pg.locator('.pal-item', has_text='Zebulon alpha').click(button='right'); pg.locator('.ctx-menu.pop button', has_text='Mettre à la corbeille').click()
    pg.wait_for_function(f"document.querySelectorAll('.pal-item').length === {n0 - 1}", timeout=8000)
    assert 'Zebulon alpha' not in pg.inner_text('.palette-list')
    # clavier : touche Menu sur la ligne sélectionnée ; Déplacer ouvre une fenêtre AU-DESSUS de la recherche
    pg.keyboard.press('ContextMenu'); pg.wait_for_selector('.ctx-menu.pop'); pg.locator('.ctx-menu.pop button', has_text='Déplacer vers').click()
    pg.wait_for_selector('.modal-back'); z = pg.evaluate("[getComputedStyle(document.querySelector('.modal-back')).zIndex, getComputedStyle(document.querySelector('.palette')).zIndex]")
    assert int(z[0]) > int(z[1]), z
    assert not errs, errs; print('OK palette ctx'); br.close()
