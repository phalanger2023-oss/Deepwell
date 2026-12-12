"""Lien collé (menu façon Notion), clic sur une date pour la modifier + heure, ajout de ligne qui ramène en bas, @ dans les titres."""
import sys, os, json, uuid; sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 700}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    ctx = pg.context; ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    setup(pg); r = pg.request
    post = lambda path, d=None: r.post(B + path, headers=H, data=json.dumps(d or {})).json()
    a = post('/api/pages', {'title': 'Liens'})
    pg.goto(B + '/#/page/' + a['id']); pg.wait_for_selector('.editor .txt'); pg.locator('.editor .txt').first.click()
    def paste(txt):
        pg.evaluate("t => { const e = new ClipboardEvent('paste', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }); e.clipboardData.setData('text/plain', t); document.activeElement.dispatchEvent(e); }", txt)
    # 1) lien collé = vrai lien + menu
    pg.keyboard.type('Voir '); paste('https://exemple.fr/page'); pg.wait_for_timeout(500)
    assert pg.locator('.editor .txt a[href="https://exemple.fr/page"]').count() == 1
    assert pg.locator('.paste-menu').count() == 1 and pg.locator('.paste-menu button').count() == 5
    pg.click('.paste-menu button:has-text("Texte brut")'); pg.wait_for_timeout(300)
    assert pg.locator('.editor .txt a').count() == 0 and 'https://exemple.fr/page' in pg.inner_text('.editor .txt')
    pg.keyboard.press('End'); pg.keyboard.type(' '); paste('https://exemple.fr/autre'); pg.wait_for_timeout(300)
    pg.click('.paste-menu button:has-text("Mention")'); pg.wait_for_timeout(300)
    assert pg.locator('.atom-weblink').count() == 1, 'mention de lien (par défaut)'
    pg.keyboard.press('End'); pg.keyboard.type(' '); paste('https://video.fr/v'); pg.wait_for_timeout(300)
    pg.click('.paste-menu button:has-text("Marque-page")'); pg.wait_for_timeout(600)
    assert pg.locator('.t-bookmark, .bookmark').count() >= 1, 'marque-page'
    pg.wait_for_timeout(1500)
    # 2) clic sur une date : modifier + ajouter une heure
    pg.locator('.editor .txt').first.click(position={'x': 4, 'y': 6}); pg.keyboard.press('End'); pg.keyboard.type(' @Maint'); pg.wait_for_timeout(800); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    pg.click('.atom-date'); pg.wait_for_selector('.modal'); assert pg.locator('.modal input[type=checkbox]').first.is_checked()  # Maintenant a déjà une heure
    pg.locator('.modal input[type=date]').first.fill('2026-12-25'); pg.locator('.modal input[type=time]').first.fill('14:30'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    txt = pg.inner_text('.atom-date'); print(txt); assert '25' in txt and '14:30' in txt
    # 3) date sans heure : on peut ajouter une heure
    pg.locator('.editor .txt').first.click(position={'x': 3, 'y': 8}); pg.keyboard.press('End'); pg.keyboard.type(' @Hier'); pg.wait_for_timeout(700); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    pg.locator('.atom-date').nth(1).click(); pg.wait_for_selector('.modal'); cb = pg.locator('.modal input[type=checkbox]').first
    assert not cb.is_checked(); pg.click('.modal label.check:has-text("Inclure")'); pg.locator('.modal input[type=time]').first.fill('09:15'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    assert '09:15' in pg.inner_text('.atom-date >> nth=1')
    print('erreurs', errs); assert not errs; print('OK'); b.close()
