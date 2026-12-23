"""Notifications téléphone : icônes de l'application tirées de l'icône du site, bouton « Activer sur cet appareil » (le service de push est simulé : pas d'Internet ici)."""
import sys, os, json, struct, time
sys.path.insert(0, os.path.dirname(__file__))
from dwh import *
from playwright.sync_api import sync_playwright
STUB = """
(() => {
  let sub = null; const key = new Uint8Array(65);
  const fake = { pushManager: {
    getSubscription: async () => sub,
    subscribe: async (o) => { sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/e2e-test-endpoint', options: { applicationServerKey: o.applicationServerKey.buffer },
      toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BTestKeyP256dh', auth: 'testAuth' } }; }, unsubscribe: async () => { sub = null; return true; } }; return sub; } } };
  Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => Promise.resolve(fake) });
  Notification.requestPermission = async () => 'granted';
  Object.defineProperty(Notification, 'permission', { get: () => 'default' });
})();
"""
def dims(b): return struct.unpack('>II', b[16:24])
with sync_playwright() as pw:
    br = pw.chromium.launch(); ctx = br.new_context(viewport={'width': 1100, 'height': 900}); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    setup(pg); r = pg.request
    # --- icônes = icône du site ---
    base_icon = r.get(B + '/app-icon-192.png').body()
    assert r.put(B + '/api/settings', headers=H, data=json.dumps({'favicon': 'lucide:bell:blue'})).status == 200
    pg.goto(B + '/'); pg.wait_for_selector('.abs-bell', timeout=8000)
    for _ in range(40):
        s = r.get(B + '/api/appicons').json()['sig']
        if s: break
        time.sleep(0.25)
    assert s, 'les icônes de l’application doivent être créées à partir de l’icône du site'
    i192 = r.get(B + '/app-icon-192.png').body(); i512 = r.get(B + '/app-icon-512.png').body(); mk = r.get(B + '/app-icon-maskable-512.png').body()
    assert i192[:4] == b'\x89PNG' and dims(i192) == (192, 192) and dims(i512) == (512, 512) and dims(mk) == (512, 512), (dims(i192), dims(i512), dims(mk))
    assert i192 != base_icon, 'icône personnalisée, pas celle de base'
    open('/tmp/app-icon-site.png', 'wb').write(i512)
    man = r.get(B + '/manifest.webmanifest').json(); assert f'?v={s}' in man['icons'][0]['src'], man
    # emoji et vectorielle : une icône d'application valide et différente de celle de base
    for fav, out in [('🛴', '/tmp/app-icon-emoji.png'), ('lucide:graduation-cap:purple', '/tmp/app-icon-vector.png')]:
        before = r.get(B + '/api/appicons').json()['sig']
        r.put(B + '/api/settings', headers=H, data=json.dumps({'favicon': fav})); pg.reload(); pg.wait_for_selector('.abs-bell', timeout=8000)
        for _ in range(40):
            s2 = r.get(B + '/api/appicons').json()['sig']
            if s2 and s2 != before: break
            time.sleep(0.25)
        assert s2 and s2 != before, f'icône {fav} non générée'
        i = r.get(B + '/app-icon-512.png').body(); m2 = r.get(B + '/app-icon-maskable-512.png').body(); assert dims(i) == (512, 512) and dims(m2) == (512, 512); open(out, 'wb').write(i); open(out.replace('.png', '-mask.png'), 'wb').write(m2)
    man = r.get(B + '/manifest.webmanifest').json(); assert man['id'] == '/' and man['shortcuts'] and any(x['purpose'] == 'maskable' for x in man['icons']), man
    # le logo est retiré : retour aux icônes de base
    r.put(B + '/api/settings', headers=H, data=json.dumps({'favicon': ''})); pg.reload(); pg.wait_for_selector('.abs-bell', timeout=8000)
    for _ in range(40):
        if not r.get(B + '/api/appicons').json()['sig']: break
        time.sleep(0.25)
    assert not r.get(B + '/api/appicons').json()['sig'] and r.get(B + '/app-icon-192.png').body() == base_icon
    # --- bouton d'activation (service de push simulé) ---
    pg2 = ctx.new_page(); pg2.on('pageerror', lambda e: errs.append(str(e))); pg2.add_init_script(STUB)
    pg2.goto(B + '/'); pg2.wait_for_selector('.abs-bell', timeout=8000); pg2.evaluate("window.consoleExt('/absences','fenetre',()=>{})"); pg2.wait_for_selector('.abs-push')
    pg2.wait_for_selector('text=Pas encore activées')
    pg2.click('button:has-text("Activer sur cet appareil")'); pg2.wait_for_selector('.abs-status:has-text("✅")', timeout=5000)
    devs = r.get(B + '/api/push').json()['devices']; assert len(devs) == 1 and 'Chrome' in devs[0]['label'], devs
    assert pg2.is_visible('.abs-dev'); pg2.screenshot(path='/tmp/push_modal.png')
    pg2.click('button:has-text("Désactiver sur cet appareil")'); pg2.wait_for_selector('.abs-status:has-text("Pas encore")', timeout=5000)
    assert r.get(B + '/api/push').json()['devices'] == [], 'appareil retiré côté serveur'
    assert not errs, errs
    print('OK push'); br.close()
