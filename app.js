'use strict';

/* =========================================================
   Личные инвестиции — v1
   Хранение: localStorage, ключ invest.v1
   Вклады — в рублях. Валюта оценивается по вручную заданному курсу.
   ========================================================= */

const STORAGE_KEY = 'invest.v1';
const CURRENCIES = ['USD', 'EUR', 'CNY', 'GBP'];

/* ---------- 1. Состояние ---------- */
const state = {
  deposits: [], // { id, name, amount, rate, start, end, capitalization }
  lots: [],     // { id, currency, amount, buyRate, date, note }
  rates: {}     // { USD: { value, date }, ... }
};

let editingDepositId = null;
let editingLotId = null;

/* ---------- 2. Хранилище ---------- */
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;

    const data = JSON.parse(raw);
    state.deposits = Array.isArray(data.deposits) ? data.deposits : [];
    state.lots = Array.isArray(data.lots) ? data.lots : [];
    state.rates = data.rates && typeof data.rates === 'object' ? data.rates : {};
  } catch (e) {
    console.warn('Сохранённые данные повреждены, начинаем с пустых списков', e);
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    alert('Не удалось сохранить данные: ' + e.message);
  }
}

/* ---------- 3. Утилиты ---------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const fmtMoney = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  maximumFractionDigits: 2
});
const fmtNum = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

const money = v => fmtMoney.format(Number.isFinite(v) ? v : 0);
const pct = v => (v > 0 ? '+' : '') + v.toFixed(2).replace('.', ',') + '%';

// Экранирование пользовательского текста перед вставкой в HTML
function esc(str) {
  return String(str).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

// Дата без времени, чтобы не было сдвига часового пояса
const parseDate = iso => new Date(iso + 'T00:00:00');

function toISO(date) {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 10);
}

const todayISO = () => toISO(new Date());

function addYears(iso, years) {
  const d = parseDate(iso);
  d.setFullYear(d.getFullYear() + years);
  return toISO(d);
}

const DAY = 86400000;
const daysBetween = (a, b) => Math.round((b - a) / DAY);

// Число полных месяцев между датами
function monthsBetween(a, b) {
  let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) m -= 1;
  return Math.max(0, m);
}

/* ---------- 4. Расчёты ---------- */

// Доход по вкладу на дату. Проценты не начисляются после даты закрытия.
function depositIncome(dep, date) {
  const start = parseDate(dep.start);
  const end = parseDate(dep.end);
  const d = date < end ? date : end;
  if (d <= start) return 0;

  // Ежемесячная капитализация: сложный процент по полным месяцам
  if (dep.capitalization) {
    const monthsTotal = monthsBetween(start, end);
    const monthsPassed = Math.min(monthsBetween(start, d), monthsTotal);
    const r = dep.rate / 100 / 12;
    return dep.amount * (Math.pow(1 + r, monthsPassed) - 1);
  }

  // Простые проценты по фактическим дням
  const days = daysBetween(start, d);
  return dep.amount * dep.rate / 100 * days / 365;
}

// Оценка лота валюты по текущему курсу
function lotCalc(lot) {
  const cost = lot.amount * lot.buyRate;
  const rateObj = state.rates[lot.currency];
  const rate = rateObj ? Number(rateObj.value) : null;

  if (!rate) return { cost, value: null, profit: null, percent: null };

  const value = lot.amount * rate;
  const profit = value - cost;
  return { cost, value, profit, percent: cost ? profit / cost * 100 : 0 };
}

/* ---------- 5. Отрисовка ---------- */
function renderAll() {
  renderSummary();
  renderDeposits();
  renderLots();
  renderRates();
}

function renderSummary() {
  const today = new Date();

  let depositsValue = 0;
  let depositsIncome = 0;
  state.deposits.forEach(dep => {
    const income = depositIncome(dep, today);
    depositsValue += dep.amount + income;
    depositsIncome += income;
  });

  let lotsValue = 0;
  let lotsCost = 0;
  let notRated = 0;
  state.lots.forEach(lot => {
    const c = lotCalc(lot);
    lotsCost += c.cost;
    if (c.value === null) notRated += 1;
    else lotsValue += c.value;
  });

  const profit = depositsIncome + (lotsValue - lotsCost);

  document.getElementById('sum-total').textContent = money(depositsValue + lotsValue);
  document.getElementById('sum-deposits').textContent = money(depositsValue);
  document.getElementById('sum-lots').textContent = money(lotsValue);

  const profitEl = document.getElementById('sum-profit');
  profitEl.textContent = money(profit);
  profitEl.classList.toggle('is-positive', profit > 0);
  profitEl.classList.toggle('is-negative', profit < 0);

  const note = document.getElementById('sum-note');
  if (notRated > 0) {
    note.hidden = false;
    note.textContent = 'Часть покупок валюты не оценена: для них не задан курс.';
  } else {
    note.hidden = true;
  }
}

