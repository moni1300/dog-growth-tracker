'use strict';

const element = id => document.getElementById(id);
const profileForm = element('profile-form');
const recordForm = element('record-form');
const canvas = element('chart');
const legacyKey = 'monio-lab.growth.v1';
const stateKey = 'monio-lab.growth.v2';
const themeKey = 'monio-lab.theme';
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const emptyState = () => ({ dog: null, records: [] });
const displayDate = date => date.replaceAll('-', '/');
const displayNumber = value => value.toLocaleString('ja-JP', { maximumFractionDigits: 3 });
let state = emptyState();
let dogs = [];
let active = -1;
let pending = false;
const dogSelect = element('dog-select');
let editingDate = null;
let storageReady = true;
let loadedRaw = null;
let loadedLegacy = null;
let loadGeneration = 0;
let themeOverride = null;

function readState(raw) {
  if (raw === null) return emptyState();
  const saved = JSON.parse(raw);
  if (!saved.dog && Array.isArray(saved.records) && saved.records.length === 0) return emptyState();
  return GrowthData.importCsv(GrowthData.exportCsv(saved), '9999-12-31');
}

function loadCollection(raw) {
  loadGeneration++;
  if (raw === null) {
    loadedLegacy = localStorage.getItem(legacyKey);
    const old = readState(loadedLegacy);
    dogs = old.dog ? [old] : [];
    active = dogs.length ? 0 : -1;
  } else {
    const saved = JSON.parse(raw);
    if (!Array.isArray(saved.dogs) || !saved.dogs.length || !Number.isInteger(saved.active) || saved.active < 0 || saved.active >= saved.dogs.length) throw new Error('保存形式が不正です。');
    const validated = saved.dogs.map(item => {
      if (!item.dog) throw new Error('プロフィールがありません。');
      return readState(JSON.stringify(item));
    });
    dogs = validated;
    active = saved.active;
  }
  pending = false;
  state = dogs[active] ?? emptyState();
  loadedRaw = raw;
}
try {
  themeOverride = localStorage.getItem(themeKey);
  loadCollection(localStorage.getItem(stateKey));
} catch {
  storageReady = false;
  element('data-status').textContent = '保存データを読み込めませんでした。既存データを保護するため変更を停止しました。ブラウザのストレージ設定を確認して再読み込みしてください。';
}

async function commit(next) {
  const generation = loadGeneration;
  function save() {
    if (!storageReady) throw new Error('保存データを読み込めないため、変更を保存できません。');
    if (generation !== loadGeneration ||
        localStorage.getItem(stateKey) !== loadedRaw ||
        (loadedRaw === null && localStorage.getItem(legacyKey) !== loadedLegacy)) {
      throw new Error('記録または愛犬の選択が変わりました。内容を確認してから保存してください。');
    }
    const updated = dogs.slice();
    const index = active < 0 ? updated.length : active;
    updated[index] = next;
    const raw = JSON.stringify({ dogs: updated, active: index });
    try {
      localStorage.setItem(stateKey, raw);
    } catch {
      throw new Error('端末に保存できませんでした。ブラウザの設定と空き容量を確認してください。');
    }
    loadedRaw = raw;
    loadGeneration++;
    dogs = updated;
    active = index;
    pending = false;
    state = next;
  }

  if (navigator.locks) await navigator.locks.request(stateKey, save);
  else save();
}

function applyTheme() {
  const dark = themeOverride ? themeOverride === 'dark' : systemTheme.matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  element('theme').setAttribute('aria-pressed', String(dark));
  drawChart();
}

element('theme').addEventListener('click', () => {
  themeOverride = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem(themeKey, themeOverride);
  } catch {
    element('data-status').textContent = '表示モードの設定を端末に保存できませんでした。';
  }
  applyTheme();
});
systemTheme.addEventListener('change', applyTheme);

for (let score = 1; score <= 9; score++) {
  recordForm.elements.bcs.add(new Option(String(score), String(score)));
}

