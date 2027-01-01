// Inkomen-tab: de dagelijkse registratie. Tik op een dag en vul per bron in wat er binnenkwam.
// Het rekenwerk (omzet, btw, winst) staat in ../ledger.js en is te zien onder Boekhouding.
import { all, put } from '../db.js';
import { initPrivacyToggle } from '../privacy.js';
import { icon } from '../icons.js';
import { uid, fmtMoney, ymd, startOfWeek, effectiveNow, round2, escapeHTML } from '../utils.js';
import { getNumber } from '../settings.js';
import { ok } from '../components/toast.js';
import { initCountUps } from '../animate.js';
import { incomeRoad } from '../income-road.js';
import { cabmanMeter, initCabman } from '../cabman.js';
import { byDay, dayEntries, cashMonth, buildLedger, channel, chartKey, CHART_ORDER, MONTHS, monthIdx, yearOf, pad2 } from '../ledger.js';
import { loadBooks } from '../books-data.js';
import { openDaySheet } from '../day-sheet.js';
import { openExport } from '../export-sheet.js';
import { viewCosts } from '../books-views.js';
import { barChart, splitList, stackSeries, chVar } from '../books-ui.js';

const BREAKEVEN_KEY = 'breakEvenToastDate';
const TABS = [['overview', 'Overzicht'], ['rides', 'Per dag'], ['costs', 'Kosten']];

// Eenmalige migratie van localStorage → IndexedDB
async function migrateExpenses() {
  const raw = localStorage.getItem('taxiExpenses');
  if (!raw) return;
  try {
    const items = JSON.parse(raw);
    if (items.length > 0) {
      const existing = await all('taxi_expenses');
      if (existing.length === 0) {
        for (const item of items) {
          if (!item.id) item.id = uid();
          await put('taxi_expenses', item);
        }
      } else {
        // IDB already has data — only add items missing from IDB to avoid data loss
        const existingIds = new Set(existing.map(e => e.id));
        for (const item of items) {
          if (!item.id) item.id = uid();
          if (!existingIds.has(item.id)) await put('taxi_expenses', item);
        }
      }
    }
    localStorage.removeItem('taxiExpenses');
  } catch (_) {}
}

function checkBreakEven(todayIncome, daily) {
  const today = ymd(effectiveNow());
  if (daily <= 0 || todayIncome < daily || localStorage.getItem(BREAKEVEN_KEY) === today) return;
  localStorage.setItem(BREAKEVEN_KEY, today);
  ok('Vaste lasten van vandaag zijn eruit');
}

export async function render(container) {
  await migrateExpenses();
  const data = await loadBooks();
  const tab  = TABS.some(([id]) => id === container.dataset.taxiTab) ? container.dataset.taxiTab : 'overview';
  const keep = container.dataset.taxiShown === tab ? window.scrollY : 0;
  container.innerHTML = `
    <h1 class="page-title">Inkomen</h1>
    <div class="taxi-tab-bar" role="tablist">
      ${TABS.map(([id, l]) => `<button class="taxi-tab ${tab === id ? 'active' : ''}" role="tab" aria-selected="${tab === id}" data-taxi-tab="${id}">${l}</button>`).join('')}
    </div>
    <div id="taxi-content"></div>`;
  container.querySelectorAll('.taxi-tab').forEach(btn => { btn.onclick = () => { container.dataset.taxiTab = btn.dataset.taxiTab; render(container); }; });
  const content = container.querySelector('#taxi-content');
  ({ overview: renderOverview, rides: renderDays, costs: renderCosts })[tab](content, container, data);
  initPrivacyToggle(container);
  initCountUps(container);
  if (keep) window.scrollTo(0, keep);
  container.dataset.taxiShown = tab;
}

const openDay = (container, day) => openDaySheet(day, { onSaved: () => render(container) });
// Naar Boekhouding, meteen op het juiste scherm
function goBooks(tab) {
  const view = document.getElementById('view');
  view.dataset.bkTab = tab; view.dataset.bkYear = '';
  document.querySelector('.tab[data-route="boekhouding"]')?.click();
}

// Som per bron → regels in vaste kleurvolgorde van groot naar klein
function perSource(entries) {
  const o = {};
  for (const e of entries) o[e.channel] = round2((o[e.channel] || 0) + e.amount);
  return Object.entries(o).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([id, value]) => ({ id, label: channel(id).label, value, color: chVar(id) }));
}

