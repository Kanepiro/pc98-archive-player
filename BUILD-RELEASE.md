# v0.3.53 公開前確認版のビルド

基準は windows-v0.3.52（29eaddb90c570836c589a6de2ec1ccb6d3225605）です。Node.js 22 と package-lock.json の依存関係を使用します。

    npm ci
    npm test
    npm run build

Web/PWA の配布物は dist の内容です。配布ZIPには dist の直下からファイルを格納します。npm run dev で /mobile/ と /windows/ を確認できます。サービスワーカーを試す場合は npm run build 後の dist を localhost で配信してください。

## Windows x64

公開版 v0.3.49 納品物のソースZIP（windows/ を含むもの）とWindows配布ZIP、Python 3.12、GNU patch、llvm-mingw-20241015-ucrt-x86_64 を使用します。既存のアーカイブを読み取り専用で指定し、このクローン内の新しいフォルダーに展開・ビルドします。

    python scripts/build-windows-paint.py --source-zip "<v0.3.49 ソースZIP>" --runtime-zip "<v0.3.49 Windows ZIP>" --toolchain "<llvm-mingw のディレクトリ>" --patch "<GNU patch 実行ファイル>" --out verification/private/windows-review

正式版の配布用READMEを生成するときは --official を付けます。スクリプトは両方の入力のSHA-256を確認し、公開版Windowsソースにモード5、v0.3.51、v0.3.52、v0.3.53の差分を適用してランチャーとアプリをビルドします。出力先に配布ZIP、ZIP内にファイル別の SHA256SUMS.json と RELEASE-BUILD.json を作ります。

## 回帰試験

Chrome実行ファイルを CHROME_PATH、起動したローカルプレイヤーを PLAYER_URL に設定します。74作品のファイル対応表 TSL_FILE_MAP と旧版の判定データ TSL_EVIDENCE の準備は [互換性管理](TSL-COMPATIBILITY.md) に従います。

    node tests/release-compatibility.browser.mjs
    node tests/public-stability.browser.mjs

モード5の同一動画比較は tests/paint-parity.browser.mjs で行います。PAINT_DIST、PAINT_CLIP、PAINT_RESULTS にビルド、入力ファイル、記録先を指定します。正本は PAINT_REFERENCE=1 で実行し、公開版は PAINT_ORACLE にその results.json を指定します。公開版の通常試験では4サイズについて連続変換、16フレームでの中止、再開を行います。PAINT_CPU=1 でブラウザーのGPUを無効化できます。PWA更新は tests/paint-update.browser.mjs、Windowsの音声付き書出しは tests/paint-native-mp4.py を使用します。試験条件と実測値は [v0.3.50 検証報告](RELEASE-v0.3.50.md) に記載しています。

## TSL 境界試験

    node tests/tsl-boundary.mjs <試験用の新規フォルダー>

実際に256 MiB・10,000フレームのTSLを生成し、再解析、1バイト前後、9,999／10,001フレームを確認します。生成先には約257 MiBの空き容量が必要です。

## モード6の比較

既存の変換比較スクリプトに PARITY_MODE=shift を指定すると7サイズを試験します。PAINT_DIST にビルド済み資材、PAINT_CLIP に音声付き動画（17フレーム以上）、PAINT_RESULTS に出力先を指定します。最初にhome.22で PAINT_REFERENCE=1 を指定し、公開版の PAINT_ORACLE にその results.json を指定します。WindowsのGPU用PTX、OpenCLソース、ブラシ表は scripts/windows/shift-kernels に格納しています。
