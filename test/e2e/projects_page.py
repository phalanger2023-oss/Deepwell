"""Projets : création par l'API (comme le fera Claude), rendu de la page en blocs, et l'éditeur conserve les réglages de rappel quand on modifie la page."""
import sys, json
sys.path.insert(0, 'test/e2e')
from dwh import *
from playwright.sync_api import sync_playwright
spec = {'title': 'Chaîne YouTube', 'icon': '🎬', 'summary': 'Lancer **la chaîne** : 10 vidéos avant l’été', 'status': 'En cours', 'start': '2027-01-05', 'end': '2027-06-30',
        'milestones': [{'title': 'Script vidéo 1', 'date': '2027-01-20', 'notes': 'premier jet', 'notify': [3, 0]}, {'title': 'Tournage', 'date': '2027-01-10', 'time': '14:30'}, {'title': 'Mise en ligne', 'date': '2027-02-14'}],
        'sections': [{'title': 'Idées', 'icon': '💡', 'text': 'Rester simple et régulier', 'items': ['cuisine rapide', {'todo': 'acheter un micro'}, {'t': 'quote', 'text': 'Une vidéo par semaine'}]}, {'title': 'Matériel', 'items': ['trépied', 'micro-cravate']}],
        'cahier': ['Une vidéo par semaine'], 'todo': ['Acheter un micro'], 'done': ['Nom de la chaîne'], 'links': [{'label': 'YouTube Studio', 'url': 'https://studio.youtube.com'}], 'notes': 'Penser à la miniature.\nTester les horaires de publication.'}
with sync_playwright() as pw:
    br = pw.chromium.launch(); pg = br.new_page(viewport={'width': 1200, 'height': 1000}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    res = r.post(B + '/api/projects', headers=H, data=json.dumps(spec)); assert res.status == 200, res.text(); out = res.json()
    assert out['hub']['title'] == 'PA projet' and len(out['milestones']) == 3, out
    dup = r.post(B + '/api/projects', headers=H, data=json.dumps(spec)); assert dup.status == 409 and dup.json()['id'] == out['id'], dup.text()
    lst = r.get(B + '/api/projects').json(); assert len(lst['projects']) == 1 and lst['projects'][0]['events'][0]['title'] == 'Tournage', lst
    pg.goto(B + '/#/page/' + out['id']); pg.wait_for_selector('.columns'); pg.wait_for_timeout(900)
    txt = pg.locator('.editor, #editor, .page-body').first.inner_text() if pg.locator('.editor, #editor, .page-body').count() else pg.inner_text('body')
    for s in ['Objectif', 'Statut', 'Période', 'Rappels', 'Jalons', 'Script vidéo 1', 'Tournage', 'Idées', 'Matériel', 'Cahier des charges', 'À faire', 'Faits']: assert s in txt, (s, txt[:400])
    assert pg.locator('.columns .column').count() == 3
    pg.screenshot(path='/tmp/ui/projet_page.png', full_page=True)
    # modification dans l'éditeur : on tape à la fin du premier jalon, on attend la sauvegarde
    ms = pg.locator('[data-type="to_do"], .blk-to_do, .todo').first
    target = pg.get_by_text('premier jet').first; target.click(); pg.keyboard.press('End'); pg.keyboard.type(' (modifié)'); pg.wait_for_timeout(2500)
    blocks = r.get(B + f"/api/pages/{out['id']}").json()['blocks']
    todos = [b for b in blocks if b['type'] == 'to_do' and b['content'].get('dw_ms')]
    assert len(todos) == 3, [b['type'] for b in blocks]
    s1 = [b for b in todos if 'Script' in json.dumps(b['content'])][0]
    assert s1['content'].get('dw_notify') == [3, 0], s1['content']
    assert 'modifié' in json.dumps(s1['content'], ensure_ascii=False)
    ev = r.get(B + f"/api/projects/{out['id']}").json()['events']; assert [e['title'] for e in ev] == ['Tournage', 'Script vidéo 1', 'Mise en ligne'], ev
    # panneau Réglages › Projets : création par formulaire (ce que je ferai depuis le navigateur)
    spec2 = dict(spec, title='Second projet', milestones=[{'title': 'Étape', 'date': '2027-05-05'}])
    pg.goto(B + '/#/settings/projects'); pg.wait_for_selector('textarea'); pg.wait_for_timeout(500)
    assert 'Projet : Chaîne YouTube' in pg.inner_text('body')
    pg.fill('textarea', json.dumps(spec2)); pg.get_by_text('Créer le projet').click(); pg.wait_for_selector('text=ouvrir la page'); pg.wait_for_timeout(600)
    assert 'Projet : Second projet' in pg.inner_text('body')
    assert len(r.get(B + '/api/projects').json()['projects']) == 2
    pg.screenshot(path='/tmp/ui/projets_reglages.png', full_page=True)
    assert not errs, errs
    print('OK projets'); br.close()