// ─── OVERZICHT ───────────────────────────────────────────────────────────────
function renderOverview(content, container, data) {
  const now = effectiveNow(), today = ymd(now), ym = today.slice(0, 7), week = ymd(startOfWeek(now));
  const entries = dayEntries(data.rides), sum = (f) => round2(entries.filter(f).reduce((s, e) => s + e.amount, 0));
  const todayIncome = sum(e => e.day === today), weekIncome = sum(e => e.day >= week && e.day <= today), monthIncome = sum(e => e.day.startsWith(ym));
  const dailyGoal = getNumber('dailyIncomeGoal'), monthlyGoal = getNumber('monthlyIncomeGoal');
  const goalPct = dailyGoal > 0 ? Math.min(100, Math.round(todayIncome / dailyGoal * 100)) : 0;
  const dayNo = now.getDate(), daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const projectedMonth = Math.round(monthIncome / dayNo * daysInMonth);
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1), prevYm = `${prev.getFullYear()}-${pad2(prev.getMonth() + 1)}`;
  const lastMonthAtPos = sum(e => e.day.startsWith(prevYm) && Number(e.day.slice(8)) <= dayNo);
  const trendPct = lastMonthAtPos > 0 ? Math.round((monthIncome - lastMonthAtPos) / lastMonthAtPos * 100) : null;
  const monthGoalPct = monthlyGoal > 0 ? Math.round(monthIncome / monthlyGoal * 100) : 0;
  const monthRemaining = Math.max(0, monthlyGoal - monthIncome), monthSurplus = Math.max(0, monthIncome - monthlyGoal);
  const cash = cashMonth(data, ym), dailyBreakEven = cash.breakEven;
  const breakEvenHit = dailyBreakEven > 0 && todayIncome >= dailyBreakEven;
  const costPct = monthIncome > 0 ? Math.min(100, Math.round(cash.costs / monthIncome * 100)) : cash.costs > 0 ? 100 : 0;
  const rows = perSource(entries.filter(e => e.day.startsWith(ym)));

  content.innerHTML = `
    <!-- CABMAN-METER: bedrag van vandaag + inkomen noteren -->
    ${cabmanMeter({ amount: todayIncome, goalPct, monthIncome, now })}

    <!-- INCOME HERO (dagdoel-scène) -->
    <div class="income-hero">
      <div class="income-hero-label">Dagdoel</div>
      ${dailyGoal > 0 ? `
        ${incomeRoad(goalPct, now)}
        <div class="income-hero-meta">
          <span>${goalPct}% van dagdoel</span>
          <span>Doel: <span class="blurred-amount">${fmtMoney(dailyGoal)}</span></span>
        </div>
      ` : ''}
      ${breakEvenHit ? `<div class="breakeven-badge">✓ Vaste lasten van vandaag eruit</div>` : (dailyBreakEven > 0 ? `<div style="font-size:.78rem;color:var(--text-faint);margin-top:6px">Break-even vandaag: <span class="blurred-amount">${fmtMoney(dailyBreakEven)}</span></div>` : '')}
    </div>

    <!-- MAANDDOEL — strakke progressiebalk -->
    ${monthlyGoal > 0 ? `
    <div class="card month-goal-card${monthGoalPct >= 100 ? ' mg-done' : ''}">
      <div class="mg-head">
        <span class="card-title">Maanddoel</span>
        <span class="mg-amt">
          <span class="blurred-amount" data-countup="${monthIncome}">${fmtMoney(monthIncome)}</span>
          <span class="mg-amt-sep">/</span>
          <span class="blurred-amount">${fmtMoney(monthlyGoal)}</span>
        </span>
      </div>
      <div class="mg-stat">
        <span class="mg-pct" data-countup="${monthGoalPct}" data-decimals="0" data-prefix="" data-suffix="%">${monthGoalPct}%</span>
        ${monthGoalPct >= 100
          ? `<span class="mg-pill mg-pill-done">✓ Behaald${monthSurplus > 0 ? ` <span class="blurred-amount">+${fmtMoney(monthSurplus)}</span>` : ''}</span>`
          : `<span class="mg-rem">Nog <span class="blurred-amount">${fmtMoney(monthRemaining)}</span></span>`}
      </div>
      <div class="mg-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, monthGoalPct)}">
        <div class="mg-bar-fill" style="width:${Math.min(100, monthGoalPct)}%"></div>
        ${monthGoalPct > 100 ? `<div class="mg-bar-over">+${monthGoalPct - 100}%</div>` : ''}
      </div>
    </div>` : ''}

    <!-- KPI GRID -->
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Week</div>
        <div class="kpi-value blurred-amount" data-countup="${weekIncome}">${fmtMoney(weekIncome)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Maand</div>
        <div class="kpi-value blurred-amount" data-countup="${monthIncome}">${fmtMoney(monthIncome)}</div>
        ${trendPct !== null ? `<div class="kpi-trend ${trendPct>=0?'up':'down'}">${trendPct>=0?'↑':'↓'}${Math.abs(trendPct)}% vs vorige</div>` : ''}
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Verwacht</div>
        <div class="kpi-value blurred-amount" data-countup="${projectedMonth}">${fmtMoney(projectedMonth)}</div>
      </div>
    </div>

    <!-- PER BRON -->
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">${MONTHS[now.getMonth()]} per bron</h2><small>ontvangen</small></div>
      ${rows.length ? splitList(rows) : '<p class="bx-sub">Nog niets genoteerd deze maand. Tik op “Inkomen noteren” en vul per bron in wat er binnenkwam.</p>'}
      ${rows.some(r => r.id === 'taxi') ? '<p class="bx-note">“Niet uitgesplitst” zijn bedragen van vóór de indeling per bron. Open de dag om ze toe te wijzen.</p>' : ''}
    </div>

    <!-- OVERGEHOUDEN: kasblik op deze maand -->
    <div class="netto-hero card">
      <h2 class="card-title">Overgehouden in ${MONTHS[now.getMonth()]}</h2>
      <div class="netto-row"><span class="netto-label">Ontvangen</span><span class="netto-value gold blurred-amount">${fmtMoney(cash.earned, true)}</span></div>
      <div class="netto-row"><span class="netto-label">Geboekte kosten</span><span class="netto-value negative blurred-amount">− ${fmtMoney(cash.booked, true)}</span></div>
      ${cash.toBook > 0 ? `<div class="netto-row"><span class="netto-label">Vaste lasten die nog komen</span><span class="netto-value negative blurred-amount">− ${fmtMoney(cash.toBook, true)}</span></div>` : ''}
      <div class="netto-row netto-total-row"><span class="netto-label">Blijft over</span><span class="netto-value ${cash.netto >= 0 ? 'positive' : 'negative'} blurred-amount" data-countup="${cash.netto}">${fmtMoney(cash.netto, true)}</span></div>
      <div class="cost-ratio-bar"><div class="cost-ratio-fill ${costPct < 70 ? 'safe' : ''}" style="width:${costPct}%"></div></div>
      <div class="cost-ratio-meta"><span>Kosten zijn ${costPct}% van je inkomen</span>${dailyBreakEven > 0 ? `<span>Break-even per dag: <span class="blurred-amount">${fmtMoney(dailyBreakEven, true)}</span></span>` : ''}</div>
      <p class="bx-note">Dit is wat er op je rekening gebeurt. Btw en inkomstenbelasting moeten er nog af.</p>
      <div class="bx-actions"><button type="button" class="btn secondary" data-books="winst">Naar winst</button><button type="button" class="btn secondary" data-books="btw">Naar btw</button></div>
    </div>
  `;

  content.querySelector('#quick-today').onclick = () => openDay(container, today);
  content.querySelectorAll('[data-books]').forEach(b => { b.onclick = () => goBooks(b.dataset.books); });
  initCabman(content);
  checkBreakEven(todayIncome, dailyBreakEven);
}

