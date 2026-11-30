'use strict';

const GrowthData = (() => {
  const header = ['type', 'name', 'birth', 'sex', 'breed', 'date', 'weight_kg', 'food_g', 'bcs'];
  const dayMs = 86_400_000;

  function today(now = new Date()) {
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
  }

  function timestamp(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
    const value = Date.parse(date + 'T00:00:00Z');
    return Number.isFinite(value) && new Date(value).toISOString().slice(0, 10) === date ? value : NaN;
  }

  function age(birth, date) {
    const days = (timestamp(date) - timestamp(birth)) / dayMs;
    return { days, weeks: Math.floor(days / 7), remainder: days % 7 };
  }

  function profile(values, date) {
    const { birth, sex } = values;
    const name = values.name.trim();
    const breed = values.breed.trim();
    if (!name || !breed || name.length > 80 || breed.length > 80 || !['オス', 'メス', '不明'].includes(sex)) {
      throw new Error('名前・性別・犬種を入力してください。');
    }
    if (!Number.isFinite(timestamp(birth)) || birth > date) {
      throw new Error('生年月日には今日以前の有効な日付を入力してください。');
    }
    return { name, birth, sex, breed };
  }

  function number(value, minimum, maximum, decimals, label) {
    if (value === '') return null;
    const parsed = Number(value);
    const pattern = decimals ? new RegExp('^\\d+(?:\\.\\d{1,' + decimals + '})?$|^\\.\\d{1,' + decimals + '}$') : /^\d+$/;
    if (!pattern.test(value) || !Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
      throw new Error(label + 'の値を確認してください。');
    }
    return parsed;
  }

  function record(values, dog, date) {
    if (!Number.isFinite(timestamp(values.date)) || values.date < dog.birth || values.date > date) {
      throw new Error('記録日は生年月日から今日までの日付を指定してください。');
    }
    const weight = number(values.weight, 0.001, 999, 3, '体重');
    const food = number(values.food, 0, 99999, 1, 'フード給与量');
    const bcs = number(values.bcs, 1, 9, 0, 'BCS');
    if ([weight, food, bcs].every(value => value === null)) {
      throw new Error('体重・フード・BCSのうち、1項目以上を入力してください。');
    }
    return { date: values.date, weight, food, bcs };
  }

  function parseCsv(source) {
    const input = source.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let mode = 'start';
    for (let index = 0; index < input.length; index++) {
      const char = input[index];
      if (mode === 'quoted') {
        if (char === '"' && input[index + 1] === '"') {
          field += '"';
          index++;
        } else if (char === '"') {
          mode = 'closed';
        } else {
          field += char;
        }
      } else if (char === ',' || char === '\r' || char === '\n') {
        row.push(field);
        field = '';
        mode = 'start';
        if (char !== ',') {
          rows.push(row);
          row = [];
          if (char === '\r' && input[index + 1] === '\n') index++;
        }
      } else if (char === '"' && mode === 'start') {
        mode = 'quoted';
      } else {
        if (mode === 'closed' || char === '"') throw new Error('CSVの引用符が正しくありません。');
        field += char;
        mode = 'plain';
      }
    }
    if (mode === 'quoted') throw new Error('CSVの引用符が閉じられていません。');
    if (mode !== 'start' || row.length) rows.push([...row, field]);
    return rows.filter(columns => columns.length !== 1 || columns[0] !== '');
  }

  function exportCsv(state) {
    const protect = value => /^[\s]*[=+\-@]|^'/.test(value) ? "'" + value : value;
    const { name, birth, sex, breed } = state.dog;
    const rows = [header, ['profile', protect(name), birth, sex, protect(breed), '', '', '', '']];
    for (const { date, weight, food, bcs } of state.records) {
      rows.push(['record', '', '', '', '', date, weight, food, bcs]);
    }
    return '\uFEFF' + rows.map(row => row.map(value =>
      '"' + String(value ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n') + '\r\n';
  }

  function importCsv(source, date) {
    const unprotect = value => /^'(?:[\s]*[=+\-@]|')/.test(value) ? value.slice(1) : value;
    const [columns, dogRow, ...rows] = parseCsv(source);
    if (JSON.stringify(columns) !== JSON.stringify(header) || dogRow?.[0] !== 'profile' ||
        dogRow.length !== header.length || dogRow.slice(5).some(Boolean)) {
      throw new Error('このアプリから出力した形式のCSVを選んでください。');
    }
    const [, name, birth, sex, breed] = dogRow;
    const dog = profile({ name: unprotect(name), birth, sex, breed: unprotect(breed) }, date);
    const dates = new Set();
    const records = rows.map((row, index) => {
      const [type, , , , , day, weight, food, bcs] = row;
      if (type !== 'record' || row.length !== header.length || row.slice(1, 5).some(Boolean)) {
        throw new Error('CSVの記録行 ' + (index + 1) + ' の形式が正しくありません。');
      }
      if (dates.has(day)) throw new Error('CSV内で記録日が重複しています。');
      dates.add(day);
      return record({ date: day, weight, food, bcs }, dog, date);
    });
    return { dog, records };
  }

  return { today, timestamp, age, profile, record, exportCsv, importCsv };
})();

if (typeof module !== 'undefined') module.exports = GrowthData;