function updateDates() {
  const date = GrowthData.today();
  profileForm.elements.birth.max = state.records.length
    ? state.records.reduce((first, item) => item.date < first ? item.date : first, date)
    : date;
  recordForm.elements.date.max = date;
  recordForm.elements.date.min = state.dog?.birth ?? '';
  const age = state.dog && GrowthData.age(state.dog.birth, date);
  element('days').textContent = age?.days >= 0 ? displayNumber(age.days) + '日' : '—';
  element('weeks').textContent = age?.days >= 0 ? displayNumber(age.weeks) + '週 ' + age.remainder + '日' : '—';
}

function render() {
  dogSelect.replaceChildren(...dogs.map((item, i) => new Option(item.dog.name, String(i))));
  if (active < 0) dogSelect.add(new Option(pending ? '新しい愛犬' : '未登録', '-1'));
  dogSelect.value = String(active);
  const { dog, records } = state;
  element('dog-name').textContent = dog?.name ?? '愛犬のプロフィール';
  element('dog-details').textContent = dog
    ? [dog.breed, dog.sex, displayDate(dog.birth) + ' 生まれ'].join(' ・ ')
    : '生年月日を登録すると、日齢と週齢を自動で表示します。';
  element('profile-label').textContent = dog ? 'プロフィールを編集' : 'プロフィールを登録';
  for (const field of ['name', 'birth', 'sex', 'breed']) {
    profileForm.elements[field].value = dog?.[field] ?? '';
  }
  element('record-fields').disabled = !dog;
  element('export').disabled = !dog;
  element('empty-history').hidden = records.length > 0;
  element('history').replaceChildren(...[...records].sort((a, b) => b.date.localeCompare(a.date)).map(historyRow));
  updateDates();
  drawChart();
}

function historyRow(record) {
  const row = document.createElement('article');
  row.className = 'history-row';
  const time = document.createElement('time');
  time.dateTime = record.date;
  time.textContent = displayDate(record.date);
  const values = document.createElement('p');
  values.textContent = [
    record.weight === null ? '' : displayNumber(record.weight) + ' kg',
    record.food === null ? '' : displayNumber(record.food) + ' g/日',
    record.bcs === null ? '' : 'BCS ' + record.bcs,
  ].filter(Boolean).join(' ・ ');
  const edit = document.createElement('button');
  edit.className = 'quiet';
  edit.textContent = '編集';
  edit.setAttribute('aria-label', time.textContent + 'の記録を編集');
  edit.addEventListener('click', () => {
    editingDate = record.date;
    for (const field of ['date', 'weight', 'food', 'bcs']) {
      recordForm.elements[field].value = record[field] ?? '';
    }
    element('entry-title').textContent = '成長記録を編集';
    element('cancel-edit').hidden = false;
    element('record-status').textContent = '';
    recordForm.elements.date.focus();
  });
  const remove = document.createElement('button');
  remove.className = 'quiet';
  remove.textContent = '削除';
  remove.setAttribute('aria-label', time.textContent + 'の記録を削除');
  remove.addEventListener('click', async () => {
    if (!confirm(time.textContent + 'の記録を削除しますか？')) return;
    try {
      await commit({ ...state, records: state.records.filter(item => item.date !== record.date) });
      if (editingDate === record.date) resetEntry();
      render();
      element('record-status').textContent = '記録を削除しました。';
      element('entry-title').scrollIntoView({ block: 'nearest' });
    } catch (error) {
      element('record-status').textContent = error.message;
    }
  });
  row.append(time, values, edit, remove);
  return row;
}

function resetEntry() {
  editingDate = null;
  recordForm.reset();
  recordForm.elements.date.value = GrowthData.today();
  element('entry-title').textContent = '成長を記録';
  element('cancel-edit').hidden = true;
  element('record-status').textContent = '';
}

element('cancel-edit').addEventListener('click', resetEntry);

