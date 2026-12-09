# TASL Archive Player v0.3.51

2026年12月9日公開。スマートフォン向けWeb/PWA版とWindows x64版の共通更新です。

[Web/PWAを開く](https://pc98-archive-player-seven.vercel.app/mobile/) ／ [Windows x64版ZIP](https://github.com/Kanepiro/pc98-archive-player/releases/download/windows-v0.3.51/TASL-PC-Boost-v0.3.51-Windows-x64.zip) ／ [SHA-256一覧](https://github.com/Kanepiro/pc98-archive-player/releases/download/windows-v0.3.51/SHA256SUMS.txt)

## 変更点

- 縦9:16（1080×1920）、縦3:4（1080×1440）、横16:9（1920×1080）、横4:3（1440×1080）、PC-98実寸（非推奨）を選べます。端末の縦画面比率に依存する選択肢を廃止しました。
- TSLの読み込みと書き出しの上限を256 MiB（268,435,456バイト）・10,000フレームに統一しました。指定したfpsで上限を超える場合は、動画を分割するかfpsを下げてください。
- TSLの読み込み、ページ解析、画面・文字位置・字形の検証を別スレッドで行い、実際の進捗を表示します。
- 既存TSLは従来どおり開けます。新しい縦9:16・横16:9の出力寸法を記録した作品はv0.3.51以降で開いてください。

## 更新方法

Windows版は旧版を終了し、ZIP全体を新しいフォルダーに展開して TASL-PC-Boost.exe を起動します。旧版と保存データは残してください。Web/PWAはオンラインで開き、「更新を適用」が表示されたら押してください。再読み込み後にv0.3.51をご確認ください。

## 確認した範囲

Windows上のChromeで両版の5種類のMP4出力をデコードし、解像度を確認しました。256 MiB・10,000フレームのTSLを実際に生成して読み込み、1バイト・1フレーム超過時のエラーも確認しました。自動テスト127件、両版それぞれで過去74作品の画素・時刻・終端・逆シークの照合に合格しました。Windows版のEXE起動、Web/PWAのオフライン動作も確認済みです。

Android・iOS実機、Windows 11、インストール済みPWAの専用ウィンドウ、NVENC出力、最大容量作品の全時間再生・MP4化は未検証です。端末の空きメモリーによっては上限内でも読み込めない場合があります。ブラウザーのMP4書き出しは300秒以内です。Windows版は署名なしです。

[旧版 v0.3.50](https://github.com/Kanepiro/pc98-archive-player/releases/tag/windows-v0.3.50)
