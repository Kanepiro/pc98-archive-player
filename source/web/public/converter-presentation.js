import {AAConverter,isAA,aaEngine,validateAA} from './aa5.js';
import {shiftSizes} from './tsl-shift-grid.js';

const descriptions={
 "legacy": "明るい所と暗い所を、文字の濃さの違いで表します。",
 "halftone": "丸い文字の大きさを変えて、新聞写真のように描きます。",
 "quality": "輪郭に文字を合わせ、動画で文字がちらつくのを抑えます。",
 "artisan": "170種類の文字から、線の形に合うものを選びます。",
 "paint": "輪郭を描き、空いた部分に点で4段階の陰影を付けます。",
 "shift": "文字の位置をマスの中で調整し、輪郭と陰影を描きます。",
 "aa5": "影を付けず、輪郭の線だけをくっきり描きます。 文字サイズは20px固定。5pxは輪郭処理の幅です。",
 "aa5paint": "モード7の線をそのまま残し、空いた部分に陰影を付けます。 文字サイズは20px固定。5pxは輪郭処理の幅です。"
};
const guideDetails=descriptions;
export function setupModeGuide(select, guide) {
 for (const option of select.options) {
  const title = document.createElement('dt'), detail = document.createElement('dd');
  title.textContent = option.text;
  detail.textContent = guideDetails[option.value];
  const picture=document.createElement('img');
  picture.src='/guide/m'+(option.index+1)+'.png';picture.loading='lazy';picture.alt=option.text+'の変換例';
  picture.style.cssText='display:block;width:100%;max-width:480px;margin:8px 0 18px';
  detail.append(picture);guide.append(title,detail);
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
 if(isAA(mode)){
  field.dataset.profile='aa5';field.replaceChildren(new Option('20px固定','20'));field.value='20';return;
 }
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
