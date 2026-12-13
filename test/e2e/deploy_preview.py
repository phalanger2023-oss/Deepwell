"""Page Mises à jour : aperçu des notes de version de la mise à mise à jour disponible (réponse simulée, GitHub n'étant pas joignable en test)."""
import sys, json; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context(viewport={'width': 1200, 'height': 900}).new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg)
    def fake(route):
        r = route.fetch(); j = r.json(); a = j['apps']['deepwell']
        a.update(deployed='a' * 40, remote={'sha': 'b' * 40, 'message': 'x', 'date': None}, up_to_date=False,
                 plan={'action': 'deploy', 'reason': '2 fichier(s) modifié(s), aucune dépendance ni Dockerfile'},
                 preview=[{'version': '3.2.0', 'date': '2026-12-13', 'nouveautes': ['Nouveau système de mise à jour'], 'ameliorations': [], 'corrections': ['Un correctif <b>pas du HTML</b>']}])
        j['apps']['pdm'].update(up_to_date=True, preview=[{'version': '9.9.9', 'date': None, 'nouveautes': ['ne doit pas s\'afficher'], 'ameliorations': [], 'corrections': []}])
        route.fulfill(response=r, json=j)
    pg.route('**/api/deploy/status', fake)
    pg.goto(B + '/#/settings'); pg.reload(); pg.wait_for_timeout(1200); pg.click('text=Administration'); pg.click('text=Mises à jour'); pg.wait_for_selector('.dp-card')
    t = pg.text_content('.dp-cards')
    assert pg.locator('.dp-preview').count() == 1 and 'Nouveau système de mise à jour' in t and 'ne doit pas' not in t
    assert pg.locator('.dp-preview[open]').count() == 0, 'aperçu doit être replié par défaut'
    pg.locator('.dp-preview > summary').click(); pg.wait_for_timeout(200); assert pg.locator('.dp-preview[open]').count() == 1
    pg.wait_for_timeout(300)
    assert 'Mise à jour prévue : déploiement simple' in t and 'Corrections' in t and '<b>' in t   # texte affiché tel quel, jamais interprété comme HTML
    assert pg.locator('.dp-preview b:has-text("pas du HTML")').count() == 0
    print(errs); assert not errs; print('OK'); br.close()
