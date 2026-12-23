"""Cloche = page Notifications : liste, non lues, clic = ouvre la page à l'origine."""
import json, subprocess
from dwh import *

with sync_playwright() as pw:
    br = pw.chromium.launch(); ctx = br.new_context(viewport={'width': 1100, 'height': 900}); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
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
    pg.click('.abs-bell'); pg.wait_for_selector('.nt-item', timeout=5000); assert pg.locator('.nt-item').count() == 4 and pg.locator('.nt-item.unseen').count() == 4
    # clic : ouvre la page des absences (cause) et marque comme lue
    pg.locator('.nt-item', has_text='Absence · test').click(); pg.wait_for_selector('.abs-page .abs-status', timeout=8000)
    assert r.get(B + '/api/push/inbox?limit=0').json()['unseen'] == 3
    pg.go_back(); pg.wait_for_selector('.nt-item'); assert pg.locator('.nt-item.unseen').count() == 3
    pg.locator('.nt-item', has_text='Météo').click(); pg.wait_for_function(f"location.hash.includes('{other}')")
    pg.go_back(); pg.wait_for_selector('.nt-item')
    pg.locator('.nt-item', has_text='Redémarrage').click(); pg.wait_for_function("location.hash.includes('settings/status')")
    # ouvrir la page des absences marque les alertes 'abs-' comme lues (déjà le cas ici) ; tout marquer / tout effacer
    pg.goto(B + '/#/notifications'); pg.wait_for_selector('.nt-item'); pg.get_by_text('Tout marquer comme lu').click(); pg.wait_for_function("!document.querySelector('.nt-item.unseen')")
    assert r.get(B + '/api/push/inbox?limit=0').json()['unseen'] == 0 and pg.locator('.abs-badge').count() == 0
    pg.get_by_text('Tout effacer').click(); pg.get_by_role('button', name='Confirmer').click(); pg.wait_for_selector('.nt-list:has-text("Aucune notification")')
    assert r.get(B + '/api/push/inbox').json()['items'] == []
    assert not errs, errs
    br.close()
print('OK notifs_page')
