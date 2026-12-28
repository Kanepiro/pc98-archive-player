(() => {
  const standalone = matchMedia('(display-mode: standalone)');
  const ios = /iPhone|iPod/i.test(navigator.userAgent);
  const android = /Android/i.test(navigator.userAgent) || navigator.userAgentData?.platform === 'Android';
  const byId = id => document.getElementById(id);
  const url = new URL('./', document.currentScript.src);

  let installPrompt;
  let installed = false;
  let updateGuide;
  // Chrome can offer installation before the page controls are ready.
  if (android) window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    updateGuide?.();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    installPrompt = undefined;
    updateGuide?.();
  });

  document.addEventListener('DOMContentLoaded', () => {
    const homeScreen = standalone.matches || navigator.standalone === true;
    // Since iOS 17.2, new Home Screen apps inherit cookies but have separate local storage.
    if (ios) {
      try {
        const key = 'tasl-camera.font-px';
        const stored = localStorage.getItem(key);
        const cookie = document.cookie.split('; ').find(item => item.startsWith(key + '='));
        const px = Number(homeScreen ? cookie?.slice(key.length + 1) : stored);
        if (Number.isInteger(px) && px >= 16 && px <= 256) {
          if (homeScreen && stored === null) localStorage.setItem(key, String(px));
          if (!homeScreen) document.cookie = key + '=' + px + '; Path=/; Max-Age=2592000; SameSite=Lax; Secure';
        }
      } catch { /* Storage may be restricted in an in-app browser. */ }
    }
    if (homeScreen) {
      document.body.replaceChildren(byId('camera-screen').content);
      void import('./camera.js').catch(() => {
        byId('camera-message').textContent = 'カメラを読み込めませんでした。インターネットに接続してから、ホーム画面の「TASL Camera」を開き直してください。';
      });
      return;
    }

    const install = byId('install-app');
    const external = byId('external-browser');
    const status = byId('install-status');
    const manual = byId('manual-url');
    const copy = byId('copy-url');
    const menuHelp = byId('menu-help');
    const title = byId('install-title');
    const intro = byId('install-intro');
    const browser = android ? 'Chrome' : 'Safari';
    const ua = navigator.userAgent;
    const embedded = /\bwv\b|Twitter|TikTok|musical_ly|BytedanceWebview|Instagram|FBAN|FBAV|FB_IAB|Line\/|GSA\//i.test(ua);
    const inChrome = /Chrome\//.test(ua) && !/EdgA|OPR|SamsungBrowser|Firefox|UCBrowser|YaBrowser|DuckDuckGo/i.test(ua);
    const inSafari = /Version\/[\d.]+.*Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
    const menuAvailable = !embedded && (android ? inChrome : ios && inSafari);
    const pasteStep = ios ? 'Safariを開き、検索欄を長押しして「ペースト」を選び、そのページを開いてください。'
      : 'Chromeを開き、検索欄を長押しして「貼り付け」を選び、そのページを開いてください。';

    if (android || ios) {
      external.href = android
        ? 'intent://' + url.host + url.pathname + '#Intent;scheme=' + url.protocol.slice(0, -1) + ';package=com.android.chrome;end'
        : 'x-safari-' + url.href;
      external.textContent = browser + 'で開く';
      external.addEventListener('click', () => {
        status.textContent = '画面が変わらないときは「リンクをコピー」を押してください。';
        external.classList.remove('install-primary');
        copy.classList.add('install-primary');
      });
    }

    updateGuide = () => {
      const canInstall = !!installPrompt && !installed && !embedded;
      const useMenu = menuAvailable && !canInstall && !installed;
      const handoff = (ios || android) && !installed && !canInstall && !useMenu;
      title.textContent = installed ? 'ホーム画面から撮影する' : 'ホーム画面に追加する';
      if (installed) {
        intro.textContent = 'ホーム画面に「TASL Camera」が追加されたら、アイコンを押してください。カメラの使用を許可し、中央の白い丸を押すと撮影できます。';
        status.textContent = '';
        manual.hidden = true;
      } else if (canInstall) {
        intro.textContent = '下のボタンを押し、次の画面でも「インストール」を押してください。';
      } else if (handoff) {
        intro.textContent = 'まず「' + browser + 'で開く」を押してください。';
      } else if (!useMenu) {
        intro.textContent = 'このリンクをスマートフォンで開いてください。';
      }
      intro.hidden = useMenu;
      byId('android-steps').hidden = !(useMenu && android);
      byId('ios-steps').hidden = !(useMenu && ios);
      byId('after-add').hidden = !(useMenu || canInstall);
      menuHelp.hidden = !useMenu;
      if (!useMenu) menuHelp.open = false;
      byId('ios-menu-help').hidden = !ios;
      byId('android-menu-help').hidden = !android;
      if (canInstall && install.hidden) status.textContent = '';
      install.hidden = !canInstall;
      external.hidden = !(handoff || useMenu);
      external.classList.toggle('install-primary', handoff);
      copy.classList.toggle('install-primary', !ios && !android);
      copy.hidden = installed;
      const actions = byId(useMenu ? 'help-actions' : 'main-actions');
      if (external.parentNode !== actions) actions.append(external, copy);
    };
    updateGuide();

    install.addEventListener('click', async () => {
      const prompt = installPrompt;
      if (!prompt || install.disabled) return;
      install.disabled = true;
      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice.outcome === 'accepted') installed = true;
        else status.textContent = '追加を取り消しました。もう一度追加するには、Chromeの「︙」を押してください。';
      } catch {
        status.textContent = '追加の画面を開けませんでした。Chromeのメニューから追加してください。';
      } finally {
        if (prompt === installPrompt) installPrompt = undefined;
        install.disabled = false;
        updateGuide();
        title.focus();
      }
    });
    copy.addEventListener('click', async () => {
      let copied = false;
      try {
        await navigator.clipboard.writeText(url.href);
        copied = true;
      } catch {
        manual.value = url.href;
        manual.hidden = false;
        manual.focus();
        manual.select();
        try { copied = document.execCommand('copy'); } catch { /* Leave the link selected. */ }
      }
      manual.hidden = copied;
      if (copied) {
        copy.focus();
        status.textContent = 'リンクをコピーしました。' + (android || ios ? pasteStep : 'スマートフォンに送って開いてください。');
      } else {
        status.textContent = 'リンクを長押しして「コピー」を選んでください。' + (android || ios ? pasteStep : '');
      }
    });

    byId('install').hidden = false;
    standalone.addEventListener?.('change', event => { if (event.matches) location.reload(); });
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'}).catch(() => {});
  });
})();
