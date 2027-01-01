// Schermen van Boekhouding die over de hele onderneming gaan (taxi, Olijf en Adab samen):
// Overzicht, Inkomen, Kosten, Btw, Winst, Km & uren. Facturen en klanten: modules/boekhouding.js
import { put, del } from './db.js';
import { openSheet, confirmModal } from './components/modal.js';
import { ok, err } from './components/toast.js';
import { icon } from './icons.js';
import { uid, fmtNum, parseAmount, amountInput, escapeHTML as esc, ymd, effectiveNow, round2 } from './utils.js';
import {
  MONTHS, MONTHS_SHORT, CHANNELS, channel, chartKey, category, costLabel, CATS, pad2, yearOf, monthIdx, stmtId, guessCategory,
  monthly, scoped, makeScope, vatReturn, quarterLabel, currentDeadline, buildLedger, profitLoss, taxEstimate, wages, position,
  kmTotals, hoursTotal, unbookedFixed, fixedAmount, audit, yearStartTasks, invoiceStatus, quarterEnd,
} from './ledger.js';
import { URENCRITERIUM } from './fiscal.js';
import { openDaySheet } from './day-sheet.js';
import { openCostSheet, openFixedSheet, bookFixed } from './costs.js';
import { eur, money, whole, nlDate, nlDateLong, chVar, stackSeries, barChart, splitList } from './books-ui.js';

// ctx = { data, L, year, today, refresh(), go(tab, { year, filter, invoice }) }
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const ui = { srcFilter: 'alles', month: null, costFilter: 'alles' };
export const resetViews = () => { ui.srcFilter = 'alles'; ui.month = null; ui.costFilter = 'alles'; };

// ─── OVERZICHT ───────────────────────────────────────────────────────────────
export function viewOverview(el, ctx) {
  const { L, data, year, today } = ctx, pl = profitLoss(L), t = taxEstimate(L, pl), mon = monthly(L), pos = position(L, today);
  const isNow = year === yearOf(today), q = isNow ? Math.floor(monthIdx(today) / 3) : 3, v = vatReturn(L, q), dl = currentDeadline(data, today);
  const checks = audit(L, today), show = checks.slice(0, ui.allChecks ? 99 : 4);
  const fixed = isNow ? unbookedFixed(data, today.slice(0, 7)) : [];
  let banner = '';
  if (!dl.filed && dl.days >= 0) {
    const prev = vatReturn(dl.year === year ? L : buildLedger(data, dl.year), dl.q);
    if (!prev.empty || dl.days < 32) banner = `<button type="button" class="bx-banner" data-vat>${icon('clock')}<span class="m"><b>Btw ${quarterLabel(dl.q, dl.year)}</b><small>Indienen en betalen vóór ${nlDate(dl.deadline)} · nog ${plural(dl.days, 'dag', 'dagen')}</small></span><span class="v blurred-amount">${whole(prev.fill.total)}</span></button>`;
  }
  const tasks = yearStartTasks(year).map(k => ({ ...k, auto: k.auto?.(data, L) || false, done: L.fy.tasks?.[k.id] || k.auto?.(data, L) || false }));
  const showStart = isNow && monthIdx(today) < 3 && tasks.some(k => !k.done);
  const openInv = pos.aantalOpen ? (data.invoices || []).filter(i => i.status !== 'betaald' && yearOf(i.date) <= year).sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '')) : [];

  el.innerHTML = `
    ${banner}
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">Winst ${year}</h2><small>excl. btw</small></div>
      <div class="bx-big money blurred-amount ${pl.winst < 0 ? 'neg' : ''}" data-bk-count="${pl.winst}">${eur(pl.winst)}</div>
      ${[...mon.omzet, ...mon.kosten].some(Boolean) ? barChart([{ label: 'Omzet', color: 'var(--ch-uber)', values: mon.omzet }, { label: 'Kosten', color: 'var(--ch-schiphol)', values: mon.kosten }], { mode: 'pair' }) : '<p class="bx-sub">Nog niets geboekt in dit jaar.</p>'}
      <div class="bx-facts">
        <div><small>Omzet</small><b class="blurred-amount">${eur(pl.omzetTotal)}</b></div>
        <div><small>Kosten</small><b class="blurred-amount">${eur(pl.kostenTotal)}</b></div>
        <div><small>Marge</small><b>${pl.omzetTotal ? Math.round(pl.marge * 100) + '%' : '–'}</b></div>
      </div>
    </div>
    <div class="bk-quick-actions">
      <button class="bk-qa" data-do="income">${icon('money')}<span>Inkomen</span></button>
      <button class="bk-qa" data-do="cost">${icon('receipt')}<span>Kosten</span></button>
      <button class="bk-qa" data-do="invoice">${icon('doc')}<span>Factuur</span></button>
    </div>
    <div class="bk-kpi-grid">
      <button type="button" class="bk-kpi bx-kpi" data-go="btw"><span class="bk-kpi-label">Btw ${q + 1}e kwartaal</span><span class="bk-kpi-val blurred-amount">${eur(v.total)}</span><span class="bk-kpi-sub">${v.filed ? 'ingediend' : v.total < 0 ? 'terug te vragen' : 'vóór ' + nlDate(v.deadline)}</span></button>
      <button type="button" class="bk-kpi bx-kpi" data-go="facturen" data-filter="open"><span class="bk-kpi-label">Nog te ontvangen</span><span class="bk-kpi-val blurred-amount">${eur(pos.debiteuren)}</span><span class="bk-kpi-sub">${pos.teLaat.length ? `${pos.teLaat.length} te laat` : plural(pos.aantalOpen, 'factuur', 'facturen')}</span></button>
      <button type="button" class="bk-kpi bx-kpi" data-go="winst"><span class="bk-kpi-label">Belasting, schatting</span><span class="bk-kpi-val blurred-amount">${eur(t.teBetalen)}</span><span class="bk-kpi-sub">over het jaar tot nu toe</span></button>
      <button type="button" class="bk-kpi bx-kpi" data-go="inkomen"><span class="bk-kpi-label">Loondienst netto</span><span class="bk-kpi-val blurred-amount">${eur(t.wages.net)}</span><span class="bk-kpi-sub">telt niet als omzet</span></button>
    </div>
    ${fixed.length ? `<div class="card bx-card"><div class="bx-hd"><h2 class="card-title">Vaste lasten ${MONTHS[monthIdx(today)]}</h2><small>${money(fixed.reduce((s, e) => s + fixedAmount(e, today.slice(0, 7)), 0))}</small></div><p class="bx-sub">${fixed.map(e => esc(e.name)).join(', ')}</p><div class="bx-actions"><button type="button" class="btn secondary" data-fixed>Nu boeken</button></div></div>` : ''}
    ${showStart ? `<div class="card bx-card"><div class="bx-hd"><h2 class="card-title">${year} goed beginnen</h2><small>${tasks.filter(k => k.done).length} van ${tasks.length}</small></div><div class="bx-list">${tasks.map(k => `
      <div class="bx-item bx-check bx-task ${k.done ? 'done' : ''}"><button type="button" class="tick" data-task="${k.id}" ${k.auto ? 'disabled' : ''} aria-label="${esc(k.title)} ${k.done ? 'gedaan' : 'afvinken'}">✓</button><div class="m"><b>${esc(k.title)}</b>${k.done ? '' : `<small>${esc(k.text)}</small>${k.tab ? `<button type="button" class="bx-link" data-tab="${k.tab}" data-year="${k.year || year}">Openen</button>` : ''}`}</div></div>`).join('')}</div></div>` : ''}
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">Controle</h2><small>${checks.length ? plural(checks.length, 'punt', 'punten') : ''}</small></div>
      ${checks.length ? `<div class="bx-list">${show.map(a => `<button type="button" class="bx-item bx-check" data-tab="${a.tab}" data-filter="${a.filter || ''}"><i class="lv ${a.level}"></i><span class="m"><strong>${esc(a.title)}</strong><small>${esc(a.text)}</small></span></button>`).join('')}</div>${checks.length > show.length ? `<button type="button" class="bx-link" data-all>Toon alle ${checks.length}</button>` : ''}` : `<p class="bx-sub">${L.income.length || L.costs.length ? 'Geen open punten. Je boeken zijn bij.' : `Nog niets geboekt in ${year}.`}</p>`}
    </div>
    ${openInv.length ? `<div class="card bx-card"><div class="bx-hd"><h2 class="card-title">Openstaande facturen</h2><small>${money(pos.debiteuren)}</small></div><div class="bx-list">${openInv.slice(0, 5).map(i => { const late = invoiceStatus(i, today) === 'te-laat'; return `<button type="button" class="bx-item" data-inv="${esc(i.id)}"><span class="m"><b>${esc(i.client?.name || 'Zonder naam')}</b><small>${esc(i.number || '')} · ${late ? 'verliep' : 'vóór'} ${i.dueDate ? nlDate(i.dueDate) : '–'}</small></span><span class="v"><b class="blurred-amount">${eur(i.totalIncl || 0)}</b>${late ? '<small class="bx-neg">te laat</small>' : ''}</span></button>`; }).join('')}</div></div>` : ''}`;

  const on = (sel, f) => el.querySelectorAll(sel).forEach(b => { b.onclick = () => f(b); });
  on('[data-vat]', () => ctx.go('btw', { year: dl.year }));
  on('[data-go]', b => ctx.go(b.dataset.go, { filter: b.dataset.filter }));
  on('[data-tab]', b => ctx.go(b.dataset.tab, { year: Number(b.dataset.year) || undefined, filter: b.dataset.filter }));
  on('[data-inv]', b => ctx.go('facturen', { invoice: b.dataset.inv }));
  on('.bx-chart .col', b => { ui.month = Number(b.dataset.col); ctx.go('inkomen'); });
  on('[data-all]', () => { ui.allChecks = true; viewOverview(el, ctx); });
  on('[data-fixed]', async () => { await bookFixed(data, today.slice(0, 7)); ctx.refresh(); });
  on('[data-task]', async b => { const tasksNow = { ...(L.fy.tasks || {}) }; tasksNow[b.dataset.task] = !tasksNow[b.dataset.task]; await saveYear(ctx, { tasks: tasksNow }); ctx.refresh(); });
  on('[data-do]', b => ({ income: () => openDaySheet(undefined, { onSaved: ctx.refresh }), cost: () => openCostSheet({ onSaved: ctx.refresh }), invoice: () => ctx.go('facturen', { newInvoice: true }) })[b.dataset.do]());
}

