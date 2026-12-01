# v0.3.49 正式版のビルド

Webは web-v0.3.48、Windowsは windows-v0.3.48 を基準とする各作業ブランチを使います。Node.js 22 と package-lock.json の依存関係でビルドします。

    npm ci
    npm test
    npm run build

Web/PWA の配布物は dist です。ローカルでは npm run dev で起動し、/mobile/ を開きます。

Windows ZIPはWindows作業ブランチの BUILD-RELEASE.md に従って作成してください。

ローカルで正式版を起動し、PLAYER_URL と CHROME_PATH を設定して node tests/public-stability.browser.mjs を実行してください。FFmpeg と ffprobe を使用します。試験専用のブラウザープロファイルと入力動画を作成します。

互換性の必須試験とリリース判定は [現代TASLの仕様と互換性管理](TSL-COMPATIBILITY.md) に従います。
