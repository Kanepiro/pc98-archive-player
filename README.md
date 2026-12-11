# TASL Archive Player Boost v0.3.53 公開前確認版

「動画 → TSL」で「モード6（試験版）」を選びます。固定40文字で輪郭と陰影を描きます。セルサイズは20・30・40・60・80・100・120pxで、初期値は20pxです。モード6は試験的な文字アート変換機能です。変換に時間がかかる場合があります。今後、仕様や変換方式が変更される可能性があります。

WindowsではCUDAまたはOpenCLで字形照合を行います。Web/PWAではWebGL2で輝度を取得し、CPUで字形を照合します。各工程にはCPUによる代替処理があります。以下の配布リンクは正式公開中の版です。

- [スマートフォン版を開く（Web/PWA）](https://pc98-archive-player-seven.vercel.app/mobile/)
- [Windows x64版 v0.3.52をダウンロード（ZIP）](https://github.com/Kanepiro/pc98-archive-player/releases/download/windows-v0.3.52/TASL-PC-Boost-v0.3.52-Windows-x64.zip)
- [正式リリース・SHA-256・ソース](https://github.com/Kanepiro/pc98-archive-player/releases/tag/windows-v0.3.52) ／ [更新履歴](CHANGELOG.md) ／ [検証結果](RELEASE-v0.3.52.md)
- [旧版 v0.3.51](https://github.com/Kanepiro/pc98-archive-player/releases/tag/windows-v0.3.51)

[v0.3.53 モード6の検証結果と実機確認範囲](RELEASE-v0.3.53.md)

MAG・TSL・MMSの再生、動画からTSL文字アニメーションへの変換、MP4出力に対応するフリーウェアです。素材は端末内で処理します。

Windows版では最後のTASLタブを閉じると約7秒後に専用サーバーと変換エンジンが終了します。再読み込みやタブ切り替えでは終了しません。起動後90秒以内に画面が接続しない場合も終了します。

Web/PWA版では画面を閉じると変換、読み込み、MP4出力、再生を中断します。オフラインキャッシュと保存済みの再開データは維持します。

出力設定は5種類で、TSLの読み込み進捗を表示します。読み書きの上限は256 MiB・10,000フレームです。[TSLの対応仕様](TSL-COMPATIBILITY.md)

「MP4へ自動変換」は初期設定がOFFで、選択は1回の変換だけに適用されます。

## 使い方

WindowsはZIPを新しいフォルダーへ展開し、旧版を終了してからTASL-PC-Boost.exeを起動します。Web/PWAは上記URLをChrome/Edge等で開きます。

「ファイルを開く」でMAG・TSL・MMSを再生できます。「動画→TSL」では動画を選び、変換方式と出力設定を確認して「変換」を押します。「おまかせ画質設定」は端末内で解析します。明るさ・コントラストなどを手動で調整するときは「詳細設定」を開いてください。変換後は「保存・再生」からファイルを保存するか、プレーヤーで確認できます。

モード1は従来の濃淡変換、モード2は丸文字の5階調、モード3は高画質・ちらつき抑制です。モード4は170文字で輪郭を描き、30・40・60pxから選べます。モード5は40文字で輪郭を描き、空いたセルに点で陰影を付けます。20・30・40・60pxから選べます。モード4・5の標準は60px、モード6の標準は20pxです。小さいセルほど細かく配置できます。

自動補正は複数の場面を実際に文字変換して設定を選びます。手動設定も使用できます。変換途中のデータは16フレームごとに保存し、同じ動画を選び直して再開できます。TSLファイルには元動画の音声は保存しません。変換直後に元動画と合わせてMP4へ出力すると音声付きで保存できます。

縦9:16（1080×1920）・縦3:4（1080×1440）・横16:9（1920×1080）・横4:3（1440×1080）・PC-98実寸（非推奨）から選択します。TSLの読み書きは256 MiB（268,435,456バイト）・10,000フレームまでです。読み込み中は解析と検証の進み具合を表示します。旧TSLの読み込みに対応します。新しい40/30pxのTSLはv0.3.47以降を使用してください。

PWAの「オフライン準備済み」表示後はアプリをオフラインで開けます。更新時に保存データを削除する必要はありません。Windows公開版は標準ポート39083、保存領域 `%LOCALAPPDATA%/TASL-Faithful-Boost` を従来どおり使用します。

## 対応状況

Windows上のChromeでWeb版とWindows版のEXE起動後の操作を検証しました。Windows 11、Android・iOS実機、NVENC出力は未検証です。細線や淡色の輪郭は欠ける場合があり、自動補正の効果も素材に依存します。

Windowsは汎用x64/SSE2向け。利用できるGPU処理を実行時に選び、失敗時はCPUへ切り替えます。AVX/AVX2/FMA/SSE4を必須としません。MP4はH.264/8bit/yuv420p、AAC-LC、faststart。署名なしの実行ファイルです。

## ビルド

`npm ci`、`npm test`、`npm run build`。Webの配布物はdistです。Windowsの追加手順はBUILD-RELEASE.mdを参照してください。Windowsのビルドとパッケージ作成は `scripts/build-windows-paint.py` を使用します。

通常ビルドは保存済みの字形マスクを使用します。再校正用 `scripts/build-mode4-small.py` はPython/Pillow、`scripts/build-halftone-atlas.mjs` はPlaywright/Chromeを使います。MMSのWASMソースを変更した場合は同梱ビルド手順に従って再生成してください。

ライセンスと同梱ライブラリーの表記はLICENSE・licenses/を参照してください。
