"""Cloche = page Notifications : liste, non lues, clic = ouvre la page à l'origine."""
import json, subprocess
from dwh import *

with sync_playwright() as pw:
    br = pw.chromium.launch(); ctx = br.new_context(bypass_csp=True, viewport={'width': 1100, 'height': 900}); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); r = pg.request
    # page des absences + une page P.CM.S. simulée par une page normale
    assert r.post(B + f'/api/absences/page/{pid}/enable', headers=H, data='{}').ok
    # on insère des notifications comme le ferait le serveur
    import sqlite3, time, uuid
    other = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Autre page'})).json()['id']
    con = sqlite3.connect('/tmp/dwdata/deepwell.db'); con.execute('delete from notifications'); uid_ = con.execute("select id from users limit 1").fetchone()[0]; now = int(time.time() * 1000)
    rows = [('Absence · test', 'M. X | 5A6', 'abs-new', f'/#/page/{pid}', now - 1000), ('🔄 Redémarrage inattendu', 'Le serveur…', 'srv-crash', '/#/settings/status', now - 2000), ('Météo', 'Aller 🟢', 'pcms-matin', f'/#/page/{other}', now - 3000), ('Récap', '📊', 'fun-recap', '/#/settings/stats', now - 4000)]
    for t, b, tag, url, at in rows: con.execute('insert into notifications(id,user_id,at,title,body,tag,url,seen) values(?,?,?,?,?,?,?,0)', (uuid.uuid4().hex, uid_, at, t, b, tag, url))
    con.commit(); con.close()
    badge = r.get(B + '/api/push/inbox?limit=0').json(); assert badge['unseen'] == 4 and badge['items'] == [], badge
    pg.goto(B + '/'); pg.wait_for_selector('.abs-bell', timeout=8000)
    assert pg.locator('.abs-badge').inner_text() == '4'
    pg.click('.abs-bell'); pg.wait_for_selector('.nt-card', timeout=5000); assert pg.locator('.nt-card').count() == 4 and pg.locator('.nt-card.unseen').count() == 4
    # clic : ouvre la page des absences (cause) et marque comme lue
    pg.locator('.nt-card', has_text='Absence · test').locator('.nt-hit').click(); pg.wait_for_selector('.abs-page .abs-status', timeout=8000)
    assert r.get(B + '/api/push/inbox?limit=0').json()['unseen'] == 3
    pg.go_back(); pg.wait_for_selector('.nt-card'); assert pg.locator('.nt-card.unseen').count() == 3
    pg.locator('.nt-card', has_text='Météo').locator('.nt-hit').click(); pg.wait_for_function(f"location.hash.includes('{other}')")
    pg.go_back(); pg.wait_for_selector('.nt-card')
    pg.locator('.nt-card', has_text='Redémarrage').locator('.nt-hit').click(); pg.wait_for_function("location.hash.includes('settings/status')")
    # ouvrir la page des absences marque les alertes 'abs-' comme lues (déjà le cas ici) ; tout marquer / tout effacer
    # filtres et suppression d'une notification
    pg.goto(B + '/#/notifications'); pg.wait_for_selector('.nt-card')
    n0 = pg.locator('.nt-card').count(); pg.locator('.nt-chip', has_text='Serveur').click(); assert pg.locator('.nt-card').count() == 1 and 'Redémarrage' in pg.locator('.nt-card').inner_text()
    pg.locator('.nt-chip', has_text='Toutes').click(); assert pg.locator('.nt-card').count() == n0
    pg.locator('.nt-card', has_text='Redémarrage').locator('.nt-x').click(); pg.wait_for_function(f"document.querySelectorAll('.nt-card').length == {n0 - 1}")
    assert len(r.get(B + '/api/push/inbox').json()['items']) == n0 - 1
    # téléphone : pas de débordement horizontal, cibles tactiles assez grandes
    pg.set_viewport_size({'width': 390, 'height': 800}); pg.wait_for_timeout(200)
    assert pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), 'débordement horizontal'
    assert pg.locator('.nt-x').first.bounding_box()['width'] >= 44 and pg.locator('.nt-bar .btn').first.bounding_box()['height'] >= 44
    pg.screenshot(path='/tmp/nt_mobile.png'); pg.set_viewport_size({'width': 1100, 'height': 900})
    pg.goto(B + '/#/notifications'); pg.wait_for_selector('.nt-card'); pg.get_by_text('Tout lu', exact=True).click(); pg.wait_for_function("!document.querySelector('.nt-card.unseen')")
    assert r.get(B + '/api/push/inbox?limit=0').json()['unseen'] == 0 and pg.locator('.abs-badge').count() == 0
    pg.get_by_text('Tout effacer').click(); pg.get_by_role('button', name='Confirmer').click(); pg.wait_for_selector('.nt-list:has-text("Aucune notification")')
    assert r.get(B + '/api/push/inbox').json()['items'] == []
    assert not errs, errs
    br.close()
print('OK notifs_page')
