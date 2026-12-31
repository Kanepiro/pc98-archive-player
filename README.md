## TASL v0.3.54-rc2 公開テスト版

一部のMP4ファイルで音声の開始・終了位置がずれる不具合を修正しました。

[ダウンロードと確認範囲](https://github.com/Kanepiro/pc98-archive-player/releases/tag/tasl-v0.3.54-rc2) ・ [使い方と8種類の比較](https://pc98-archive-player-seven.vercel.app/guide/) ・ [再ビルドと復旧](再ビルドと復旧.md)

- **Windows x64**　未署名のZIPを新しいフォルダーへ展開し、TASL-PC-Boost.exeを起動してください。MP4保存の確認範囲はWindows 10のCPU経路です。Windows 11、NVENC、DirectMLは未確認です。
- **Web／PWA**　[動画変換を開く](https://pc98-archive-player-seven.vercel.app/mobile/) 。PC版Chromeで検査しました。Android実機、iPhoneのSafariとホーム画面では未確認です。変換中は画面を開いたままにしてください。
- **Android**　TEST.apkは64ビット端末向けの試験署名版です。アプリIDは `jp.tasl.converter.rc`、内部番号は305403です。実機未確認です。Android 9は仕様上の下限で、同OSのエミュレーターでは文字変換用V8の読み込みエラーが報告されています。音声補正単体と、インストールから変換・保存までの確認状況はリリースノートに記載しています。

作業を終えて、元のファイルと必要な出力を保存してから更新してください。最初は短い動画のコピーでお試しください。

## 構成と旧版

動画版は source/web と source/windows、Androidアプリは source/android にあります。Web-PWAのZIPはサーバー設置用です。配布用ソースは TASL-Public の source.zip、照合値は [SHA256SUMS.txt](SHA256SUMS.txt) を参照してください。ライセンス表示は各製品に同梱しています。

[安定版 v0.3.53](https://github.com/Kanepiro/pc98-archive-player/releases/tag/windows-v0.3.53) ・ [前の公開テスト版 v0.3.54-rc1](https://github.com/Kanepiro/pc98-archive-player/releases/tag/tasl-v0.3.54-rc1) ・ [TASLカメラ](https://tasl-camera.vercel.app/)

TASLカメラは今回の更新対象外です。Androidのビルドに必要な source/camera は従来のまま収録しています。
