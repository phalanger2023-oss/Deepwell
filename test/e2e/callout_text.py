"""Cadre : l'emoji est dessiné par le CSS (pas du texte réel) -> les correcteurs ne lisent que la phrase."""
import sys; sys.path.insert(0, 'test/e2e')
from dwh import *
with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_context().new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pid = setup(pg); pg.goto(B + '/#/page/' + pid); pg.wait_for_selector('.t-callout', timeout=8000); pg.wait_for_timeout(600)
    c = pg.locator('.t-callout').first
    assert '💡' not in c.evaluate('e => e.textContent'), 'emoji ne doit pas être du texte'
    assert c.locator('.callout-icon .glyph-em').count() == 1
    assert pg.evaluate("e => getComputedStyle(e, '::before').content", c.locator('.glyph-em').element_handle()).strip('"') == '💡'
    assert 'Un cadre bleu' in c.inner_text()
    print('erreurs', errs); assert not errs; print('OK'); br.close()