// ─── PER DAG ─────────────────────────────────────────────────────────────────
function renderDays(content, container, data) {
  const now = effectiveNow(), today = ymd(now);
  const ym = /^\d{4}-\d{2}$/.test(container.dataset.taxiMonth || '') ? container.dataset.taxiMonth : today.slice(0, 7);
  const year = yearOf(ym), month = monthIdx(ym), days = byDay(data.rides);
  const entries = dayEntries(data.rides), inMonth = entries.filter(e => e.day.startsWith(ym)), inYear = entries.filter(e => yearOf(e.day) === year);
  const worked = new Set(inMonth.map(e => e.day)).size, total = round2(inMonth.reduce((s, e) => s + e.amount, 0));
  const byCh = {};
  for (const e of inYear) (byCh[e.channel] ||= Array(12).fill(0))[monthIdx(e.day)] += e.amount;
  const series = stackSeries(byCh), rows = perSource(inMonth);

  content.innerHTML = `
    <div class="card" style="padding:16px">
      <div class="cal-nav">
        <button class="cal-nav-btn" data-m="-1" aria-label="Vorige maand">‹</button>
        <div class="cal-nav-title">${MONTHS[month]} ${year}</div>
        <button class="cal-nav-btn" data-m="1" aria-label="Volgende maand">›</button>
      </div>
      <div class="cal-weekdays">${['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map((d, i) => `<div class="cal-weekday${i >= 5 ? ' weekend' : ''}">${d}</div>`).join('')}</div>
      <div class="income-grid-wrap" id="income-grid">${calendar(year, month, days, today)}</div>
      <p class="muted" style="font-size:.78rem;margin:10px 0 0;text-align:center">Tik op een dag en vul per bron in wat er binnenkwam</p>
    </div>
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">${MONTHS[month]} ${year}</h2><small>${worked} ${worked === 1 ? 'dag' : 'dagen'}${worked ? ` · gemiddeld ${fmtMoney(total / worked)}` : ''}</small></div>
      <div class="bx-big money blurred-amount">${fmtMoney(total, true)}</div>
      ${rows.length ? splitList(rows) : '<p class="bx-sub">Nog niets genoteerd in deze maand.</p>'}
    </div>
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">Jaarverloop ${year}</h2><small>${fmtMoney(inYear.reduce((s, e) => s + e.amount, 0))}</small></div>
      ${series.length ? barChart(series, { selected: month }) : '<p class="bx-sub">Nog niets genoteerd in dit jaar.</p>'}
      <button class="mo-link" id="go-months">Maanden en jaren vergelijken →</button>
    </div>
    <button class="btn secondary block" id="export-month" style="margin-top:4px">${icon('download')} ${MONTHS[month][0].toUpperCase() + MONTHS[month].slice(1)} exporteren</button>`;

  const show = (y, m) => { const d = new Date(y, m, 1); container.dataset.taxiMonth = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; render(container); };
  content.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => show(year, month + Number(b.dataset.m)); });
  content.querySelectorAll('[data-day]').forEach(c => { c.onclick = () => openDay(container, c.dataset.day); });
  content.querySelectorAll('.bx-chart .col').forEach(b => { b.onclick = () => show(year, Number(b.dataset.col)); });
  content.querySelector('#export-month').onclick = () => openExport({ kind: 'maand', year, index: month });
  content.querySelector('#go-months').onclick = () => { window.__statsFocus = 'months'; document.querySelector('.tab[data-route="stats"]')?.click(); };
}

