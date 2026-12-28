import assert from 'node:assert/strict';

export function standaloneAndroid() {
  const match = window.matchMedia.bind(window);
  window.matchMedia = query => query === '(display-mode: standalone)' ? match('(min-width: 0px)') : match(query);
}

export async function checkInstallGuide(context, platform) {
  const page = await context.newPage();
  const isAndroid = platform === 'Android';
  const errors = [];
  const modules = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => modules.push(new URL(request.url()).pathname));
  try {
    await page.addInitScript(() => {
      if (location.host !== 'camera.test') return;
      const app = new URLSearchParams(location.search).get('source');
      Object.defineProperty(navigator, 'userAgent', {value:navigator.userAgent + ' ' + app, configurable:true});
      document.addEventListener('click', event => {
        if (event.target.id === 'external-browser') event.preventDefault();
      });
      window.cameraRequests = 0;
      Object.defineProperty(navigator, 'mediaDevices', {configurable:true, value:{
        getUserMedia() { window.cameraRequests++; throw Error('unexpected camera request'); }
      }});
      Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{
        async writeText(text) { if (window.denyCopy) throw Error('blocked'); window.copied = text; }
      }});
    });
    for (const [host, app] of [['x.com', 'Twitter'], ['www.tiktok.com', 'TikTok']]) {
      const target = 'https://camera.test/?source=' + app + '#camera';
      await page.route('https://' + host + '/fixture', route => route.fulfill({
        contentType:'text/html', body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
          '<a style="display:block;padding:20px" href="' + target + '">TASL Camera</a>'
      }));
      await page.goto('https://' + host + '/fixture');
      await page.getByRole('link', {name:'TASL Camera'}).tap();
      await page.locator('#install').waitFor();
      assert.equal(await page.locator('#external-browser').innerText(), isAndroid ? 'Chromeで開く' : 'Safariで開く');
      assert.equal(await page.locator('#external-browser').getAttribute('href'), isAndroid
        ? 'intent://camera.test/#Intent;scheme=https;package=com.android.chrome;end' : 'x-safari-https://camera.test/');
      const guideText = await page.locator('#install').innerText();
      assert.doesNotMatch(guideText, /PWA|WebView|Service Worker|JavaScript|Chromeのメニュー|Webアプリとして開く/i);
      assert.doesNotMatch(guideText, isAndroid ? /iPhone|Safari/ : /Android|Chrome/);
      const action = page.locator('#main-actions .install-primary:visible');
      assert.equal(await action.count(), 1);
      assert.ok((await action.boundingBox()).height >= 56);
      await page.locator('#external-browser').tap();
      assert.match(await page.locator('#install-status').innerText(), /リンクをコピー/);
      assert.equal(await action.innerText(), 'リンクをコピー');
      assert.equal(await page.locator('#install-app').isVisible(), false);
      assert.equal(await page.locator('video').count(), 0);
      await page.locator('#copy-url').tap();
      assert.equal(await page.evaluate(() => window.copied), 'https://camera.test/');
      assert.match(await page.locator('#install-status').innerText(), isAndroid ? /Chrome.*貼り付け/ : /Safari.*ペースト/);
      await page.evaluate(() => { window.denyCopy = true; document.execCommand = () => { throw Error('blocked'); }; });
      await page.locator('#copy-url').tap();
      assert.equal(await page.locator('#manual-url').inputValue(), 'https://camera.test/');
      assert.equal(await page.locator('#manual-url').isVisible(), true);
      assert.equal(await page.evaluate(() => window.cameraRequests), 0);
    }
    await page.goto('https://camera.test/');
    await page.locator(isAndroid ? '#android-steps' : '#ios-steps').waitFor();
    assert.equal(await page.locator('#external-browser').isVisible(), false);
    assert.match(await page.locator('#install').innerText(), isAndroid ? /︙.*[\s\S]*インストールしてショートカットを作成/ : /共有ボタン[\s\S]*ホーム画面に追加[\s\S]*Webアプリとして開く/);
    await page.locator('#menu-help summary').tap();
    assert.equal(await page.locator('#copy-url').isVisible(), true);
    if (!isAndroid) assert.match(await page.locator('#menu-help').innerText(), /アクションを編集/);
    await page.locator('#menu-help summary').tap();
    if (isAndroid) {
      for (const outcome of ['error', 'dismissed', 'accepted']) {
        await page.evaluate(outcome => {
          window.promptCount = 0;
          const event = Object.assign(new Event('beforeinstallprompt', {cancelable:true}), {
            prompt() { window.promptCount++; if (outcome === 'error') throw Error('mock platform error'); }, userChoice:Promise.resolve({outcome})
          });
          window.dispatchEvent(event);
        }, outcome);
        assert.equal(await page.locator('#android-steps').isVisible(), false);
        assert.equal(await page.locator('#external-browser').isVisible(), false);
        assert.ok((await page.locator('#install-app').boundingBox()).height >= 56);
        await page.getByRole('button', {name:'インストール',exact:true}).tap();
        assert.equal(await page.evaluate(() => window.promptCount), 1);
        assert.equal(await page.locator('#install-app').isVisible(), false);
        assert.equal(await page.locator('#android-steps').isVisible(), outcome !== 'accepted');
        if (outcome !== 'accepted') assert.match(await page.locator('#install-status').innerText(), /Chrome/);
      }
      await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
      assert.match(await page.locator('#install').innerText(), /ホーム画面.*アイコン.*白い丸/);
      assert.equal(await page.evaluate(() => window.cameraRequests), 0);
    } else {
      // WebKit copies cookies, not localStorage, when creating a new Home Screen app.
      await page.evaluate(() => localStorage.setItem('tasl-camera.font-px', '51'));
      await page.reload();
      assert.ok((await context.cookies()).some(c => c.name === 'tasl-camera.font-px' && c.value === '51'));
      await page.evaluate(() => localStorage.removeItem('tasl-camera.font-px'));
    }
    assert.equal(modules.includes('/camera.js'), false);
    assert.deepEqual(errors, []);
    console.log('PASS:', platform, 'X/TikTok link fixtures, no camera, install instructions and clipboard fallback.');
  } finally { await page.close(); }
}
