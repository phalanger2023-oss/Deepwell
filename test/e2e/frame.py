import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1300, 'height': 900}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.block', timeout=8000); pg.wait_for_timeout(600)
    co = lambda: pg.locator('.block.t-callout').first
    inframe = lambda: pg.locator('.block.t-callout > .kids.callout-body > .block').count()
    # 1) Entrée dans le titre : crée le premier bloc DANS le cadre
    pg.locator('.block.t-callout .txt').first.click(); pg.keyboard.press('End'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    pg.keyboard.type('Premier dedans'); pg.keyboard.press('Enter'); pg.keyboard.type('Second dedans'); pg.wait_for_timeout(300)
    print('dans le cadre', inframe()); assert inframe() == 2
    # 2) commande slash dans le cadre
    pg.keyboard.press('Enter'); pg.keyboard.type('/puces'); pg.wait_for_timeout(300); pg.keyboard.press('Enter'); pg.wait_for_timeout(300); pg.keyboard.type('une puce')
    assert pg.locator('.block.t-callout > .kids.callout-body .t-bulleted_list_item').count() == 1, 'slash dans cadre'
    # 3) Enter sur puce vide puis Enter sur paragraphe vide : on sort du cadre
    pg.keyboard.press('Enter'); pg.keyboard.press('Enter'); pg.wait_for_timeout(200); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    n = inframe(); print('après sortie', n)
    pg.keyboard.type('dehors'); pg.wait_for_timeout(300)
    assert pg.locator('.block.t-callout > .kids.callout-body .txt', has_text='dehors').count() == 0, 'dehors est resté dedans'
    # 4) persistance
    pg.wait_for_timeout(1500); pg.reload(); pg.wait_for_selector('.block'); pg.wait_for_timeout(600)
    assert inframe() == n, 'persistance'; print('persistance ok')
    # 5) glisser un bloc dans le cadre (moitié basse du titre)
    h1 = pg.locator('.block.t-heading_1').first; h1.hover(); hd = h1.locator('.handle').first
    r = co().locator(':scope > .row').bounding_box()
    hd.drag_to(co().locator(':scope > .row'), target_position={'x': 120, 'y': r['height'] - 4}); pg.wait_for_timeout(500)
    print('après glisser', inframe()); assert inframe() == n + 1
    assert pg.locator('.block.t-callout > .kids.callout-body > .block').first.get_attribute('class').find('t-heading_1') > -1, 'inséré en premier'
    pg.keyboard.press('Escape'); pg.keyboard.press('Control+z'); pg.wait_for_timeout(600)
    assert inframe() == n, 'undo glisser'
    # 6) encadrer la sélection (2 paragraphes de colonnes ? on prend les 2 premiers blocs de premier niveau)
    top = pg.locator('.editor > .block, #editor > .block, .block[data-id]').filter(has_not=pg.locator('xpath=ancestor::*[contains(@class,"kids")]'))
    ids = pg.evaluate("[...document.querySelectorAll('.block[data-id]')].filter(e=>!e.parentElement.closest('.block')).map(e=>e.dataset.id)")
    print('top', len(ids))
    before = pg.locator('.block.t-callout').count()
    for k, i in enumerate([ids[0], ids[-1]]):
        bl = pg.locator(f'.block[data-id="{i}"]'); bb = bl.bounding_box()
        pg.keyboard.down('Control'); pg.mouse.click(bb['x'] + bb['width'] - 40, bb['y'] + 8); pg.keyboard.up('Control'); pg.wait_for_timeout(200)
    print('sélectionnés', pg.evaluate("document.querySelectorAll('.block.sel').length"))
    print('btns', pg.locator('[title^="Encadrer"]').count(), pg.evaluate("document.querySelector('.blk-bar')?.hidden")); pg.locator('[title^="Encadrer la sélection"]').click(); pg.wait_for_timeout(600); print('toast', pg.evaluate("document.querySelector('.toast')?.textContent"))
    assert pg.locator('.block.t-callout').count() == before + 1, 'nouveau cadre'
    first = pg.evaluate("(()=>{const e=document.querySelector('.block[data-id]');return [e.className, e.querySelectorAll(':scope > .kids > .block').length]})()")
    print('premier bloc', first); assert 't-callout' in first[0] and first[1] >= 2
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(600)
    assert pg.locator('.block.t-callout').count() == before, 'undo encadrer'
    # 7) retirer le cadre (menu du bloc) : le contenu reste
    pg.wait_for_timeout(1500); pg.reload(); pg.wait_for_selector('.block'); pg.wait_for_timeout(600)
    tot = pg.locator('.block').count()
    bl = co(); bl.hover(); bl.locator(':scope > .row .handle').click(); pg.wait_for_timeout(300)
    pg.get_by_text('Retirer le cadre').click(); pg.wait_for_timeout(500)
    assert pg.locator('.block').count() == tot, 'contenu conservé'; assert pg.locator('.block.t-callout').count() == 0
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(600); assert pg.locator('.block.t-callout').count() == 1
    pg.screenshot(path='/tmp/frame.png')
    print('erreurs', errs); assert not errs; print('OK'); b.close()