function calendar(year, month, days, today) {
  const last = new Date(year, month + 1, 0).getDate(), lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const keys = Array.from({ length: last }, (_, i) => `${year}-${pad2(month + 1)}-${pad2(i + 1)}`);
  const max = Math.max(1, ...keys.map(k => days.get(k)?.total || 0));
  return '<div></div>'.repeat(lead) + keys.map((key, i) => {
    const d = days.get(key), total = d?.total || 0, v = total / max;
    const bg = total > 0 ? `background:linear-gradient(135deg,rgba(212,176,107,${(.08 + v * .5).toFixed(2)}),rgba(212,176,107,${(v * .25).toFixed(2)}))` : '';
    const src = d ? Object.entries(d.channels).filter(([, a]) => a > 0).sort((a, b) => CHART_ORDER.indexOf(chartKey(a[0])) - CHART_ORDER.indexOf(chartKey(b[0]))) : [];
    const label = new Date(key + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
    return `<button type="button" class="income-cell ${key === today ? 'today' : ''} ${total > 0 ? 'has-income' : ''}" style="${bg}" data-day="${key}" aria-label="${escapeHTML(label)}${total ? `, ${fmtMoney(total, true)}` : ', nog niets genoteerd'}">
      <span class="cal-day">${i + 1}</span>${total > 0 ? `<span class="cal-amt blurred-amount">${compact(total)}</span><span class="cal-src">${src.map(([id, a]) => `<i style="--c:${chVar(id)};flex:${a}"></i>`).join('')}</span>` : ''}
    </button>`;
  }).join('');
}
const compact = (n) => n >= 1000 ? '€' + (n / 1000).toFixed(1).replace('.', ',') + 'k' : '€' + Math.round(n);

// ─── KOSTEN ──────────────────────────────────────────────────────────────────
// Zelfde scherm als Boekhouding → Kosten: één administratie, twee ingangen
function renderCosts(content, container, data) {
  const today = ymd(), year = yearOf(today);
  viewCosts(content, { data, year, today, L: buildLedger(data, year), refresh: () => render(container), go: (tab) => goBooks(tab) });
}