profileForm.addEventListener('submit', async event => {
  event.preventDefault();
  try {
    const dog = GrowthData.profile(Object.fromEntries(new FormData(profileForm)), GrowthData.today());
    if (state.records.some(record => record.date < dog.birth)) throw new Error('生年月日が既存の記録日より後になっています。');
    if (dogs.some((item, index) => index !== active &&
        ['name', 'birth', 'sex', 'breed'].every(field => item.dog[field] === dog[field]))) {
      throw new Error('同じプロフィールの愛犬が登録されています。');
    }
    await commit({ ...state, dog });
    render();
    element('profile-status').textContent = 'プロフィールを保存しました。';
  } catch (error) {
    element('profile-status').textContent = error.message;
  }
});

recordForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!state.dog) return;
  try {
    const record = GrowthData.record(Object.fromEntries(new FormData(recordForm)), state.dog, GrowthData.today());
    if (record.date !== editingDate && state.records.some(item => item.date === record.date)) {
      throw new Error('この日の記録があります。履歴から編集してください。');
    }
    await commit({ ...state, records: [...state.records.filter(item => item.date !== editingDate), record] });
    resetEntry();
    render();
    element('record-status').textContent = '記録を保存しました。';
  } catch (error) {
    element('record-status').textContent = error.message;
  }
});

function drawChart() {
  const points = state.records.filter(item => item.weight !== null).sort((a, b) => a.date.localeCompare(b.date));
  canvas.hidden = points.length === 0;
  if (!points.length) {
    element('weight-summary').textContent = '体重を記録すると、ここに推移が表示されます。';
    return;
  }

  const first = points[0];
  const last = points.at(-1);
  element('weight-summary').textContent = '最新 ' + displayNumber(last.weight) + ' kg（' + displayDate(last.date) + '）';
  canvas.setAttribute('aria-label', points.length + '件の体重推移。最新 ' + displayNumber(last.weight) + ' kg');
  const { width, height } = canvas.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context || !width || !height) return;
  context.scale(scale, scale);

  const maximum = points.reduce((highest, { weight }) => Math.max(highest, weight), 0);
  const bottom = 0;
  const target = Math.max(maximum * 1.05 / 4, 0.001);
  const power = 10 ** Math.floor(Math.log10(target));
  const step = ([1, 2, 2.5, 3, 4, 5, 10].find(n => n * power >= target) || 10) * power;
  const top = step * 4;
  const start = GrowthData.timestamp(first.date);
  const end = GrowthData.timestamp(last.date);
  const left = 55;
  const right = width - 12;
  const chartTop = 14;
  const chartBottom = height - 34;
  const x = item => start === end ? (left + right) / 2 :
    left + (right - left) * (GrowthData.timestamp(item.date) - start) / (end - start);
  const y = weight => chartBottom - (weight - bottom) / (top - bottom) * (chartBottom - chartTop);
  const colors = getComputedStyle(canvas);
  context.font = '13px system-ui, sans-serif';
  context.fillStyle = colors.getPropertyValue('--muted').trim();
  context.strokeStyle = colors.getPropertyValue('--line').trim();
  context.textBaseline = 'middle';
  for (let index = 0; index <= 4; index++) {
    const weight = bottom + (top - bottom) * index / 4;
    const line = y(weight);
    context.beginPath();
    context.moveTo(left, line);
    context.lineTo(right, line);
    context.stroke();
    context.fillText(displayNumber(weight), 0, line);
  }
  context.textAlign = start === end ? 'center' : 'left';
  context.fillText(displayDate(first.date), start === end ? x(first) : left, height - 12);
  if (start !== end) {
    context.textAlign = 'right';
    context.fillText(displayDate(last.date), right, height - 12);
  }

  const accent = colors.getPropertyValue('--accent').trim();
  context.strokeStyle = accent;
  context.fillStyle = accent;
  context.lineWidth = 2.5;
  context.beginPath();
  points.forEach((item, index) => {
    if (index === 0) context.moveTo(x(item), y(item.weight));
    else context.lineTo(x(item), y(item.weight));
  });
  context.stroke();
  for (const item of points) {
    context.beginPath();
    context.arc(x(item), y(item.weight), 3.5, 0, Math.PI * 2);
    context.fill();
  }
}

