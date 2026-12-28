## TASL 0.3.54-rc1 公開テスト版

動画や写真を文字で描くTASLに、2つのモードを追加しました。モード7は輪郭を線で描き、モード8はその線を残して空いた部分に点で陰影を付けます。どちらも文字のマスは20px固定です。

- **Windows x64**　TASL-PC-BoostのZIPを新しいフォルダーに展開し、TASL-PC-Boost.exeを起動してください。
- **Android**　TEST.apkはAndroid 9以上の64ビット端末向けの試験署名版です。実機での起動、消灯中の変換、通知、更新は未確認です。正式版で入れ直しが必要になる場合があります。最初は短い動画のコピーでお試しください。
- **iPhone・AndroidのWeb版**　[動画変換を開く](https://pc98-archive-player-seven.vercel.app/mobile/) 。変換中は画面を開いたままにしてください。
- **TASLカメラ**　[撮影する](https://tasl-camera.vercel.app/) 。シャッターを押すごとに8種類から自動で1つが選ばれます。

[使い方と8種類の比較](https://pc98-archive-player-seven.vercel.app/guide/) ・ [従来の安定版 v0.3.53](https://github.com/Kanepiro/pc98-archive-player/releases/tag/windows-v0.3.53)

スマートフォン実機での動作と長尺動画の品質は未確認です。変換速度はモードや環境によって変わります。更新前に作業を終え、元のファイルと必要な出力を保存してください。公開テスト用の配布物に「限定試験用」と表示される箇所があります。

Web-PWAとCameraのZIPはサーバー設置用です。全製品のソースはTASL-Publicのsource.zip、ダウンロードファイルの照合値はSHA256SUMS.txtをご覧ください。各製品のライセンス表示を同梱しています。

## ソースの構成

動画版は source/web と source/windows、カメラは source/camera、Androidアプリは source/android にあります。再ビルド手順と各製品のライセンス表示をご確認ください。Web配布ページのリンクは配信時に更新されます。
