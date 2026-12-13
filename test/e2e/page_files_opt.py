"""Option « Fichiers » d'une base : désactivée par défaut, activable base par base ; glisser-déposer d'un fichier hors d'un bloc."""
import sys, json; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context().new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    root = setup(pg); r = pg.request
    sch = {'Name': {'id': 'title', 'name': 'Name', 'type': 'title', 'title': {}}}
    ids = {}
    for label in ('A', 'B'):
        db = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Base ' + label, 'kind': 'database'})).json()['id']
        r.patch(B + f'/api/pages/{db}', headers=H, data=json.dumps({'schema': sch}))
        row = r.post(B + '/api/pages', headers=H, data=json.dumps({'title': 'Entrée ' + label, 'parent_id': db})).json()['id']
        ids[label] = (db, row)
    # par défaut : désactivée, API « non applicable », aucun panneau
    for lab in 'AB':
        j = r.get(B + f'/api/pfiles/pages/{ids[lab][1]}', headers=H).json(); assert j['applicable'] is False, j
    pg.goto(B + '/#/page/' + ids['A'][1]); pg.reload(); pg.wait_for_selector('.page-title, h1', timeout=8000); pg.wait_for_timeout(2000)
    assert pg.locator('.pf').count() == 0
    # activation de la base A seulement, via le vrai réglage (ouverture de la base → Réglages)
    pg.goto(B + '/#/page/' + ids['A'][0]); pg.reload(); pg.wait_for_selector('button:has-text("Réglages")', timeout=8000); pg.wait_for_timeout(800)
    pg.click('button:has-text("Réglages")'); pg.wait_for_selector('text=Fichiers sur Google Drive')
    cb = pg.locator('label:has-text("Fichiers sur Google Drive") input[type=checkbox]'); assert not cb.is_checked()
    cb.check(); pg.wait_for_timeout(800)
    props = r.get(B + f'/api/pages/{ids["A"][0]}', headers=H).json()['page']['props']; print(props); assert props.get('dw_files') == {'enabled': True}
    assert r.get(B + f'/api/pfiles/pages/{ids["A"][1]}', headers=H).json()['applicable'] is True
    assert r.get(B + f'/api/pfiles/pages/{ids["B"][1]}', headers=H).json()['applicable'] is False   # l'autre base reste inchangée
    pg.keyboard.press('Escape')
    pg.goto(B + '/#/page/' + ids['A'][1]); pg.reload(); pg.wait_for_selector('.pf', timeout=8000)
    assert 'Aucun fichier' in pg.inner_text('.pf') or 'Google Drive' in pg.inner_text('.pf')
    pg.goto(B + '/#/page/' + ids['B'][1]); pg.reload(); pg.wait_for_selector('.page-title, h1', timeout=8000); pg.wait_for_timeout(2000); assert pg.locator('.pf').count() == 0
    # sans Drive connecté : l'envoi est refusé clairement
    res = r.post(B + f'/api/pfiles/pages/{ids["A"][1]}/upload-session', headers=H); print(res.status, res.text()[:120]); assert res.status == 400
    # désactivation : plus applicable, rien n'est supprimé
    pg.goto(B + '/#/page/' + ids['A'][0]); pg.reload(); pg.wait_for_selector('button:has-text("Réglages")'); pg.click('button:has-text("Réglages")'); pg.wait_for_selector('text=Fichiers sur Google Drive')
    pg.locator('label:has-text("Fichiers sur Google Drive") input[type=checkbox]').uncheck(); pg.wait_for_timeout(800)
    assert r.get(B + f'/api/pfiles/pages/{ids["A"][1]}', headers=H).json()['applicable'] is False

    # glisser-déposer d'un fichier dans une page ordinaire, en dehors de tout bloc (marge de l'éditeur) → ajouté après le dernier bloc
    pid = setup(pg); pg.goto(B + '/#/page/' + pid); pg.reload(); pg.wait_for_selector('.block', timeout=8000); pg.wait_for_timeout(1500)
    n0 = pg.locator('.block').count()
    host = pg.evaluate_handle("document.querySelector('.block').parentElement")
    pg.evaluate("""(h) => { const dt = new DataTransfer(); dt.items.add(new File(['bonjour'], 'note.txt', { type: 'text/plain' }));
      const o = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 5, clientY: 5 };
      h.dispatchEvent(new DragEvent('dragover', o)); h.dispatchEvent(new DragEvent('drop', o)); }""", host)
    pg.wait_for_timeout(2000)
    n1 = pg.locator('.block').count(); print('blocs', n0, '->', n1); assert n1 == n0 + 1
    print('erreurs', errs); assert not errs; print('OK'); br.close()