function renderDeposits() {
  const box = document.getElementById('list-deposits');

  if (!state.deposits.length) {
    box.innerHTML = '<p class="empty">Вкладов пока нет. Добавьте первый через форму выше.</p>';
    return;
  }

  const today = new Date();
  const rows = state.deposits.map(dep => {
    const income = depositIncome(dep, today);
    const fullIncome = depositIncome(dep, parseDate(dep.end));
    const closed = today >= parseDate(dep.end);

    return `
      <tr>
        <td data-label="Вклад">${esc(dep.name)}</td>
        <td data-label="Ставка">${fmtNum.format(dep.rate)}%${dep.capitalization ? ' кап.' : ''}</td>
        <td data-label="Период">${esc(dep.start)} — ${esc(dep.end)}${closed ? ' (закрыт)' : ''}</td>
        <td data-label="Сумма">${money(dep.amount)}</td>
        <td data-label="Доход на сегодня">${money(income)}</td>
        <td data-label="К закрытию">${money(fullIncome)}</td>
        <td class="actions">
          <button type="button" class="btn-icon" data-action="edit-deposit" data-id="${dep.id}">Изменить</button>
          <button type="button" class="btn-icon btn-danger" data-action="delete-deposit" data-id="${dep.id}">Удалить</button>
        </td>
      </tr>`;
  }).join('');

  box.innerHTML = `
    <table class="table">
      <thead>
        <tr>
          <th>Вклад</th>
          <th>Ставка</th>
          <th>Период</th>
          <th>Сумма</th>
          <th>Доход на сегодня</th>
          <th>К закрытию</th>
          <th></th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderLots() {
  const box = document.getElementById('list-lots');

  if (!state.lots.length) {
    box.innerHTML = '<p class="empty">Покупок валюты пока нет.</p>';
    return;
  }

  const rows = state.lots.map(lot => {
    const c = lotCalc(lot);

    const valueText = c.value === null ? 'нет курса' : money(c.value);

    let profitText = '—';
    if (c.profit !== null) {
      const cls = c.profit > 0 ? 'is-positive' : (c.profit < 0 ? 'is-negative' : '');
      profitText = `<span class="${cls}">${money(c.profit)} (${pct(c.percent)})</span>`;
    }

    return `
      <tr>
        <td data-label="Валюта">${esc(lot.currency)}</td>
        <td data-label="Дата">${esc(lot.date)}</td>
        <td data-label="Количество">${fmtNum.format(lot.amount)}</td>
        <td data-label="Курс покупки">${fmtNum.format(lot.buyRate)} ₽</td>
        <td data-label="Потрачено">${money(c.cost)}</td>
        <td data-label="Сейчас">${valueText}</td>
        <td data-label="Прибыль">${profitText}</td>
        <td class="actions">
          <button type="button" class="btn-icon" data-action="edit-lot" data-id="${lot.id}">Изменить</button>
          <button type="button" class="btn-icon btn-danger" data-action="delete-lot" data-id="${lot.id}">Удалить</button>
        </td>
      </tr>`;
  }).join('');

  box.innerHTML = `
    <table class="table">
      <thead>
        <tr>
          <th>Валюта</th>
          <th>Дата</th>
          <th>Количество</th>
          <th>Курс покупки</th>
          <th>Потрачено</th>
          <th>Сейчас</th>
          <th>Прибыль</th>
          <th></th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderRates() {
  const box = document.getElementById('list-rates');
  const keys = Object.keys(state.rates);

  if (!keys.length) {
    box.innerHTML = '<p class="empty">Курсы не заданы. Добавьте курс, чтобы оценить покупки валюты.</p>';
    return;
  }

  const rows = keys.sort().map(cur => {
    const r = state.rates[cur];
    return `
      <tr>
        <td data-label="Валюта">${esc(cur)}</td>
        <td data-label="Курс">${fmtNum.format(r.value)} ₽</td>
        <td data-label="Дата">${esc(r.date)}</td>
      </tr>`;
  }).join('');

  box.innerHTML = `
    <table class="table">
      <thead><tr><th>Валюта</th><th>Курс</th><th>Дата</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

/* ---------- 6. Форма вклада ---------- */
function validateDeposit({ name, amount, rate, start, end }) {
  if (!name) return 'Укажите название вклада.';
  if (!Number.isFinite(amount) || amount <= 0) return 'Сумма должна быть больше нуля.';
  if (!Number.isFinite(rate) || rate < 0) return 'Ставка не может быть отрицательной.';
  if (!start || !end) return 'Заполните обе даты.';
  if (parseDate(end) <= parseDate(start)) return 'Дата закрытия должна быть позже даты открытия.';
  return '';
}

function resetDepositForm() {
  document.getElementById('form-deposit').reset();
  editingDepositId = null;

  document.getElementById('dep-submit').textContent = 'Добавить вклад';
  document.getElementById('dep-cancel').hidden = true;
  document.getElementById('dep-error').hidden = true;

  const today = todayISO();
  document.getElementById('dep-start').value = today;
  document.getElementById('dep-end').value = addYears(today, 1);
}

function startEditDeposit(id) {
  const dep = state.deposits.find(d => d.id === id);
  if (!dep) return;

  editingDepositId = id;
  document.getElementById('dep-name').value = dep.name;
  document.getElementById('dep-amount').value = dep.amount;
  document.getElementById('dep-rate').value = dep.rate;
  document.getElementById('dep-start').value = dep.start;
  document.getElementById('dep-end').value = dep.end;
  document.getElementById('dep-cap').checked = !!dep.capitalization;

  document.getElementById('dep-submit').textContent = 'Сохранить изменения';
  document.getElementById('dep-cancel').hidden = false;
  document.getElementById('form-deposit').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function deleteDeposit(id) {
  const dep = state.deposits.find(d => d.id === id);
  if (!dep) return;
  if (!confirm('Удалить вклад «' + dep.name + '»?')) return;

  state.deposits = state.deposits.filter(d => d.id !== id);
  if (editingDepositId === id) resetDepositForm();

  save();
  renderAll();
}

document.getElementById('form-deposit').addEventListener('submit', e => {
  e.preventDefault();

  const name = document.getElementById('dep-name').value.trim();
  const amount = Number(document.getElementById('dep-amount').value);
  const rate = Number(document.getElementById('dep-rate').value);
  const start = document.getElementById('dep-start').value;
  const end = document.getElementById('dep-end').value;
  const capitalization = document.getElementById('dep-cap').checked;
  const error = document.getElementById('dep-error');

  const problem = validateDeposit({ name, amount, rate, start, end });
  if (problem) {
    error.textContent = problem;
    error.hidden = false;
    return;
  }
  error.hidden = true;

  if (editingDepositId) {
    const dep = state.deposits.find(d => d.id === editingDepositId);
    if (dep) Object.assign(dep, { name, amount, rate, start, end, capitalization });
  } else {
    state.deposits.push({ id: uid(), name, amount, rate, start, end, capitalization });
  }

  save();
  resetDepositForm();
  renderAll();
});

document.getElementById('dep-cancel').addEventListener('click', resetDepositForm);

/* ---------- 7. Форма покупки валюты ---------- */
function validateLot({ amount, buyRate, date }) {
  if (!Number.isFinite(amount) || amount <= 0) return 'Количество валюты должно быть больше нуля.';
  if (!Number.isFinite(buyRate) || buyRate <= 0) return 'Курс покупки должен быть больше нуля.';
  if (!date) return 'Укажите дату покупки.';
  return '';
}

function resetLotForm() {
  document.getElementById('form-lot').reset();
  editingLotId = null;

  document.getElementById('lot-submit').textContent = 'Добавить покупку';
  document.getElementById('lot-cancel').hidden = true;
  document.getElementById('lot-error').hidden = true;
  document.getElementById('lot-date').value = todayISO();
}

function startEditLot(id) {
  const lot = state.lots.find(l => l.id === id);
  if (!lot) return;

  editingLotId = id;
  document.getElementById('lot-currency').value = lot.currency;
  document.getElementById('lot-amount').value = lot.amount;
  document.getElementById('lot-rate').value = lot.buyRate;
  document.getElementById('lot-date').value = lot.date;
  document.getElementById('lot-note').value = lot.note || '';

  document.getElementById('lot-submit').textContent = 'Сохранить изменения';
  document.getElementById('lot-cancel').hidden = false;
  document.getElementById('form-lot').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function deleteLot(id) {
  const lot = state.lots.find(l => l.id === id);
  if (!lot) return;
  if (!confirm('Удалить покупку ' + lot.amount + ' ' + lot.currency + '?')) return;

  state.lots = state.lots.filter(l => l.id !== id);
  if (editingLotId === id) resetLotForm();

  save();
  renderAll();
}

document.getElementById('form-lot').addEventListener('submit', e => {
  e.preventDefault();

  const currency = document.getElementById('lot-currency').value;
  const amount = Number(document.getElementById('lot-amount').value);
  const buyRate = Number(document.getElementById('lot-rate').value);
  const date = document.getElementById('lot-date').value;
  const note = document.getElementById('lot-note').value.trim();
  const error = document.getElementById('lot-error');

  const problem = validateLot({ amount, buyRate, date });
  if (problem) {
    error.textContent = problem;
    error.hidden = false;
    return;
  }
  error.hidden = true;

  if (editingLotId) {
    const lot = state.lots.find(l => l.id === editingLotId);
    if (lot) Object.assign(lot, { currency, amount, buyRate, date, note });
  } else {
    state.lots.push({ id: uid(), currency, amount, buyRate, date, note });
  }

  save();
  resetLotForm();
  renderAll();
});

document.getElementById('lot-cancel').addEventListener('click', resetLotForm);

/* ---------- 8. Форма курса ---------- */
function resetRateForm() {
  document.getElementById('form-rate').reset();
  document.getElementById('rate-error').hidden = true;
  document.getElementById('rate-date').value = todayISO();
}

document.getElementById('form-rate').addEventListener('submit', e => {
  e.preventDefault();

  const currency = document.getElementById('rate-currency').value;
  const value = Number(document.getElementById('rate-value').value);
  const date = document.getElementById('rate-date').value || todayISO();
  const error = document.getElementById('rate-error');

  if (!Number.isFinite(value) || value <= 0) {
    error.textContent = 'Курс должен быть больше нуля.';
    error.hidden = false;
    return;
  }
  error.hidden = true;

  state.rates[currency] = { value, date };
  save();
  resetRateForm();
  renderAll();
});

/* ---------- 9. Вкладки ---------- */
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('is-active', t === tab));
    document.querySelectorAll('.panel').forEach(panel => {
      panel.hidden = panel.id !== 'panel-' + tab.dataset.tab;
    });
  });
});

/* ---------- 10. Кнопки в таблицах (делегирование) ---------- */
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;

  const { action, id } = btn.dataset;
  if (action === 'edit-deposit') startEditDeposit(id);
  if (action === 'delete-deposit') deleteDeposit(id);
  if (action === 'edit-lot') startEditLot(id);
  if (action === 'delete-lot') deleteLot(id);
});

/* ---------- 11. Экспорт и импорт ---------- */
document.getElementById('btn-export').addEventListener('click', () => {
  const data = JSON.stringify(state, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = 'invest-backup-' + todayISO() + '.json';
  a.click();

  URL.revokeObjectURL(url);
});

document.getElementById('file-import').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();

  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data || typeof data !== 'object' || !Array.isArray(data.deposits) || !Array.isArray(data.lots)) {
        throw new Error('файл не похож на резервную копию');
      }
      if (!confirm('Заменить текущие данные данными из файла?')) return;

      state.deposits = data.deposits;
      state.lots = data.lots;
      state.rates = data.rates && typeof data.rates === 'object' ? data.rates : {};

      save();
      renderAll();
    } catch (err) {
      alert('Не удалось загрузить файл: ' + err.message);
    }
  };

  reader.readAsText(file);
  e.target.value = ''; // можно загрузить тот же файл повторно
});

/* ---------- 12. Запуск ---------- */
function init() {
  load();

  // Заполняем оба списка валют
  CURRENCIES.forEach(cur => {
    ['lot-currency', 'rate-currency'].forEach(id => {
      const option = document.createElement('option');
      option.value = cur;
      option.textContent = cur;
      document.getElementById(id).appendChild(option);
    });
  });

  resetDepositForm();
  resetLotForm();
  resetRateForm();
  renderAll();
}

init();
