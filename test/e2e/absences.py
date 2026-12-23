"""Absences des professeurs : cloche, pastille, fenêtre, commande « /absences ». Les lignes sont injectées dans la base du serveur de test (le serveur n'a pas Internet ici)."""
import sys, os, json, sqlite3, time
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright
DB = '/tmp/dwdata/deepwell.db'
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(viewport={'width': 1200, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg)
    con = sqlite3.connect(DB); now = int(time.time() * 1000)
    text = "AUJOURD'HUI\n5A6 | M. Dupont | 10h05-12h | RA\n3B2 | Mme X | étude\nJOURS SUIVANTS\nAucune information disponible"
    con.execute('INSERT INTO absence_snaps(id,at,hash,text,matches,html) VALUES(?,?,?,?,?,?)', ('s1', now, 'h1', text, '[]', ''))
    ctx = json.dumps({'lines': ['5A6 | M. Dupont | 10h05-12h | RA'], 'conseq': ['RA']})
    con.execute('INSERT INTO absence_alerts(id,at,kind,section,text,ctx,key,seen) VALUES(?,?,?,?,?,?,?,0)', ('a1', now, 'new', 'Aujourd’hui', '5A6 | M. Dupont | 10h05-12h | RA', ctx, 'k1'))
    con.execute("INSERT INTO notifications(id,user_id,at,title,body,tag,url,seen) VALUES('n1',(SELECT id FROM users LIMIT 1),?,?,?,?,?,0)", (now, 'Absence · 5A6', '5A6 | M. Dupont | 10h05-12h | RA', 'abs-new', '/#/absences'))
    con.commit(); con.close()
    pg.goto(B + '/'); pg.wait_for_selector('.abs-bell', timeout=8000)
    pg.wait_for_function("document.querySelector('.abs-badge')?.textContent === '1'", timeout=5000)           # pastille « 1 »
    assert pg.is_visible('text=1 notification non lue'), 'message à l’ouverture'
    pg.evaluate("window.consoleExt('/absences','fenetre',()=>{})"); pg.wait_for_selector('.abs')
    t = pg.inner_text('.abs')
    assert 'Dupont' in t and 'RA' in t and 'Aujourd’hui' in t, t
    assert pg.locator('.abs-alert.fresh').count() == 1, 'alerte nouvelle surlignée'
    assert pg.locator('.abs-line.mine').count() == 1, 'seule la ligne 5A6 est surlignée'
    assert 'Aucune information disponible' in pg.inner_text('.abs-now')
    pg.wait_for_function("!document.querySelector('.abs-badge')", timeout=4000)                               # pastille retirée : lu
    pg.screenshot(path='/tmp/abs_modal.png')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.evaluate("window.consoleExt('/absences','fenetre',()=>{})"); pg.wait_for_selector('.abs'); assert pg.locator('.abs-alert.fresh').count() == 0, 'deuxième ouverture : déjà lu'
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    # réglage invalide refusé par le serveur
    pg.evaluate("window.consoleExt('/absences','fenetre',()=>{})"); pg.wait_for_selector('.abs'); pg.click('.abs-sets summary')
    pg.fill('.abs-sets input >> nth=0', 'http://localhost/x'); pg.click('.abs-sets button:has-text("Enregistrer")'); pg.wait_for_timeout(500)
    assert pg.is_visible('text=Adresse non valide'), 'adresse locale refusée'
    pg.keyboard.press('Escape')
    # commande console
    pg.keyboard.press('Control+Alt+k'); pg.wait_for_selector('[data-ampl] input'); pg.fill('[data-ampl] input', '/absences'); pg.keyboard.press('Enter'); pg.wait_for_selector('.abs', timeout=4000)
    assert not errs, errs
    print('OK absences')
    br.close()
