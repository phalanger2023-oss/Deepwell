"""Réglages › Icônes : liste, téléchargement un par un, renommer, retirer (en mode téléphone)."""
import json
from dwh import *

with sync_playwright() as pw:
    br = pw.chromium.launch(); ctx = br.new_context(bypass_csp=True, viewport={'width': 390, 'height': 800}, is_mobile=True, has_touch=True, accept_downloads=True); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request
    svg = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#d44c47"/></svg>'
    up = r.post(B + '/api/files', headers={'x-dw': '1', 'content-type': 'image/svg+xml', 'x-filename': 'rond.svg'}, data=svg).json()
    r.post(B + '/api/pages/icons/collection', headers=H, data=json.dumps({'url': up['url'], 'name': 'rond'}))
    assert r.patch(B + f'/api/pages/{pid}', headers=H, data=json.dumps({'icon': 'lucide:bell:blue'})).ok
    used = r.get(B + '/api/pages/icons/used').json(); assert used and used[0]['name'] == 'bell' and used[0]['color'] == 'blue', used
    pg.goto(B + '/#/settings/icons'); pg.wait_for_selector('.ic-card', timeout=8000)
    assert pg.locator('.ic-card').count() == 2, pg.locator('.ic-card').count()
    # largeur : pas de débordement horizontal
    assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
    card = pg.locator('.ic-card', has_text='rond')
    with pg.expect_download() as d: card.get_by_text('Télécharger SVG').click()
    assert d.value.suggested_filename == 'rond.svg', d.value.suggested_filename
    with pg.expect_download() as d: card.get_by_role('button', name='PNG').click()
    f = d.value.suggested_filename; assert f == 'rond.png', f
    path = d.value.path(); assert open(path, 'rb').read(4) == b'\x89PNG'
    bell = pg.locator('.ic-card', has_text='bell')
    with pg.expect_download() as d: bell.get_by_text('Télécharger SVG').click()
    txt = open(d.value.path(), encoding='utf-8').read(); assert d.value.suggested_filename == 'bell.svg' and '#337ea9' in txt and 'currentColor' not in txt, txt[:200]
    with pg.expect_download() as d: bell.get_by_role('button', name='PNG').click()
    assert open(d.value.path(), 'rb').read(4) == b'\x89PNG'
    # renommer
    pg.once('dialog', lambda dlg: dlg.accept('Rond rouge')); card.get_by_text('Renommer').click(); pg.wait_for_selector('.ic-name:has-text("Rond rouge")')
    assert r.get(B + '/api/pages/icons/collection').json()[0]['name'] == 'Rond rouge'
    # filtre
    pg.locator('.ic-list').locator('xpath=preceding::div[contains(@class,"subs")][1]').get_by_text('DeepWell', exact=True).click(); assert pg.locator('.ic-card').count() == 1
    pg.locator('.tabs.subs a', has_text='Toutes').last.click()
    # retirer
    pg.locator('.ic-card', has_text='Rond rouge').get_by_text('Retirer').click(); pg.get_by_role('button', name='Confirmer').click()
    pg.wait_for_function("document.querySelectorAll('.ic-card').length === 1")
    assert not errs, errs
    br.close()
print('OK icons_tab')
