import { calibrate, loadFont } from './mode1.js';
import { filename, record, writePNG } from './files.js';
import { pngBlob } from './png.js';
import { snapshot } from './shot.js';
import { photoProgress } from './progress.js';
import { cameraMeter } from './exposure.js';
import { startDownload, pendingDownloads, checkDownloadWorker } from './downloads.js';
import { prepareShutterSound, playShutterSound } from './shutter-sound.js';

const byId = id => document.getElementById(id);
const video = byId('live');
const shutter = byId('shutter');
const flip = byId('flip');
const photos = byId('photos');
const slider = byId('size');
const cameraMessage = byId('camera-message');
const browserHelp = byId('browser-help');
const openBrowser = byId('open-browser');
const saveMessage = byId('save-message');
let meter;
let retryDownloads = [];
const ios = /iPhone|iPod/i.test(navigator.userAgent);
const android = /Android/i.test(navigator.userAgent);
// Some in-app browsers never settle a camera request. Their UA is only a hint
// for a pending request; an actual failure also gets help in unmarked webviews.
const inAppBrowser = !navigator.standalone && !matchMedia('(display-mode: standalone)').matches &&
  (/\bwv\b|Twitter|Instagram|FBAN\/|FBAV\/|FB_IAB|Line\/|TikTok/i.test(navigator.userAgent) ||
    (ios && /AppleWebKit\//i.test(navigator.userAgent) && !/Safari\//i.test(navigator.userAgent)));
const appURL = new URL('./', import.meta.url);
if ((android || ios) && appURL.protocol === 'https:') {
  openBrowser.href = android
    ? `intent://${appURL.host}${appURL.pathname}#Intent;scheme=https;package=com.android.chrome;end`
    : 'x-safari-' + appURL.href;
  openBrowser.textContent = android ? 'Chromeで開く' : 'Safariで開く';
  openBrowser.hidden = false;
}
const writeFolder = !ios && typeof window.showDirectoryPicker === 'function';
const progress = photoProgress(byId('photo-progress'), writeFolder);
const options = { mode: 'readwrite' };
const retrySave = 'スマートフォンの空き容量を確認して、白い丸をもう一度押してください。';

let stream, generation = 0, opening = false, facing = 'environment';
let ramp, initialized = false, folder, allowed = false, choosing = false;
let replaceFolder = false, requestedPersistence = false;
let draining = false, rescan = false, saveFailed = false, journalWrites = 0;
const uncommitted = [];

function refresh() {
  shutter.toggleAttribute('data-capture-unavailable', !initialized || opening || choosing || journalWrites >= 4 ||
    (stream && video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA));
  flip.disabled = !stream || opening || choosing;
  flip.setAttribute('aria-label', facing === 'user' ? 'アウトカメラに切り替える' : 'インカメラに切り替える');
}
function showSize() {
  byId('size-value').firstChild.textContent = slider.value + ' ';
  slider.setAttribute('aria-valuetext', slider.value + ' px');
  slider.style.setProperty('--fill', (Number(slider.value) - 16) / 2.4 + '%');
}
try {
  const saved = Number(localStorage.getItem('tasl-camera.font-px'));
  if (Number.isInteger(saved) && saved >= 16 && saved <= 256) slider.value = saved;
} catch { /* Private browsing can restrict settings. */ }
showSize();
slider.addEventListener('input', () => {
  showSize();
  try { localStorage.setItem('tasl-camera.font-px', slider.value); }
  catch { saveMessage.textContent = '次回もこの大きさにするには、撮影前に文字サイズを合わせてください。'; }
});

function stopCamera() {
  meter?.stop(); meter = undefined;
  generation++;
  browserHelp.hidden = true;
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
  video.srcObject = null;
  opening = false;
  refresh();
}
async function startCamera(next = facing, switching = false) {
  const previous = facing;
  stopCamera();
  const serial = generation;
  opening = true;
  cameraMessage.textContent = 'カメラを起動しています… 使用を聞かれたら「許可」を押してください。';
  refresh();
  const waitHint = inAppBrowser ? setTimeout(() => {
    if (serial !== generation) return;
    cameraMessage.textContent = 'カメラの起動を待っています。許可を求められたら「許可」を選んでください。';
    browserHelp.hidden = false;
  }, 15000) : undefined;
  try {
    if (typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      cameraMessage.textContent = 'この画面ではカメラを使えません。まずホーム画面の「TASL Camera」を開き直してください。';
      browserHelp.hidden = false;
      return;
    }
    const result = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
      facingMode: switching ? { exact: next } : { ideal: next },
      width: { ideal: 4096 }, height: { ideal: 3072 }
    } });
    if (serial !== generation) { result.getTracks().forEach(track => track.stop()); return; }
    stream = result;
    const track = stream.getVideoTracks()[0];
    facing = track.getSettings?.()?.facingMode || next;
    video.classList.toggle('front', facing === 'user');
    track.addEventListener('ended', () => {
      if (serial !== generation) return;
      const duringStartup = opening;
      stopCamera();
      browserHelp.hidden = !duringStartup;
      cameraMessage.textContent = 'カメラが止まりました。中央の白い丸を押して、もう一度開いてください。';
    }, { once: true });
    video.srcObject = stream;
    await video.play();
    if (serial !== generation) return;
    meter = cameraMeter(video, track);
    meter.set(true);
    browserHelp.hidden = true;
    cameraMessage.textContent = '';
  } catch (error) {
    if (serial !== generation) return;
    stopCamera();
    if (switching && error?.name !== 'NotAllowedError') {
      await startCamera(previous);
      if (stream) saveMessage.textContent = 'カメラを切り替えられませんでした。今のカメラで撮影できます。';
      return;
    }
    cameraMessage.textContent = error?.name === 'NotAllowedError'
      ? 'スマートフォンの設定でカメラの使用を許可し、ここに戻って中央の白い丸を押してください。'
      : 'カメラを使うほかのアプリを閉じて、中央の白い丸をもう一度押してください。';
    browserHelp.hidden = !inAppBrowser;
    return;
  } finally {
    clearTimeout(waitHint);
    if (serial === generation) opening = false;
    refresh();
  }
}
video.addEventListener('loadeddata', refresh);
video.addEventListener('playing', refresh);
flip.addEventListener('click', () => startCamera(facing === 'user' ? 'environment' : 'user', true));

