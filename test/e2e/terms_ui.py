"""Réglages › Terminologie : liste d'origine, ajout, couleur de catégorie, menu //, suppression avec remplacement, import/export, retour à l'origine."""
import json, os
from dwh import *

with sync_playwright() as pw:
    br = pw.chromium.launch(); ctx = br.new_context(bypass_csp=True, viewport={'width': 1100, 'height': 900}, accept_downloads=True); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request
    pg.goto(B + '/#/settings/terms'); pg.wait_for_selector('.tm-row', timeout=8000)
    assert pg.locator('.tm-row').count() == 32, pg.locator('.tm-row').count()  # 18 d'origine + 14 ajoutés à la mise à jour
    assert pg.locator('.tm-lnk').count() >= 9 and pg.locator('.tm-row', has_text='P.A.C.').count() == 1
    # nouveau terme dans une nouvelle catégorie colorée
    pg.get_by_role('button', name='Catégories').click(); pg.wait_for_selector('.tm-cat')
    pg.get_by_role('button', name='Ajouter une catégorie').click(); pg.locator('.tm-cat').last.locator('input.input').fill('Projets')
    pg.locator('.tm-cat').last.locator('.tm-swb').nth(5).click(); pg.locator('.modal').get_by_role('button', name='Enregistrer').click(); pg.wait_for_selector('.tm-cat', state='detached')
    assert 'Projets' in pg.locator('.tm-chips').inner_text()
    pg.get_by_role('button', name='Nouveau terme').click(); pg.wait_for_selector('.tm-form')
    pg.locator('.modal').get_by_label('Nom du terme').fill('Zorglub'); pg.locator('.modal').get_by_label('Catégorie').select_option(label='Projets'); pg.locator('.modal').get_by_label('Définition').fill('un terme de test'); pg.locator('.modal').get_by_label('Synonymes').fill('zorglubs, Zorg')
    pg.locator('.modal').get_by_role('button', name='Enregistrer').click(); pg.wait_for_selector('.tm-form', state='detached')
    assert pg.locator('.tm-state').inner_text() == 'Liste personnalisée' and pg.locator('.tm-row').count() == 33
    srv = r.get(B + '/api/terms').json()['custom']; assert [t['key'] for t in srv['terms']][-1] == 'zorglub' and srv['categories'][-1]['name'] == 'Projets'
    # le terme est proposé par « // » avec sa couleur, et s'insère
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.block [contenteditable]', timeout=8000)
    ed = pg.locator('.block [contenteditable]').first; ed.click(); pg.keyboard.type('//zorg'); pg.wait_for_selector('.slash-item', timeout=4000)
    assert 'Zorglub' in pg.locator('.slash-item').first.inner_text() and 'un terme de test' in pg.locator('.slash-item').first.inner_text()
    pg.keyboard.press('Enter'); pg.wait_for_selector('.atom-dw_class', timeout=4000)
    atom = pg.locator('.atom-dw_class').first; assert 'Zorglub' in atom.inner_text() and 'rgb' in atom.evaluate("e => getComputedStyle(e).color") and atom.get_attribute('data-def') == 'Zorglub : un terme de test.'
    col = atom.evaluate("e => getComputedStyle(e).color"); pg.wait_for_timeout(1200)  # enregistrement automatique de la page
    # préfixe : « hypota-archon » propose la combinaison
    pg.keyboard.type(' //hypota-arch'); pg.wait_for_selector('.slash-item'); assert 'Hypota-Archon' in pg.locator('.slash-item').first.inner_text(); pg.keyboard.press('Escape')
    # recolorer la catégorie : le terme déjà inséré suit
    pg.goto(B + '/#/settings/terms'); pg.wait_for_selector('.tm-row'); pg.get_by_role('button', name='Catégories').click(); pg.wait_for_selector('.tm-cat')
    pg.locator('.tm-cat').last.locator('.tm-swb').nth(8).click(); pg.locator('.modal').get_by_role('button', name='Enregistrer').click(); pg.wait_for_selector('.tm-cat', state='detached')
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.atom-dw_class'); assert pg.locator('.atom-dw_class').first.evaluate("e => getComputedStyle(e).color") != col
    # utilisations, puis suppression avec remplacement par un autre terme
    pg.goto(B + '/#/settings/terms'); pg.wait_for_selector('.tm-row'); pg.get_by_role('button', name='Voir les utilisations').click(); pg.wait_for_selector('.tm-use')
    assert '1 utilisation' in pg.locator('.tm-row', has_text='Zorglub').inner_text()
    pg.locator('.tm-row', has_text='Zorglub').locator('.tm-main').click(); pg.wait_for_selector('.tm-form'); pg.locator('.modal').get_by_role('button', name='Supprimer').click(); pg.wait_for_selector('text=est utilisé 1 fois')
    pg.locator('.modal select').select_option(label='Polaris'); pg.locator('.modal').get_by_role('button', name='Supprimer').click(); pg.wait_for_selector('.modal', state='detached')
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.atom-dw_class'); assert 'Polaris' in pg.locator('.atom-dw_class').first.inner_text()
    # export puis revenir à l'origine
    pg.goto(B + '/#/settings/terms'); pg.wait_for_selector('.tm-row')
    with pg.expect_download() as d: pg.get_by_role('button', name='Exporter').click()
    path = d.value.path(); j = json.load(open(path)); assert j['app'] == 'deepwell-terminologie' and any(t['key'] == 'polaris' for t in j['terms'])
    pg.get_by_role('button', name='Revenir à l’origine').click(); pg.get_by_role('button', name='Confirmer').click(); pg.wait_for_function("document.querySelector('.tm-state')?.textContent.includes('origine')")
    assert r.get(B + '/api/terms').json()['custom'] is None and pg.locator('.tm-row').count() == 18
    # mobile : pas de débordement
    pg.set_viewport_size({'width': 390, 'height': 800}); pg.wait_for_timeout(200); assert pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"); pg.screenshot(path='/tmp/tm_mobile.png')
    assert not errs, errs
    br.close()
print('OK terms_ui')