// Jaarinstelling bewaren: alleen afwijkingen van de standaard in één record per jaar
async function saveYear(ctx, patch) {
  const id = `fy-${ctx.year}`, old = (ctx.data.books || []).find(b => b.id === id) || { id };
  await put('books', { ...old, ...patch });
}

// ─── INKOMEN ─────────────────────────────────────────────────────────────────
export function viewIncome(el, ctx) {
  const { L, year, today } = ctx, mon = monthly(L);
  const used = [...new Set([...L.income.map(x => x.channel), ...L.entries.map(e => e.channel)])].sort((a, b) => order(a) - order(b));
  if (ui.srcFilter !== 'alles' && !used.includes(ui.srcFilter)) ui.srcFilter = 'alles';
  const f = ui.srcFilter, isLoon = channel(f).kind === 'loon';
  const pick = (o) => f === 'alles' ? o : Object.fromEntries(Object.entries(o).filter(([k]) => k === f));
  const series = isLoon ? [{ label: 'Loondienst', color: chVar('loon'), values: mon.wage }] : stackSeries(pick(mon.excl));
  const inc = L.income.filter(x => isLoon ? x.wage : !x.wage && (f === 'alles' || x.channel === f));
  const sum = (k) => round2(inc.reduce((s, x) => s + x[k], 0));
  const months = [...Array(12).keys()].reverse().filter(m => L.income.some(x => x.m === m) || L.entries.some(e => monthIdx(e.day) === m) || (year === yearOf(today) && m === monthIdx(today)));
  if (ui.month != null && !months.includes(ui.month)) ui.month = null;
  if (ui.month == null && months.length && ui.month !== -1) ui.month = months[0];

  el.innerHTML = `
    <div class="bk-filter-row">${['alles', ...used].map(id => `<button type="button" class="bk-filter-chip${id === f ? ' active' : ''}" data-src="${id}">${id === 'alles' ? 'Alles' : `<i class="ch-dot" style="--c:${chVar(id)}"></i>${esc(channel(id).label)}`}</button>`).join('')}</div>
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">${isLoon ? 'Netto loon' : 'Omzet'} ${year}</h2><small>${isLoon ? 'geen omzet, geen btw' : 'excl. btw'}</small></div>
      <div class="bx-big money blurred-amount">${eur(isLoon ? sum('received') : sum('excl'))}</div>
      ${series.length ? barChart(series, { selected: ui.month }) : '<p class="bx-sub">Nog geen inkomen in dit jaar.</p>'}
      ${isLoon ? '' : `<div class="bx-facts"><div><small>Btw</small><b class="blurred-amount">${eur(sum('vat'))}</b></div><div><small>Incl. btw</small><b class="blurred-amount">${eur(sum('incl'))}</b></div><div><small>Fooi</small><b class="blurred-amount">${eur(sum('tips'))}</b></div></div>`}
    </div>
    <div class="bx-actions" style="margin:0 0 14px"><button type="button" class="btn" data-day="${ymd(effectiveNow())}">Inkomen noteren</button></div>
    <div id="bx-months"></div>`;

  const box = el.querySelector('#bx-months');
  box.innerHTML = months.map(m => {
    const S = scoped(L, makeScope('maand', year, m)), open = ui.month === m, ym = `${year}-${pad2(m + 1)}`;
    const rows = f === 'alles' ? S.omzetList : S.omzetList.filter(([k]) => k === f);
    const total = isLoon ? S.loon : round2(rows.reduce((s, [, v]) => s + v, 0));
    return `<details class="card bx-q" data-m="${m}" ${open ? 'open' : ''}>
      <summary><span class="m"><b>${cap(MONTHS[m])}</b><small>${new Set(S.entries.map(e => e.day)).size} dagen genoteerd</small></span><span class="v blurred-amount">${eur(total)}</span></summary>
      <div class="in">${open ? monthDetail(ctx, S, m, ym, f, rows) : ''}</div></details>`;
  }).join('');
  bind();

  function bind() {
    el.querySelectorAll('[data-src]').forEach(b => { b.onclick = () => { ui.srcFilter = b.dataset.src; viewIncome(el, ctx); }; });
    el.querySelectorAll('.bx-chart .col').forEach(b => { b.onclick = () => { ui.month = Number(b.dataset.col); viewIncome(el, ctx); el.querySelector(`.bx-q[data-m="${ui.month}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }; });
    el.querySelectorAll('.bx-q > summary').forEach(s => { s.onclick = (e) => { e.preventDefault(); const m = Number(s.parentElement.dataset.m); ui.month = ui.month === m ? -1 : m; const y = scrollY; viewIncome(el, ctx); scrollTo(0, y); }; });
    el.querySelectorAll('[data-day]').forEach(b => { b.onclick = () => openDaySheet(b.dataset.day, { onSaved: ctx.refresh }); });
    el.querySelectorAll('[data-stmt]').forEach(b => { b.onclick = () => openStatementSheet(ctx, b.dataset.stmt, b.dataset.ym); });
    el.querySelectorAll('[data-inv]').forEach(b => { b.onclick = () => ctx.go('facturen', { invoice: b.dataset.inv }); });
  }
}
const ORDER = ['uber', 'bolt', 'ns', 'schiphol', 'loon', 'adab', 'cash', 'overig', 'factuur', 'olijf', 'taxi'];
const order = (id) => { const i = ORDER.indexOf(id); return i < 0 ? 99 : i; };

function monthDetail(ctx, S, m, ym, f, rows) {
  const { L } = ctx, show = (id) => f === 'alles' || f === id;
  const platforms = ['uber', 'bolt'].filter(id => show(id) && (S.entries.some(e => e.channel === id) || S.entries.some(e => e.channel === 'taxi') || L.statements.some(s => s.id === stmtId(id, ym))));
  const stmts = platforms.map(id => {
    const s = L.statements.find(x => x.id === stmtId(id, ym)), noted = round2(S.entries.filter(e => e.channel === id).reduce((t, e) => t + e.amount, 0));
    const pay = s ? round2((s.gross || 0) + (s.tips || 0) - (s.commission || 0)) : 0;
    return `<button type="button" class="bx-item" data-stmt="${id}" data-ym="${ym}"><i class="ch-dot" style="--c:${chVar(id)}"></i><span class="m"><b>Maandafrekening ${channel(id).label}</b><small>${s ? `Bruto ${eur(s.gross || 0)} · commissie ${eur(s.commission || 0)}${noted && Math.abs(noted - pay) >= 1 ? ` · genoteerd ${eur(noted)}` : ''}` : 'Nodig voor de juiste btw: vul brutoritten en commissie in'}</small></span><span class="v">${s ? '<span class="bx-tag ok">ingevuld</span>' : '<span class="bx-tag warn">invullen</span>'}</span></button>`;
  }).join('');
  const days = new Map();
  for (const e of S.entries.filter(e => show(e.channel))) { const d = days.get(e.day) || []; d.push(e); days.set(e.day, d); }
  const invs = S.income.filter(x => x.src === 'factuur' && show(x.channel));
  const loon = f === 'alles' && S.loon ? `<p class="bx-sub" style="margin-top:10px">Loondienst ${money(S.loon)} netto, geen omzet.</p>` : '';
  return `
    ${rows.length > 1 ? splitList(rows.map(([id, v]) => ({ id, label: channel(id).label, value: v, color: chVar(id) }))) : ''}${loon}
    ${stmts ? `<div class="bx-list" style="margin-top:8px">${stmts}</div>` : ''}
    ${invs.length ? `<div class="bx-month"><b>Facturen</b></div><div class="bx-list">${invs.map(x => `<button type="button" class="bx-item" data-inv="${esc(x.record.id)}"><i class="ch-dot" style="--c:${chVar(x.channel)}"></i><span class="m"><b>${esc(x.party || x.ref)}</b><small>${esc(x.ref)} · ${nlDate(x.date)} · ${x.rate}% btw</small></span><span class="v"><b class="blurred-amount">${eur(x.incl)}</b><small>${x.status === 'betaald' ? 'betaald' : 'open'}</small></span></button>`).join('')}</div>` : ''}
    ${days.size ? `<div class="bx-month"><b>Per dag</b><span>ontvangen</span></div><div class="bx-list">${[...days].reverse().map(([day, list]) => `<button type="button" class="bx-item" data-day="${day}"><span class="m"><b>${new Date(day + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })}</b><small>${list.map(e => `${channel(e.channel).label} ${eur(e.amount)}`).join(' · ')}</small></span><span class="v"><b class="blurred-amount">${eur(round2(list.reduce((s, e) => s + e.amount, 0)))}</b></span></button>`).join('')}</div>` : ''}`;
}

// Maandafrekening van Uber of Bolt: brutoritten, commissie, fooi
export function openStatementSheet(ctx, ch, ym) {
  const { data } = ctx, id = stmtId(ch, ym), old = (data.books || []).find(b => b.id === id), name = channel(ch).label;
  const [y, m] = ym.split('-').map(Number);
  const noted = round2(buildLedger(data, y).entries.filter(e => e.channel === ch && e.day.startsWith(ym)).reduce((s, e) => s + e.amount, 0));
  let mode = old?.vatMode || '21';
  const inp = (k, label, val) => `<label class="ds-f"><span>${label}</span><input data-k="${k}" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${amountInput(val)}" /></label>`;
  const { $, $$, close } = openSheet({
    title: `${name}, ${MONTHS[m - 1]} ${y}`, cls: 'bx-cost',
    sub: ch === 'uber' ? 'Staat in je Uber-account bij Belastinginformatie: het maandoverzicht met brutotarieven en servicekosten.' : 'Staat in het Bolt-portaal bij de maandoverzichten: ritopbrengst en commissie.',
    html: `
      ${inp('gross', 'Brutoritten incl. btw (wat klanten betaalden, zonder fooi)', old?.gross)}
      <div class="bx-two">${inp('commission', 'Commissie en kosten', old?.commission || null)}${inp('tips', 'Fooi', old?.tips || null)}</div>
      <div class="ds-f"><span>Btw op de commissiefactuur</span><div class="segmented"><button type="button" class="seg" data-mode="21">21% btw</button><button type="button" class="seg" data-mode="verlegd">Verlegd (EU)</button></div></div>
      <div class="bx-calc" data-calc></div>${old ? '<button type="button" class="bx-del" data-del>Afrekening verwijderen</button>' : ''}`,
    foot: '<button type="button" class="btn block" data-save>Opslaan</button>',
  });
  const val = (k) => { const s = $(`[data-k="${k}"]`).value.trim(); return s ? round2(parseAmount(s)) : 0; };
  const raw = (k) => { const s = $(`[data-k="${k}"]`).value.trim(); return s ? parseAmount(s) : 0; };
  const draw = () => {
    $$('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    const g = val('gross'), c = val('commission'), t = val('tips'), pay = round2(g + t - c), diff = round2(pay - noted);
    $('[data-calc]').innerHTML = !g ? '' : `
      <div><span>Uitbetaling volgens afrekening</span><b class="blurred-amount">${eur(pay)}</b></div>
      ${noted ? `<div><span>Door jou genoteerd</span><b class="blurred-amount">${eur(noted)}</b></div>${Math.abs(diff) >= 1 ? `<div><span>Verschil</span><b class="bx-neg">${eur(diff)}</b></div>` : ''}` : ''}
      <div><span>Btw over de ritten (9%)</span><b>${eur(round2(g - g / 1.09))}</b></div>
      <div><span>Btw terug op commissie</span><b>${eur(mode === '21' ? round2(c - c / 1.21) : 0)}</b></div>
      ${noted && Math.abs(diff) >= 1 ? '<p>De afrekening telt in de boekhouding. Een klein verschil komt meestal door de week waarin wordt uitbetaald.</p>' : ''}`;
  };
  $$('[data-k]').forEach(i => { i.oninput = draw; });
  $$('[data-mode]').forEach(b => { b.onclick = () => { mode = b.dataset.mode; draw(); }; });
  if (old) $('[data-del]').onclick = async () => { if (await confirmModal(`Daarna telt weer wat je per dag hebt genoteerd.`, { title: 'Afrekening verwijderen?', confirmLabel: 'Verwijderen', danger: true })) { await del('books', id); ok('Afrekening verwijderd'); close(); ctx.refresh(); } };
  $('[data-save]').onclick = async () => {
    for (const k of ['gross', 'commission', 'tips']) if (!isFinite(raw(k)) || raw(k) < 0) { $(`[data-k="${k}"]`).focus(); return err('Dit is geen geldig bedrag'); }
    const g = val('gross'), c = val('commission');
    if (!(g > 0)) { $('[data-k="gross"]').focus(); return err('Vul de brutoritten in'); }
    if (c >= g) { $('[data-k="commission"]').focus(); return err('De commissie is hoger dan de ritten'); }
    await put('books', { ...(old || {}), id, channel: ch, ym, gross: g, commission: c, tips: val('tips'), vatMode: mode });
    ok(`Afrekening ${name} opgeslagen`); close(); ctx.refresh();
  };
  draw();
}

// ─── KOSTEN ──────────────────────────────────────────────────────────────────
export function viewCosts(el, ctx) {
  const { L, data, year, today } = ctx;
  const list = L.costs, f = ui.costFilter;
  const isF = (c) => f === 'alles' || (f === 'nobtw' ? c.noVat : c.category === f);
  const cats = Object.entries(list.reduce((o, c) => { o[c.category] = (o[c.category] || 0) + c.incl; return o; }, {})).sort((a, b) => b[1] - a[1]);
  const shown = list.filter(isF), total = round2(shown.reduce((s, c) => s + c.incl, 0)), vat = round2(shown.reduce((s, c) => s + c.vat, 0));
  const mon = Array(12).fill(0); shown.forEach(c => { mon[c.m] = round2(mon[c.m] + c.incl); });
  const templates = (data.expenses || []).filter(e => e.frequency !== 'eenmalig');
  const ym = today.slice(0, 7), isNow = year === yearOf(today);
  const months = isNow ? [...new Set([ym, `${year}-${pad2(monthIdx(today) || 1)}`])] : [];
  const todo = months.map(k => [k, unbookedFixed(data, k)]).filter(([, l]) => l.length);
  const noVat = list.filter(c => c.noVat).length;

  el.innerHTML = `
    <div class="bx-actions" style="margin:0 0 12px"><button type="button" class="btn" data-new>Kosten boeken</button><button type="button" class="btn secondary" data-scan>${icon('camera')} Bon scannen</button></div>
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">${f === 'alles' ? 'Uitgegeven' : f === 'nobtw' ? 'Zonder btw-uitsplitsing' : esc(category(f).label)} ${year}</h2><small>incl. btw</small></div>
      <div class="bx-big money blurred-amount">${eur(total)}</div>
      ${shown.length ? barChart([{ label: 'Kosten', color: 'var(--ch-schiphol)', values: mon }]) : ''}
      <div class="bx-facts"><div><small>Btw terug</small><b class="blurred-amount">${eur(vat)}</b></div><div><small>Excl. btw</small><b class="blurred-amount">${eur(round2(shown.reduce((s, c) => s + c.excl, 0)))}</b></div><div><small>Posten</small><b>${shown.length}</b></div></div>
    </div>
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">Vaste lasten</h2><small>${templates.length ? money(round2(templates.reduce((s, e) => s + fixedAmount(e), 0))) + ' per maand' : ''}</small></div>
      ${templates.length ? `<div class="bx-list">${templates.map(e => `<button type="button" class="bx-item" data-tpl="${esc(e.id)}">${icon(category(e.category || guessCategory(e.name)).icon)}<span class="m"><b>${esc(e.name)}</b><small>${category(e.category || guessCategory(e.name)).label} · ${e.vatRate ?? category(e.category || guessCategory(e.name)).vat}% btw</small></span><span class="v"><b class="blurred-amount">${eur(e.amount)}</b><small>${e.frequency === 'weekly' ? 'per week' : 'per maand'}</small></span></button>`).join('')}</div>` : '<p class="bx-sub">Verzekering, lease, telefoon: voer ze één keer in en boek ze elke maand met één tik.</p>'}
      <div class="bx-actions">${todo.map(([k, l]) => `<button type="button" class="btn" data-book="${k}">Boek ${MONTHS[monthIdx(k)]} (${l.length})</button>`).join('')}<button type="button" class="btn secondary" data-tplnew>Toevoegen</button></div>
    </div>
    ${cats.length > 1 ? `<div class="card bx-card"><div class="bx-hd"><h2 class="card-title">Per categorie</h2><small>tik om te filteren</small></div>${splitList(cats.map(([id, v]) => ({ id, label: category(id).label, value: round2(v) })), { tap: true })}</div>` : ''}
    ${noVat || f !== 'alles' ? `<div class="bk-filter-row">${[['alles', 'Alles'], ...(noVat ? [['nobtw', `Zonder btw (${noVat})`]] : []), ...(f !== 'alles' && f !== 'nobtw' ? [[f, category(f).label]] : [])].map(([id, l]) => `<button type="button" class="bk-filter-chip${id === f ? ' active' : ''}" data-cf="${id}">${esc(l)}</button>`).join('')}</div>` : ''}
    <div class="card bx-card">${shown.length ? [...Array(12).keys()].reverse().filter(m => mon[m]).map(m => `
      <div class="bx-month"><b>${cap(MONTHS[m])}</b><span class="blurred-amount">${eur(mon[m])}</span></div>
      <div class="bx-list">${shown.filter(c => c.m === m).reverse().map(c => `<button type="button" class="bx-item" data-cost="${esc(c.id)}">${icon(category(c.category).icon)}<span class="m"><b>${esc(c.party || 'Zonder naam')}</b><small>${nlDate(c.date)} · ${category(c.category).label}${c.invest ? ' · investering' : ''}${c.desc && c.src !== 'commissie' ? ' · ' + esc(c.desc) : ''}</small></span><span class="v"><b class="blurred-amount">${eur(c.incl)}</b><small>${c.noVat ? '<span class="bx-tag warn">btw?</span>' : c.vat ? 'btw ' + eur(c.vat) : 'geen btw terug'}</small></span></button>`).join('')}</div>`).join('') : `<p class="bx-empty">Nog geen kosten in ${year}.<br>Scan een bon of boek je eerste uitgave.</p>`}</div>`;

  const on = (sel, fn) => el.querySelectorAll(sel).forEach(b => { b.onclick = () => fn(b); });
  on('[data-new]', () => openCostSheet({ onSaved: ctx.refresh }));
  on('[data-scan]', () => openCostSheet({ scan: true, onSaved: ctx.refresh }));
  on('[data-tpl]', b => openFixedSheet(templates.find(e => e.id === b.dataset.tpl), { onSaved: ctx.refresh }));
  on('[data-tplnew]', () => openFixedSheet(null, { onSaved: ctx.refresh }));
  on('[data-book]', async b => { await bookFixed(data, b.dataset.book); ctx.refresh(); });
  on('.bx-split .r', b => { ui.costFilter = ui.costFilter === b.dataset.id ? 'alles' : b.dataset.id; viewCosts(el, ctx); });
  on('[data-cf]', b => { ui.costFilter = b.dataset.cf; viewCosts(el, ctx); });
  on('[data-cost]', b => {
    const c = list.find(x => x.id === b.dataset.cost);
    if (c.src === 'commissie') { const s = L.statements.find(x => `c-${x.id}` === c.id); if (s) openStatementSheet(ctx, s.channel, s.ym); else openDaySheet(c.date, { onSaved: ctx.refresh }); }
    else openCostSheet({ line: c, onSaved: ctx.refresh });
  });
}
export const setCostFilter = (f) => { ui.costFilter = f || 'alles'; };

// ─── BTW ─────────────────────────────────────────────────────────────────────
const RUBS = [['1a', 'Hoog tarief (21%)'], ['1b', 'Laag tarief (9%)'], ['1c', 'Overige tarieven'], ['1d', 'Privégebruik'], ['1e', '0% of niet bij jou belast'], ['4b', 'Diensten uit EU-landen']];
export function viewVat(el, ctx) {
  const { L, data, year, today } = ctx, V = [0, 1, 2, 3].map(q => vatReturn(L, q)), dl = currentDeadline(data, today);
  const nowQ = year === yearOf(today) ? Math.floor(monthIdx(today) / 3) : year < yearOf(today) ? 4 : -1;
  const openQ = dl.year === year && !dl.filed ? dl.q : nowQ >= 0 && nowQ < 4 ? nowQ : V.findIndex(v => !v.filed && !v.empty);
  const rest = V.filter(v => !v.filed && !v.empty).reduce((s, v) => s + v.fill.total, 0);
  el.innerHTML = `
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">Btw ${year}</h2><small>nog niet ingediend</small></div>
      <div class="bx-big money blurred-amount">${whole(rest)}</div>
      <p class="bx-sub">Taxi, Olijf en Adab hebben één btw-nummer, dus dit is één aangifte voor alles samen. Neem de vetgedrukte getallen over in Mijn Belastingdienst Zakelijk.</p>
    </div>
    ${V.map(v => {
      const ended = v.end < today, late = ended && !v.filed && !v.empty && v.deadline < today;
      const tag = v.filed ? (v.filed.paidAt ? '<span class="bx-tag ok">betaald</span>' : '<span class="bx-tag ok">ingediend</span>') : late ? '<span class="bx-tag warn">te laat</span>' : ended && !v.empty ? '<span class="bx-tag warn">indienen</span>' : '';
      const rows = RUBS.filter(([k]) => k === '1b' || v.r[k].base || v.r[k].vat);
      return `<details class="card bx-q" data-q="${v.q}" ${v.q === openQ ? 'open' : ''}>
        <summary><span class="m"><b>${cap(quarterLabel(v.q, year))}</b><small>${MONTHS_SHORT[v.q * 3]} t/m ${MONTHS_SHORT[v.q * 3 + 2]} · uiterlijk ${nlDate(v.deadline)}${v.q === 3 ? ' ' + (year + 1) : ''}</small></span>${tag}<span class="v blurred-amount">${whole(v.fill.total)}</span></summary>
        <div class="in">
          ${v.empty ? '<p class="bx-sub">Nog niets geboekt. Ook een aangifte zonder omzet moet je op tijd indienen.</p>' : `
          <table class="bx-table"><thead><tr><th>Rubriek</th><th>Omzet</th><th>Btw exact</th><th>Btw invullen</th></tr></thead><tbody>
            ${rows.map(([k, t]) => `<tr><td><span class="rub">${k}</span> ${t}</td><td class="fill blurred-amount">${k === '1d' ? '–' : fmtNum(v.fill[k].base, 0)}</td><td class="blurred-amount">${k === '1e' ? '–' : fmtNum(v.r[k].vat)}</td><td class="fill blurred-amount">${k === '1e' ? '–' : fmtNum(v.fill[k].vat, 0)}</td></tr>`).join('')}
            <tr class="sum"><td><span class="rub">5a</span> Verschuldigd</td><td></td><td class="blurred-amount">${fmtNum(v.due)}</td><td class="blurred-amount">${fmtNum(v.fill['5a'], 0)}</td></tr>
            <tr><td><span class="rub">5b</span> Voorbelasting <small>btw op je kosten</small></td><td></td><td class="blurred-amount">${fmtNum(v.voor)}</td><td class="fill blurred-amount">${fmtNum(v.fill['5b'], 0)}</td></tr>
            <tr class="big"><td>${v.fill.total < 0 ? 'Terug te vragen' : 'Te betalen'}</td><td></td><td class="blurred-amount">${fmtNum(v.total)}</td><td class="blurred-amount">${fmtNum(v.fill.total, 0)}</td></tr>
          </tbody></table>
          <p class="bx-note">${[v.vrij.base ? `Vrijgestelde omzet ${eur(v.vrij.base)} (Adab) hoort niet in de aangifte.` : '', v.tips ? `Fooi ${eur(v.tips)}: geen btw, wel inkomen.` : '', 'Afgerond in je voordeel, dat mag.'].filter(Boolean).join(' ')}</p>
          <details class="bx-det"><summary>Waar komt dit vandaan?</summary>
            <table class="bx-table"><thead><tr><th>Omzet per bron</th><th>Excl.</th><th>Btw</th></tr></thead><tbody>${group(v.income.filter(x => x.code !== 'vrij'), x => channel(x.channel).label, x => x.base, x => x.vat)}</tbody></table>
            <table class="bx-table" style="margin-top:12px"><thead><tr><th>Btw terug per categorie</th><th>Excl.</th><th>Btw</th></tr></thead><tbody>${group(v.costs, c => category(c.category).label, c => c.excl, c => c.vat + (c.eu && c.deductible ? c.excl * .21 * c.pct : 0)) || '<tr><td>Geen kosten met btw geboekt</td><td></td><td></td></tr>'}</tbody></table>
          </details>`}
          ${v.filed ? `<p class="bx-sub" style="margin-top:12px">Ingediend op ${nlDateLong(v.filed.filedAt)}: ${whole(v.filed.total)}${v.filed.paidAt ? `, betaald op ${nlDateLong(v.filed.paidAt)}` : ''}.</p>${Math.abs(v.diff) >= 1 ? `<div class="bk-alert" style="margin:12px 0 0">${icon('warning')}<span><strong>De boeken wijken ${whole(Math.abs(v.diff))} af.</strong> ${Math.abs(v.diff) <= 1000 ? 'Verwerk dit in je volgende aangifte.' : 'Meer dan € 1.000: dien een suppletie in.'}</span></div>` : ''}` : ''}
          <div class="bx-actions">${v.filed ? `${v.filed.paidAt || v.filed.total <= 0 ? '' : `<button type="button" class="btn" data-paid="${v.q}">Betaald</button>`}<button type="button" class="btn secondary" data-undo="${v.q}">Indienen ongedaan maken</button>` : ended ? `<button type="button" class="btn" data-file="${v.q}">Ik heb dit ingediend</button>` : '<p class="bx-sub">Dit kwartaal loopt nog.</p>'}</div>
        </div></details>`;
    }).join('')}`;
  const on = (sel, fn) => el.querySelectorAll(sel).forEach(b => { b.onclick = () => fn(Number(Object.values(b.dataset)[0])); });
  const rec = (q) => (data.books || []).find(b => b.id === `btw-${year}-${q + 1}`);
  on('[data-file]', q => openFiledSheet(ctx, V[q]));
  on('[data-paid]', async q => { await put('books', { ...rec(q), paidAt: today }); ok('Btw-betaling genoteerd'); ctx.refresh(); });
  on('[data-undo]', async q => { if (await confirmModal('De app vergelijkt je boeken dan niet meer met deze aangifte.', { title: 'Indienen ongedaan maken?', confirmLabel: 'Ongedaan maken' })) { await del('books', `btw-${year}-${q + 1}`); ctx.refresh(); } });
}
function group(list, key, a, b) {
  const o = new Map();
  for (const x of list) { const k = key(x), r = o.get(k) || [0, 0]; r[0] += a(x); r[1] += b(x); o.set(k, r); }
  return [...o].sort((x, y) => y[1][1] - x[1][1]).map(([k, [x, y]]) => `<tr><td>${esc(k)}</td><td class="blurred-amount">${fmtNum(x)}</td><td class="blurred-amount">${fmtNum(y)}</td></tr>`).join('');
}
function openFiledSheet(ctx, v) {
  const { $, close } = openSheet({
    title: 'Aangifte ingediend', sub: 'Vul in wat je echt hebt aangegeven. Verandert er later iets in je boeken, dan zie je meteen het verschil.', cls: 'bx-cost',
    html: `<div class="bx-two"><label class="ds-f"><span>Te betalen of terug (−)</span><input data-k="total" type="text" inputmode="text" autocomplete="off" value="${v.fill.total}" /></label><label class="ds-f"><span>Ingediend op</span><input data-k="date" type="date" value="${ctx.today}" /></label></div>`,
    foot: '<button type="button" class="btn block" data-save>Opslaan</button>',
  });
  $('[data-save]').onclick = async () => {
    const total = Math.round(parseAmount($('[data-k="total"]').value.replace('−', '-'))), date = $('[data-k="date"]').value;
    if (!isFinite(total)) { $('[data-k="total"]').focus(); return err('Vul het bedrag in'); }
    if (!date) return err('Kies een datum');
    await put('books', { id: `btw-${v.year}-${v.q + 1}`, filedAt: date, total, due: v.fill['5a'], voor: v.fill['5b'] });
    ok(`Btw ${quarterLabel(v.q, v.year)} ingediend`); close(); ctx.refresh();
  };
}

// ─── WINST & BELASTING ───────────────────────────────────────────────────────
export function viewProfit(el, ctx) {
  const { L, year, today } = ctx, pl = profitLoss(L), t = taxEstimate(L, pl), w = t.wages, n = (v) => `<td class="blurred-amount">${fmtNum(v)}</td>`;
  const m = (v) => v ? `<td class="blurred-amount">− ${fmtNum(Math.abs(v))}</td>` : '<td>–</td>';
  const running = year === yearOf(today), hours = hoursTotal(L);
  el.innerHTML = `
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">Winst en verlies ${year}</h2><small>excl. btw</small></div>
      <table class="bx-table"><tbody>
        ${pl.omzetList.map(([k, v]) => `<tr><td><i class="ch-dot" style="--c:${chVar(k)}"></i> ${esc(channel(k).label)}</td>${n(v)}</tr>`).join('') || '<tr><td>Nog geen omzet</td><td></td></tr>'}
        <tr class="sum"><td>Omzet</td>${n(pl.omzetTotal)}</tr>
        ${pl.kostenList.map(([k, v]) => `<tr><td>${esc(costLabel(k))}</td>${n(v)}</tr>`).join('')}
        ${pl.kmBedrag ? `<tr><td>Kilometervergoeding <small>${fmtNum(pl.km.zakelijk, 0)} km × ${eur(L.f.km)}</small></td>${n(pl.kmBedrag)}</tr>` : ''}
        ${pl.afschrijving ? `<tr><td>Afschrijving</td>${n(pl.afschrijving)}</tr>` : ''}
        <tr class="sum"><td>Kosten</td>${n(pl.kostenTotal)}</tr>
        <tr class="big"><td>Winst</td>${n(pl.winst)}</tr>
      </tbody></table>
      ${pl.carOut ? `<p class="bx-note">Autokosten van ${eur(pl.carOut)} tellen niet mee: je auto staat op privé, dan krijg je de kilometervergoeding.</p>` : ''}
    </div>
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">Belasting, schatting</h2><small>tarieven ${L.f.year}</small></div>
      <div class="bx-big money blurred-amount">${eur(t.teBetalen)}</div>
      <p class="bx-sub">${running ? 'Over de winst tot nu toe. ' : ''}Zet dit apart, naast de btw. Het is een schatting voor één persoon zonder partner, koopwoning of andere aftrekposten.</p>
      <details class="bx-det"><summary>Zo is het berekend</summary><table class="bx-table"><tbody>
        <tr><td>Winst</td>${n(pl.winst)}</tr>
        ${pl.beperkt ? `<tr><td>Beperkt aftrekbaar <small>eten en drinken, boetes</small></td>${n(pl.beperkt)}</tr>` : ''}
        ${pl.bijtelling ? `<tr><td>Privégebruik auto</td>${n(pl.bijtelling)}</tr>` : ''}
        ${t.kia ? `<tr><td>Investeringsaftrek${L.f.kia.voorlopig ? ' <small>voorlopige tabel</small>' : ''}</td>${m(t.kia)}</tr>` : ''}
        <tr><td>Zelfstandigenaftrek${L.fy.urencriterium ? '' : ' <small>urencriterium staat uit</small>'}</td>${m(t.za)}</tr>
        <tr><td>Mkb-winstvrijstelling (12,7%)</td>${m(t.mkb)}</tr>
        <tr class="sum"><td>Belastbare winst</td>${n(t.belastbareWinst)}</tr>
        ${w.gross ? `<tr><td>Loon uit loondienst <small>${{ jaaropgaaf: 'bruto, jaaropgaaf', loonstroken: 'bruto, van je loonstroken', netto: 'let op: nettobedrag, bruto onbekend' }[w.source] || ''}</small></td>${n(w.gross)}</tr>` : ''}
        <tr><td>Inkomstenbelasting</td>${n(t.ib)}</tr>
        <tr><td>Heffingskortingen</td>${m(t.kortingen)}</tr>
        ${t.loonheffing ? `<tr><td>Al ingehouden op je loon</td>${m(t.loonheffing)}</tr>` : ''}
        <tr><td>Zorgverzekeringswet</td>${n(t.zvw)}</tr>
        <tr class="big"><td>${t.teBetalen < 0 ? 'Terug te krijgen' : 'Te betalen'}</td>${n(Math.abs(t.teBetalen))}</tr>
      </tbody></table></details>
    </div>
    ${L.investments.length ? `<div class="card bx-card"><div class="bx-hd"><h2 class="card-title">Investeringen</h2><small>boekwaarde 31 dec.</small></div><table class="bx-table"><tbody>${L.investments.map(d => `<tr><td>${esc(d.line.desc || d.line.party)} <small>${esc(d.line.party)} ${d.line.date.slice(0, 4)} · ${d.years} jaar · dit jaar ${eur(d.amount)}</small></td>${n(d.bookEnd)}</tr>`).join('')}</tbody></table></div>` : ''}
    <div class="card bx-card" id="bx-fy">
      <div class="bx-hd"><h2 class="card-title">Instellingen ${year}</h2></div>
      <div class="ds-f"><span>Je auto is</span><div class="segmented"><button type="button" class="seg${L.fy.carMode === 'zaak' ? ' active' : ''}" data-car="zaak">Van de zaak</button><button type="button" class="seg${L.fy.carMode === 'prive' ? ' active' : ''}" data-car="prive">Privé</button></div></div>
      <p class="bx-note" style="margin:-6px 0 8px">${L.fy.carMode === 'zaak' ? 'Je trekt de werkelijke autokosten af.' : `Je krijgt ${eur(L.f.km)} per zakelijke kilometer en geen autokosten. De btw op brandstof voor zakelijke ritten blijft wel aftrekbaar.`}</p>
      <label class="ds-tog"><span>Urencriterium gehaald<small>${URENCRITERIUM.toLocaleString('nl-NL')} uur per jaar${hours ? `, je staat op ${fmtNum(hours, 0)}` : ''}. Met loondienst ernaast moet ook meer dan de helft van je werktijd in je bedrijf zitten.</small></span><span class="bk-ios-tog"><input type="checkbox" data-s="urencriterium" ${L.fy.urencriterium ? 'checked' : ''} /><span class="bk-tog-track"></span></span></label>
      <label class="ds-tog"><span>Taxifacturen zitten al in mijn dagtotalen<small>Aan: taxifacturen tellen niet apart mee in maanden met dagtotalen zonder bron</small></span><span class="bk-ios-tog"><input type="checkbox" data-s="invoicesInDaily" ${L.fy.invoicesInDaily ? 'checked' : ''} /><span class="bk-tog-track"></span></span></label>
      <div class="bx-two" style="margin-top:10px">
        ${[['loonBruto', 'Loondienst bruto (jaaropgaaf)'], ['loonheffing', 'Ingehouden loonheffing'], ['bijtelling', 'Bijtelling privégebruik auto'], ['btwPrive', 'Btw-correctie privégebruik']].map(([k, l]) => `<label class="ds-f"><span>${l}</span><input data-n="${k}" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${amountInput(L.fy[k] || null)}" /></label>`).join('')}
      </div>
    </div>`;
  const save = async (patch) => { await saveYear(ctx, patch); ctx.refresh(); };
  el.querySelectorAll('[data-car]').forEach(b => { b.onclick = () => save({ carMode: b.dataset.car }); });
  el.querySelectorAll('[data-s]').forEach(i => { i.onchange = () => save({ [i.dataset.s]: i.checked }); });
  el.querySelectorAll('[data-n]').forEach(i => { i.onchange = () => {
    const v = i.value.trim() ? round2(parseAmount(i.value)) : null;
    if (i.value.trim() && !(parseAmount(i.value) >= 0)) { i.classList.add('bad'); return err('Dit is geen geldig bedrag'); }
    save({ [i.dataset.n]: v ?? (i.dataset.n.startsWith('loon') ? null : 0) });
  }; });
}

// ─── KILOMETERS & UREN ───────────────────────────────────────────────────────
export function viewKm(el, ctx) {
  const { L, year, today } = ctx, k = kmTotals(L), h = hoursTotal(L), pct = Math.min(100, h / URENCRITERIUM * 100);
  const start = new Date(year, 0, 1), end = year === yearOf(today) ? new Date(today + 'T12:00:00') : new Date(year, 11, 31);
  const pace = Math.round(h / Math.max(7, (end - start) / 86400000 + 1) * 365);
  const rows = [...L.km.map(x => ({ date: x.date, title: x.from || x.to ? `${x.from || '?'} → ${x.to || '?'}` : (x.purpose || x.description || 'Rit'), sub: [x.purpose || x.description, x.isPrivate ? 'privé' : ''].filter(Boolean).join(' · '), km: x.km, hours: 0, id: x.id, kind: 'km' })),
    ...L.days.map(d => ({ date: d.id.slice(4), title: 'Taxidienst', sub: '', km: Number(d.km) || 0, hours: Number(d.hours) || 0, id: d.id, kind: 'day' }))].sort((a, b) => b.date.localeCompare(a.date));
  const priv = k.teller ? Math.round(k.prive / k.teller * 100) : null;
  el.innerHTML = `
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">Uren ${year}</h2><small>doel ${URENCRITERIUM.toLocaleString('nl-NL')}</small></div>
      <div class="bx-big">${fmtNum(h, 1).replace(',0', '')} uur</div>
      <div class="bx-prog"><i class="${pct >= 100 ? 'ok' : ''}" style="width:${pct}%"></i></div>
      <p class="bx-sub">${h >= URENCRITERIUM ? 'Je haalt de norm voor de zelfstandigenaftrek.' : h ? `In dit tempo kom je dit jaar op ${fmtNum(pace, 0)} uur.` : 'Vul je uren in op het dagscherm. Zonder urenregistratie kan de Belastingdienst de zelfstandigenaftrek weigeren.'}</p>
    </div>
    <div class="card bx-card">
      <div class="bx-hd"><h2 class="card-title">Kilometers ${year}</h2><small>${L.fy.carMode === 'prive' ? `${eur(L.f.km)} per km` : 'auto van de zaak'}</small></div>
      <div class="bx-big">${fmtNum(k.zakelijk, 0)} km</div>
      <div class="bx-two">
        ${[['kmStart', `Kilometerstand 1 januari`], ['kmEnd', year === yearOf(today) ? 'Kilometerstand nu' : 'Kilometerstand 31 december']].map(([id, l]) => `<label class="ds-f"><span>${l}</span><input data-n="${id}" type="text" inputmode="numeric" autocomplete="off" placeholder="bijv. 84.250" value="${L.fy[id] != null ? fmtNum(L.fy[id], 0) : ''}" /></label>`).join('')}
      </div>
      <p class="bx-sub">${k.teller ? `Totaal gereden ${fmtNum(k.teller, 0)} km, waarvan ${fmtNum(k.prive, 0)} niet als zakelijk genoteerd (${priv}%).${L.fy.carMode === 'zaak' && k.prive > 500 ? ' Meer dan 500 km privé per jaar betekent in principe bijtelling.' : ''}` : 'Met de begin- en eindstand ziet de app hoeveel je privé reed.'}</p>
      <div class="bx-actions"><button type="button" class="btn secondary" data-new>Losse rit toevoegen</button></div>
    </div>
    <div class="card bx-card">${rows.length ? `<div class="bx-list">${rows.slice(0, ui.allKm ? 9999 : 40).map(r => `<button type="button" class="bx-item" data-id="${esc(r.id)}" data-kind="${r.kind}"><span class="m"><b>${esc(r.title)}</b><small>${nlDate(r.date)}${r.sub ? ' · ' + esc(r.sub) : ''}</small></span><span class="v"><b>${r.km ? fmtNum(r.km, 0) + ' km' : ''}</b>${r.hours ? `<small>${fmtNum(r.hours, 1).replace(',0', '')} uur</small>` : ''}</span></button>`).join('')}</div>${rows.length > 40 && !ui.allKm ? `<button type="button" class="bx-link" data-all>Toon alle ${rows.length}</button>` : ''}` : `<p class="bx-empty">Nog geen kilometers of uren in ${year}.<br>Vul ze in onderaan het dagscherm.</p>`}</div>`;
  el.querySelectorAll('[data-n]').forEach(i => { i.onchange = async () => {
    const v = i.value.trim() ? parseAmount(i.value.replace(/\./g, '')) : null;
    if (v != null && !(v >= 0)) { i.classList.add('bad'); return err('Dit is geen geldige kilometerstand'); }
    const s = i.dataset.n === 'kmStart' ? v : L.fy.kmStart, e = i.dataset.n === 'kmEnd' ? v : L.fy.kmEnd;
    if (s != null && e != null && e < s) { i.classList.add('bad'); return err('De eindstand is lager dan de beginstand'); }
    await saveYear(ctx, { [i.dataset.n]: v }); ok('Kilometerstand bewaard'); ctx.refresh();
  }; });
  el.querySelector('[data-new]').onclick = () => openKmSheet(null, ctx);
  const all = el.querySelector('[data-all]'); if (all) all.onclick = () => { ui.allKm = true; viewKm(el, ctx); };
  el.querySelectorAll('[data-kind]').forEach(b => { b.onclick = () => b.dataset.kind === 'day' ? openDaySheet(b.dataset.id.slice(4), { onSaved: ctx.refresh }) : openKmSheet(L.km.find(x => x.id === b.dataset.id), ctx); });
}
export function openKmSheet(rec, ctx) {
  const old = rec ? (ctx.data.kmLog || []).find(x => x.id === rec.id) : null;
  const { $, close } = openSheet({
    title: old ? 'Rit' : 'Losse rit', cls: 'bx-cost', sub: old ? '' : 'Voor een rit buiten je taxidienst, zoals naar een klant of de garage.',
    html: `
      <div class="bx-two"><label class="ds-f"><span>Datum</span><input data-k="date" type="date" value="${old?.date || ctx.today}" /></label><label class="ds-f"><span>Kilometers</span><input data-k="km" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${old ? String(old.km).replace('.', ',') : ''}" /></label></div>
      <div class="bx-two"><label class="ds-f"><span>Van</span><input data-k="from" type="text" autocomplete="off" value="${esc(old?.from || '')}" /></label><label class="ds-f"><span>Naar</span><input data-k="to" type="text" autocomplete="off" value="${esc(old?.to || '')}" /></label></div>
      <label class="ds-f"><span>Doel van de rit</span><input data-k="purpose" type="text" autocomplete="off" value="${esc(old?.purpose || old?.description || '')}" /></label>
      <label class="ds-tog"><span>Privérit<small>Telt niet mee als zakelijk</small></span><span class="bk-ios-tog"><input type="checkbox" data-k="isPrivate" ${old?.isPrivate ? 'checked' : ''} /><span class="bk-tog-track"></span></span></label>
      ${old ? '<button type="button" class="bx-del" data-del>Verwijderen</button>' : ''}`,
    foot: '<button type="button" class="btn block" data-save>Opslaan</button>',
  });
  const k = (n) => $(`[data-k="${n}"]`);
  if (old) $('[data-del]').onclick = async () => { if (await confirmModal('Deze rit verdwijnt uit je registratie.', { title: 'Rit verwijderen?', confirmLabel: 'Verwijderen', danger: true })) { await del('km_log', old.id); close(); ctx.refresh(); } };
  $('[data-save]').onclick = async () => {
    const km = parseAmount(k('km').value);
    if (!(km > 0)) { k('km').focus(); return err('Vul het aantal kilometers in'); }
    if (!k('date').value) return err('Kies een datum');
    await put('km_log', { ...(old || {}), id: old?.id || uid(), adminId: old?.adminId || 'taxi', date: k('date').value, km, from: k('from').value.trim(), to: k('to').value.trim(), purpose: k('purpose').value.trim(), isPrivate: k('isPrivate').checked });
    ok('Rit opgeslagen'); close(); ctx.refresh();
  };
}
