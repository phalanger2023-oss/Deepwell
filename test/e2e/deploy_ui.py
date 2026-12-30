"""Réglages → Mises à jour : cartes, confirmation, progression en direct, historique, espace disque (script serveur simulé)."""
import sys, os, json, time, subprocess, tempfile; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(bypass_csp=True, viewport={'width': 1300, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    tok = r.post(B + '/api/deploy/token', headers=H, data='{}').json()['token']
    env = tempfile.NamedTemporaryFile('w', suffix='.env', delete=False); env.write(f'DW_URL={B}\nDW_TOKEN={tok}\n'); env.close()
    agent = subprocess.Popen([sys.executable, 'serveur/dw-deploy-agent.py'], env={**os.environ, 'DW_ENV': env.name, 'DW_DEPLOY_CMD': '/tmp/agt/fake-deploy.sh', 'DW_POLL_S': '1', 'DW_APPS_BASE': '/tmp/agt/apps'})
    try:
        time.sleep(3)
        pg.goto(B + '/#/settings/deploy'); pg.wait_for_selector('.dp-card'); pg.wait_for_timeout(800)
        assert pg.locator('.dp-card').count() == 2 and 'connecté' in pg.inner_text('.settings-panel')
        pg.locator('.dp-card').first.locator('button.btn.primary').click(); pg.wait_for_selector('.modal')
        txt = pg.inner_text('.modal'); assert 'Sauvegarde' in txt and 'rien n’est lancé' in txt
        pg.click('.modal button.danger'); pg.wait_for_selector('.dp-loghead'); pg.wait_for_function("document.querySelector('.dp-log .dp-st.done')", timeout=20000)
        log = pg.inner_text('.dp-log'); print(log.replace('\n', ' | ')); assert 'intégrité OK' in log and 'ligne 2' in log
        assert 'Recharger la page' in log
        assert 'DeepWell — Déploiement' in pg.inner_text('.settings-panel')
        sp = pg.inner_text('.settings-panel'); assert 'Base de données' in sp and 'avant déploiement' in sp
        pg.screenshot(path='/tmp/deploy_ui.png', full_page=True)
        print('erreurs', errs); assert not errs; print('OK')
    finally:
        agent.kill(); b.close()