async function flush() {
  if (!folder || !allowed || saveFailed) return;
  rescan = true;
  if (draining) return;
  draining = true;
  try {
    // All tabs share the journal. Only one may commit a file at a time.
    await navigator.locks.request('tasl-camera-writer', async () => {
      progress.add(await record('shots', 'readonly', store => store.getAllKeys()));
      while (rescan) {
        rescan = false;
        while (true) {
          const [job] = await record('shots', 'readonly', store => store.getAll(undefined, 1));
          if (!job) {
            // Another window may have drained some of our committed jobs under this lock.
            if (!journalWrites && !saveFailed) progress.drained();
            break;
          }
          progress.add([job.filename]);
          saveMessage.textContent = '写真を保存しています…';
          const blob = job.blob || await pngBlob(job, stage => progress.stage(job.filename, stage));
          progress.stage(job.filename, 'saving');
          if (!job.blob) await record('shots', 'readwrite', store => store.put({filename:job.filename,blob}));
          await writePNG(folder, job.filename, blob);
          await record('shots', 'readwrite', store => store.delete(job.filename));
          progress.done(job.filename);
          if (!saveFailed) saveMessage.textContent = '「' + folder.name + '」に保存しました';
        }
      }
    });
  } catch (error) {
    progress.pause();
    saveFailed = true;
    if (error.name === 'NotAllowedError' || error.name === 'NotFoundError') allowed = false;
    if (error.name === 'NotFoundError') replaceFolder = true;
    saveMessage.textContent = '未保存の写真があります。' + (allowed ? retrySave : '白い丸を押して、写真の保存を許可してください。');
  } finally { draining = false; refresh(); }
}

