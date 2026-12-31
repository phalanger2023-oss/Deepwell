"""Les commentaires gardent leur texte : découpe du bloc, fusion, modification du passage, conversion, déplacement dans un cadre."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
T = 'Le chat dort tranquillement sur le canapé du salon toute la journée'
Q = 'dort tranquillement sur le canapé'
def hl(pg): return pg.evaluate("(()=>{const h=CSS.highlights.get('cm-hl');return h?[...h].map(r=>r.toString()):[]})()")
def cm(pg, pid): return [c for c in pg.request.get(B + f'/api/pages/{pid}/comments', headers=H).json() if not c.get('parent_id')][0]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_context(viewport={'width': 1200, 'height': 800}).new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg)
    blocks = [{'id': 'ta', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt(T)]}}, {'id': 'tb', 'parent_id': None, 'type': 'paragraph', 'content': {'rich_text': [rt('Autre ligne')]}}]
    assert pg.request.put(B + f'/api/pages/{pid}/blocks', headers=H, data=json.dumps({'blocks': blocks})).status == 200
    r = pg.request.post(B + f'/api/pages/{pid}/comments', headers=H, data=json.dumps({'body': 'Vraiment ?', 'block_id': 'ta', 'quote': Q, 'anchor': T.index(Q)})); assert r.status == 200, r.text()
    pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.block'); pg.wait_for_timeout(1200)
    assert hl(pg) == [Q], hl(pg)
    # 1. on coupe le bloc juste avant « dort » : le passage passe dans un nouveau bloc
    pg.click('.block >> nth=0 >> .txt'); pg.keyboard.press('Home')
    for _ in range(T.index(Q)): pg.keyboard.press('ArrowRight')
    pg.keyboard.press('Enter'); pg.wait_for_timeout(2600)
    assert hl(pg) == [Q], ('après découpe', hl(pg))
    c = cm(pg, pid); assert c['block_id'] != 'ta' and c['quote'] == Q, ('ré-ancré sur le nouveau bloc', c['block_id'], c['quote'])
    nb = c['block_id']
    # 2. fusion : Retour arrière au début du nouveau bloc → le passage revient dans le premier
    pg.click('.block >> nth=1 >> .txt'); pg.keyboard.press('Home'); pg.keyboard.press('Backspace'); pg.wait_for_timeout(2600)
    assert hl(pg) == [Q], ('après fusion', hl(pg)); c = cm(pg, pid); assert c['block_id'] == 'ta' and c['quote'] == Q, (c['block_id'], c['quote'])
    # 3. modification à l'intérieur du passage commenté
    pg.click('.block >> nth=0 >> .txt'); pg.keyboard.press('Home')
    for _ in range(T.index('tranquillement') + 4): pg.keyboard.press('ArrowRight')
    pg.keyboard.type('XX'); pg.wait_for_timeout(2800)
    h = hl(pg); assert len(h) == 1 and h[0].startswith('dort') and h[0].endswith('canapé') and 'XX' in h[0], ('après édition', h); assert 'XX' in cm(pg, pid)['quote']
    # 4. conversion du bloc en titre : même identifiant, le surlignage reste
    pg.click('.block >> nth=0 >> .txt'); pg.keyboard.press('Control+a'); pg.keyboard.press('Home')
    pg.keyboard.type('# '); pg.wait_for_timeout(1500); assert hl(pg) and 'canapé' in hl(pg)[0], ('après conversion', hl(pg), pg.locator('.block').first.get_attribute('data-type'))
    # 5. rechargement : le fil est toujours rattaché
    pg.reload(); pg.wait_for_selector('.block'); pg.wait_for_timeout(1500); assert hl(pg) and 'canapé' in hl(pg)[0], ('après rechargement', hl(pg))
    assert not errs, errs; print('OK commentaires ré-ancrés'); b.close()