element('export').addEventListener('click', () => {
  if (!state.dog) return;
  const file = new Blob([GrowthData.exportCsv(state)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'monio-lab-' + state.dog.name.replace(/[\\/:*?"<>|]/g, '_') + '-' + GrowthData.today() + '.csv';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  element('data-status').textContent = 'CSVのダウンロードを開始しました。';
});

const fileInput = element('csv-file');
element('import').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const [file] = fileInput.files;
  if (!file) return;
  const status = element('data-status');
  const button = element('import');
  button.disabled = true;
  try {
    const selectedAtStart = active;
    const generationAtStart = loadGeneration;
    const next = GrowthData.importCsv(await file.text(), GrowthData.today());
    if (active !== selectedAtStart || loadGeneration !== generationAtStart) throw new Error('愛犬の選択が変わりました。もう一度読み込んでください。');
    if (!storageReady) throw new Error('既存の保存データを保護するため、読み込みエラーを解決してから復元してください。');
    if (state.dog && ['name', 'birth', 'sex', 'breed'].some(field => state.dog[field] !== next.dog[field])) throw new Error('別の愛犬のCSVです。愛犬を追加してから取り込んでください。');
    if (!state.dog && dogs.some(item =>
        ['name', 'birth', 'sex', 'breed'].every(field => item.dog[field] === next.dog[field]))) {
      throw new Error('登録済みの愛犬です。選択してから取り込んでください。');
    }
    if (state.dog && !confirm(state.dog.name + 'の記録にCSVを取り込みますか？ 同じ日付の記録はCSVの内容で更新されます。')) {
      status.textContent = 'インポートを取り消しました。';
      return;
    }
    if (state.dog) {
      const recordsByDate = new Map(state.records.map(record => [record.date, record]));
      for (const record of next.records) recordsByDate.set(record.date, record);
      await commit({ dog: state.dog, records: [...recordsByDate.values()] });
    } else {
      await commit(next);
    }
    resetEntry();
    render();
    status.textContent = next.records.length + '件の記録とプロフィールを読み込みました。';
  } catch (error) {
    status.textContent = '読み込みに失敗しました。' + error.message;
  } finally {
    fileInput.value = '';
    button.disabled = false;
  }
});

window.addEventListener('storage', event => {
  if (event.key !== stateKey && event.key !== legacyKey && event.key !== null) return;
  if (event.key === legacyKey && loadedRaw !== null) return;
  try {
    const selected = active;
    const adding = pending;
    loadCollection(localStorage.getItem(stateKey));
    if (adding || (selected >= 0 && dogs[selected])) {
      active = adding ? -1 : selected;
      pending = adding;
      state = dogs[active] ?? emptyState();
    }
    storageReady = true;
    resetEntry();
    render();
    element('data-status').textContent = '別のタブで保存された変更を読み込みました。';
  } catch {
    storageReady = false;
    element('data-status').textContent = '別のタブの保存データを読み込めませんでした。';
  }
});

dogSelect.addEventListener('change', () => {
  const index = Number(dogSelect.value);
  if (!Number.isInteger(index) || index < 0 || index >= dogs.length) return;
  active = index;
  loadGeneration++;
  pending = false;
  state = dogs[index];
  resetEntry();
  element('profile-status').textContent = '';
  render();
});
element('add-dog').addEventListener('click', () => {
  if (!storageReady) { element('data-status').textContent = '先に保存データを復元してください。'; return; }
  active = -1;
  loadGeneration++;
  pending = true;
  state = emptyState();
  resetEntry();
  element('profile-status').textContent = '';
  render();
  element('profile-editor').open = true;
  profileForm.elements.name.focus();
});
resetEntry();
render();
applyTheme();
new ResizeObserver(drawChart).observe(element('weight-summary').parentElement);
window.addEventListener('focus', updateDates);
setInterval(updateDates, 30_000);