async function enqueue(shot) {
  progress.add([shot.filename]);
  journalWrites++;
  refresh();
  try {
    await record('shots', 'readwrite', store => store.add(shot));
  } catch {
    progress.pause();
    uncommitted.push(shot);
    saveFailed = true;
    saveMessage.textContent = '写真を保存できませんでした。この画面を閉じず、白い丸をもう一度押してください。';
    return;
  } finally { journalWrites--; refresh(); }
  void flush();
}

// Enter a system picker only from a real tap. A grant can expire between visits.
async function selectFolder() {
  if (folder && !replaceFolder) {
    try {
      if (await folder.requestPermission(options) === 'granted') {
        allowed = true;
        return;
      }
    } catch (error) {
      if (!['NotAllowedError', 'NotFoundError'].includes(error.name)) throw error;
    }
    // Start a fresh picker on the next user activation.
    replaceFolder = true;
    throw new DOMException('Folder permission required', 'NotAllowedError');
  }
  const selected = await window.showDirectoryPicker({ id: 'tasl-camera', mode: 'readwrite', startIn: 'pictures' });
  // A website cannot address the device's DCIM by absolute path. Descend
  // only when the user explicitly grants its parent in the system picker.
  const destination = android && selected.name.toUpperCase() === 'DCIM'
    ? await selected.getDirectoryHandle('Camera', { create: true }) : selected;
  await record('settings', 'readwrite', store => store.put(destination, 'folder'));
  folder = destination;
  replaceFolder = false;
  allowed = true;
}

async function shoot() {
  if (shutter.hasAttribute('data-capture-unavailable')) return;
  if (!stream && !saveFailed) { await startCamera(); return; }
  const retry = saveFailed;
  let shot;
  try {
    if (!retry) {
      shot = snapshot(video, video.videoWidth, video.videoHeight, Number(slider.value), true, ramp);
      shot.filename = filename();
    }
    if (!writeFolder) {
      const name = retry ? retryDownloads.shift() : shot.filename;
      saveFailed = retryDownloads.length > 0;
      progress.add([name]);
      startDownload(name, shot, () => {
        progress.cancel(name);
        if (!retryDownloads.includes(name)) retryDownloads.push(name);
        saveFailed = true;
        saveMessage.textContent = '未保存の写真があります。白い丸を押してもう一度保存してください。';
      }, () => {
        progress.done(name);
        if (saveFailed) saveMessage.textContent = '未保存の写真があります。白い丸を押して保存してください。';
      }, stage => progress.stage(name, stage));
      saveMessage.textContent = '保存を聞かれたら「ダウンロード」を押してください。写真は「ファイル」で確認できます。';
      return;
    }
    if (shot) void enqueue(shot);
    if (!allowed) {
      choosing = true;
      refresh();
      await selectFolder();
    }
    // This protects origin storage (including the saved handle), not OS grants.
    if (!requestedPersistence) {
      requestedPersistence = true;
      void navigator.storage?.persist?.().catch(() => {});
    }
    if (retry) {
      saveFailed = false;
      const held = uncommitted.splice(0);
      for (const item of held) await enqueue(item);
      void flush();
    } else void flush();
  } catch {
    if (choosing) {
      progress.pause();
      saveFailed = true;
      saveMessage.textContent = '写真はまだ保存されていません。白い丸をもう一度押し、写真を保存するフォルダを選んでください。';
    } else {
      saveMessage.textContent = retry ? retrySave : '撮影できませんでした。中央の白い丸をもう一度押してください。';
    }
  } finally { choosing = false; refresh(); }
}
shutter.addEventListener('pointerdown', playShutterSound);
let pointerReleased = false;
// Touch release can unlock audio already scheduled on press.
shutter.addEventListener('pointerup', () => {
  pointerReleased = true;
  prepareShutterSound();
});
shutter.addEventListener('click', event => {
  // Keyboard and assistive activations can send a click without a pointer press.
  if (!pointerReleased || event.detail === 0) playShutterSound();
  pointerReleased = false;
  void shoot();
});

