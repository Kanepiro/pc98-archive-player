// Each step follows a completed operation. The browser owns the file after download handoff.
export function photoProgress(panel, writingToFolder) {
  const label = panel.querySelector('span');
  const bar = panel.querySelector('progress');
  const stages = {
    queued: '順番待ち',
    converting: '文字に変換中',
    encoding: '画像を作成中',
    saving: writingToFolder ? '保存中' : 'ダウンロードを準備中'
  };
  const order = Object.keys(stages);
  const jobs = new Map();
  let hideTimer;

  function show() {
    clearTimeout(hideTimer);
    panel.hidden = !jobs.size;
    if (!jobs.size) return;
    let step = 0;
    for (const value of jobs.values()) step = Math.max(step, value);
    const count = jobs.size > 1 ? '　残り' + jobs.size + '枚' : '';
    const message = stages[order[step]] + count;
    if (label.textContent !== message) label.textContent = message;
    if (step === 0) bar.removeAttribute('value');
    else bar.value = step;
  }
  function complete() {
    jobs.clear();
    bar.value = bar.max;
    label.textContent = writingToFolder ? '保存しました' : 'ダウンロードに渡しました';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { panel.hidden = true; }, 600);
  }
  return {
    add(names) {
      for (const name of names) if (!jobs.has(name)) jobs.set(name, 0);
      if (jobs.size) show();
    },
    stage(name, stage) {
      if (!jobs.has(name)) return;
      jobs.set(name, order.indexOf(stage));
      show();
    },
    done(name) {
      if (!jobs.delete(name)) return;
      if (jobs.size) show();
      else complete();
    },
    drained() { if (jobs.size) complete(); },
    cancel(name) { jobs.delete(name); show(); },
    pause() { jobs.clear(); show(); }
  };
}
