import {shiftSizes} from './tsl-shift-grid.js';

const descriptions = {
 legacy: '明るさの違いを文字の濃淡で表します。',
 halftone: '丸い文字で新聞の網点のように描きます。',
 quality: '輪郭を描き、文字のちらつきを抑えます。',
 artisan: '170種類の文字から輪郭に合う形を選びます。',
 paint: '輪郭を描き、空いた部分に陰影を加えます。',
 shift: '文字の位置と陰影を調整して描画する試験版です。'
};

const guideDetails = {
 legacy: '映像の明暗を文字の濃淡で表します。色の輪郭補助は詳細設定で調整できます。',
 halftone: '空白と「。ｏＯ◎」を使い、映像の明暗を5段階の網点で表します。',
 quality: '輪郭を字形で描き、前後の画面で文字がちらつくのを抑えます。',
 artisan: '170文字の字形を輪郭と照合し、合う文字がないマスは空白にします。',
 paint: '輪郭を優先して描き、空いたマスに4段階の陰影を加えます。',
 shift: '文字の位置をセル内で調整し、輪郭と陰影を描きます。モード6は試験的な文字アート変換機能です。変換に時間がかかる場合があります。今後、仕様や変換方式が変更される可能性があります。'
};

export function setupModeGuide(select, guide) {
 for (const option of select.options) {
  const title = document.createElement('dt'), detail = document.createElement('dd');
  title.textContent = option.text;
  detail.textContent = guideDetails[option.value];
  guide.append(title, detail);
 }
}

export function describeMode(mode) { return descriptions[mode]; }

export function setConversionAction(label, repeat = false) {
 const button = document.getElementById('convert-tsl');
 const anchor = repeat ? document.querySelector('#tsl-result .result-actions') : document.getElementById('cancel-tsl');
 if (button.parentElement !== anchor.parentElement) {
  if (repeat) anchor.after(button);
  else anchor.before(button);
 }
 button.textContent = label;
 button.classList.toggle('primary', !repeat);
 button.classList.toggle('convert-action', !repeat);
}

export function setCellOptions(field, mode) {
 const profile = mode === 'shift' || mode === 'paint' ? mode : 'artisan';
 if (field.dataset.profile === profile) return;
 const sizes = profile === 'shift' ? shiftSizes : profile === 'paint' ? [20,30,40,60] : [30,40,60];
 const standard = profile === 'shift' ? 20 : 60;
 const prior = Number(field.value);
 field.replaceChildren(...sizes.map(size => new Option(size + 'px' + (size === standard ? '（標準）' : ''), String(size))));
 field.value = String(sizes.includes(prior) ? prior : standard);
 field.dataset.profile = profile;
}

export function showSource(file, dimensions, error) {
 const drop = document.getElementById('video-drop');
 drop.classList.add('has-file');
 drop.querySelector('.file-prompt').hidden = true;
 drop.querySelector('.file-info').hidden = false;
 const name = document.getElementById('video-name');
 name.textContent = file.name;
 name.title = file.name;
 const info = document.getElementById('video-meta');
 const size = (file.size / 1048576).toLocaleString('ja-JP',{maximumFractionDigits:2}) + ' MiB';
 const seconds = dimensions?.duration;
 info.textContent = error || (dimensions
  ? [dimensions.width + '×' + dimensions.height + 'px', Number.isFinite(seconds) ? seconds.toLocaleString('ja-JP',{maximumFractionDigits:1}) + '秒' : '', size].filter(Boolean).join(' · ')
  : '動画情報を読み込み中…');
 document.getElementById('video-choose').textContent = '選び直す';
}