// The browse action never requests a write grant or changes the stored destination.
function openLocation(url, target) {
  const link = document.createElement('a');
  link.href = url;
  link.target = target;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
}

let viewedImageURL;
photos.addEventListener('click', async () => {
  const hint = message => {
    if (!saveFailed) saveMessage.textContent = message;
  };
  if (ios) {
    hint('「ファイル」の「最近使った項目」で写真を探してください。見つからないときは「ダウンロード」を開いてください。');
    // Files registers this scheme on iOS. It provides no documented path to
    // Safari's configured download directory and no launch-success callback.
    openLocation('shareddocuments://', '_self');
    return;
  }
  if (writeFolder && !folder) {
    hint('白い丸を押して最初の写真を撮り、保存先を選んでください。');
    return;
  }
  const location = writeFolder ? '「' + folder.name + '」' : 'ブラウザのダウンロード先';
  const guide = '端末の「ファイル」で' + location + 'を開くと、画像を整理できます。';
  hint(guide);
  if (typeof window.showOpenFilePicker !== 'function') return;
  try {
    const [selected] = await window.showOpenFilePicker({
      startIn: writeFolder ? folder : 'downloads',
      types: [{ description: '写真', accept: { 'image/png': ['.png'] } }],
      excludeAcceptAllOption: true
    });
    // Only an explicit selection in the OS browser opens an image document.
    const file = await selected.getFile();
    if (viewedImageURL) URL.revokeObjectURL(viewedImageURL);
    viewedImageURL = URL.createObjectURL(file.slice(0, file.size, 'image/png'));
    openLocation(viewedImageURL, '_blank');
  } catch (error) {
    if (error.name !== 'AbortError') hint(guide);
  }
});

async function prepare() {
  try {
    await loadFont();
    ramp = calibrate();
    if (writeFolder) {
      folder = await record('settings', 'readonly', store => store.get('folder'));
      if (folder) {
        try {
          allowed = await folder.queryPermission(options) === 'granted';
        } catch (error) {
          if (!['NotAllowedError', 'NotFoundError'].includes(error.name)) throw error;
          replaceFolder = true;
        }
      }
      const count = await record('shots', 'readonly', store => store.count());
      if (count && !allowed) saveFailed = true;
      saveMessage.textContent = saveFailed ? '未保存の写真があります。中央の白い丸を押して保存してください。'
        : folder ? (allowed ? '' : '次の撮影時に「' + folder.name + '」への保存を許可してください。')
        : '白い丸を押して撮影します。最初の1枚は「DCIM」を選び、「このフォルダを使用」を押してください。';
      if (count && allowed) void flush();
    } else {
      checkDownloadWorker();
      navigator.serviceWorker?.addEventListener('controllerchange',checkDownloadWorker);
      retryDownloads = await pendingDownloads();
      saveFailed = retryDownloads.length > 0;
      saveMessage.textContent = saveFailed ? '未保存の写真があります。白い丸を押して保存してください。' : '中央の白い丸を押すと撮影できます。保存を聞かれたら「ダウンロード」を押してください。';
    }
    initialized = true;
  } catch {
    saveMessage.textContent = '撮影の準備ができませんでした。インターネットに接続してから、アプリを開き直してください。';
  } finally { photos.disabled = false; refresh(); }
}

const phone = navigator.userAgentData?.mobile || /iPhone|iPod|Android.*Mobile/i.test(navigator.userAgent);
if (phone) {
  photos.disabled = writeFolder;
  void prepare();
  void startCamera();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopCamera();
    else if (!stream && !opening) void startCamera();
  });
  window.addEventListener('pagehide', stopCamera);
  window.addEventListener('pageshow', event => {
    if (event.persisted && !document.hidden && !stream && !opening) void startCamera();
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
} else {
  document.body.classList.add('desktop');
  cameraMessage.textContent = 'スマートフォンで開いてください。';
}

import {warmPng} from './png.js';
(globalThis.requestIdleCallback||setTimeout)(warmPng);
