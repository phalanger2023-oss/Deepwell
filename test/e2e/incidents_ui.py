"""Réglages › Serveur : historique (courbes, périodes), liste des incidents et fiche d'un incident (cause, chiffres, courbes)."""
import sys, os, sqlite3, time, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1100, 'height': 900}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg)
    db = sqlite3.connect(os.environ.get('DATA_DIR', '/tmp/dwdata') + '/deepwell.db', timeout=10)
    now = int(time.time() * 1000) // 60000 * 60000
    for i in range(180):
        t = now - (180 - i) * 60000; spike = 60 <= i < 100
        db.execute('INSERT OR REPLACE INTO metrics(at,cpu,mem,rss,lag,disk,req,p95,e5xx,failed) VALUES(?,?,?,?,?,?,?,?,?,?)', (t, 230 if spike else 25, 54, 119, 40 if spike else 1, 79, 30, 300 if spike else 60, 0, 48 if i > 120 else 0))
    db.execute("INSERT INTO incidents(id,key,level,title,body,cause,started,ended,snap) VALUES('inc1','slow',2,'🐌 Serveur lent','x','DeepWell est peu chargé : un autre programme de la machine consomme le processeur. Charge de la machine : 4.6 pour 2 cœurs (230 %).',?,?,?)",
               (now - 120 * 60000, now - 80 * 60000, json.dumps({'cpu_pct': 230, 'mem_pct': 54, 'rss_mb': 119, 'disk_free_pct': 21, 'lag_ms': 40})))
    db.commit(); db.close()
    pg.goto(B + '/#/settings/server'); pg.wait_for_selector('.sh-chart', timeout=10000)
    assert pg.locator('.sh-chart').count() == 8 and pg.locator('.sh-line').count() >= 6
    assert 'Serveur lent' in pg.locator('.sh-inc').first.inner_text()
    pg.get_by_role('button', name='24 h').click(); pg.wait_for_timeout(600); assert pg.locator('.sh-chart').count() == 8
    pg.locator('.sh-inc').first.click(); pg.wait_for_selector('.sh-cause', timeout=8000)
    t = pg.locator('.sh-cause').inner_text(); assert 'autre programme' in t, t
    pg.wait_for_selector('.sh-mark', timeout=8000); assert pg.locator('.st-card', has_text='Processeur').count() >= 1
    pg.screenshot(path='/tmp/incident.png', full_page=False)
    pg.set_viewport_size({'width': 390, 'height': 800}); pg.wait_for_timeout(300)
    assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'débordement horizontal sur téléphone'
    assert not errs, errs
    print('OK incidents_ui')
