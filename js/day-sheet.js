// Dagscherm: inkomen per bron invullen (Uber, Bolt, NS, Schiphol, loon, Adab, cash).
// Eén regel per bron per dag met een vaste id, dus opnieuw opslaan = bijwerken.
import { get, put, del, all } from './db.js';
import { openSheet, confirmModal } from './components/modal.js';
import { ok, err } from './components/toast.js';
import { fmtMoney, parseAmount, amountInput, escapeHTML, ymd, effectiveNow, round2, fmtNum } from './utils.js';
import { CHANNELS, channel, chartKey, dayEntries, incomeId, stmtId, MONTHS } from './ledger.js';

const addDays = (day, n) => { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const HINT = {
  platform: 'Vul in wat je uitbetaald krijgt. De commissie per dag is niet nodig: vul één keer per maand de afrekening in bij Boekhouding → Inkomen.',
  rit: 'Het bedrag dat de klant betaalde, inclusief 9% btw.',
  loon: 'Netto ontvangen loon. Telt niet mee als omzet en er gaat geen btw over.',
  vrij: 'Zonder btw. Meestal stuur je hiervoor een factuur; dan telt de factuur als omzet en is dit je eigen notitie.',
};

const field = (k, label, val, ph = '0,00') => `<label class="ds-f"><span>${label}</span><input data-k="${k}" type="text" inputmode="decimal" autocomplete="off" placeholder="${ph}" value="${val}" /></label>`;

function rowHTML(c, rec, amount, stmt) {
  const inv = rec ? !!rec.invoiced : !!c.invoiced;
  const extra = rec && (rec.commission || rec.tips || rec.note || rec.gross || rec.tax);
  return `
    <div class="ds-row" data-ch="${c.id}">
      <div class="ds-main">
        <button type="button" class="ds-name" aria-expanded="false" aria-controls="ds-d-${c.id}">
          <i class="ch-dot" style="--c:var(--ch-${chartKey(c.id)})"></i>
          <span><b>${c.label}</b><small>${stmt ? 'maandafrekening ingevuld' : { platform: 'uitbetaald', rit: 'incl. btw', loon: 'netto', vrij: 'geen btw' }[c.kind]}</small></span>
          <span class="ds-caret" aria-hidden="true">${extra ? '<i class="ds-has"></i>' : ''}›</span>
        </button>
        <span class="ds-amt"><span aria-hidden="true">€</span><input data-k="amount" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" placeholder="0,00" aria-label="Bedrag ${c.label}" value="${amountInput(amount)}" /></span>
      </div>
      <div class="ds-detail" id="ds-d-${c.id}" hidden>
        <p>${HINT[c.kind]}</p>
        <div class="ds-grid">
          ${c.kind === 'platform' ? field('commission', 'Ingehouden commissie', amountInput(rec?.commission || null)) : ''}
          ${c.kind === 'platform' || c.kind === 'rit' ? field('tips', 'Waarvan fooi', amountInput(rec?.tips || null)) : ''}
          ${c.kind === 'loon' ? field('gross', 'Bruto loon', amountInput(rec?.gross ?? null)) + field('tax', 'Loonheffing', amountInput(rec?.tax ?? null)) : ''}
        </div>
        ${c.kind === 'rit' || c.kind === 'vrij' ? `<label class="ds-tog"><span>Hier stuur ik een factuur voor<small>De factuur telt dan als omzet, dit bedrag niet nog een keer</small></span><span class="bk-ios-tog"><input type="checkbox" data-k="invoiced" ${inv ? 'checked' : ''} /><span class="bk-tog-track"></span></span></label>` : ''}
        <input data-k="note" type="text" autocomplete="off" placeholder="Notitie" aria-label="Notitie ${c.label}" value="${escapeHTML(rec?.note || '')}" />
      </div>
    </div>`;
}

// Openen kan overal vandaan; onSaved ververst het scherm eronder
export async function openDaySheet(day = ymd(effectiveNow()), { onSaved } = {}) {
  if (document.querySelector('.ds-sheet')) return;
  let changed = false;      // is er in deze sessie iets opgeslagen?
  let dirty = false, state = null;

  const sheet = openSheet({
    title: 'Inkomen', cls: 'ds-sheet', html: '',
    foot: '<button type="button" class="btn block" data-save>Opslaan</button>',
    guard: async () => !dirty || confirmModal('Je hebt bedragen gewijzigd die nog niet zijn opgeslagen.', { title: 'Niet opslaan?', confirmLabel: 'Weggooien', danger: true }),
    onClose: () => { if (changed) onSaved?.(); },
  });
  const { root, $ } = sheet, body = $('.bx-sheet-body'), saveBtn = $('[data-save]');

  async function load(d) {
    day = d; dirty = false;
    const [rides, meta, books] = await Promise.all([all('rides'), get('books', `day-${d}`), all('books')]);
    const entries = dayEntries(rides).filter(e => e.day === d);
    const byCh = {};
    for (const e of entries) (byCh[e.channel] ||= []).push(e);
    state = { byCh, meta: meta || null, legacy: [...(byCh.taxi || [])], remove: new Set() };
    const date = new Date(d + 'T12:00:00'), today = ymd(effectiveNow());
    const rel = d === today ? 'Vandaag' : d === addDays(today, -1) ? 'Gisteren' : date.getFullYear();
    const row = (c) => {
      const list = byCh[c.id] || [], rec = list[0] ? { ...list[0].record } : null;
      if (rec && list.length > 1) for (const k of ['commission', 'tips', 'gross', 'tax']) { const t = round2(list.reduce((s, e) => s + (Number(e.record[k]) || 0), 0)); if (t) rec[k] = t; }
      return rowHTML(c, rec, list.length ? round2(list.reduce((s, e) => s + e.amount, 0)) : null, books.some(b => b.id === stmtId(c.id, d.slice(0, 7))));
    };
    body.innerHTML = `
      <div class="ds-head">
        <button type="button" class="cal-nav-btn" data-go="-1" aria-label="Vorige dag">‹</button>
        <div><b>${date.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}</b><small>${rel}</small></div>
        <button type="button" class="cal-nav-btn" data-go="1" aria-label="Volgende dag">›</button>
      </div>
      <div class="ds-total"><span class="ds-total-v money"></span><small></small></div>
      <div class="ds-rows">${CHANNELS.map(row).join('')}</div>
      <div class="ds-legacy"></div>
      <div class="ds-work">
        <label class="ds-f"><span>Gewerkte uren</span><input data-m="hours" type="text" inputmode="decimal" autocomplete="off" placeholder="bijv. 8,5" value="${meta?.hours ? fmtNum(meta.hours, 2).replace(/,?0+$/, '') : ''}" /></label>
        <label class="ds-f"><span>Zakelijke km</span><input data-m="km" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${meta?.km ? String(meta.km).replace('.', ',') : ''}" /></label>
      </div>`;
    drawLegacy(); total();
    body.querySelectorAll('.ds-name').forEach(b => b.onclick = () => {
      const det = b.closest('.ds-row').querySelector('.ds-detail'), open = det.hidden;
      det.hidden = !open; b.setAttribute('aria-expanded', open);
    });
    body.querySelectorAll('[data-go]').forEach(b => b.onclick = async () => { if (!dirty || await save(true)) load(addDays(day, Number(b.dataset.go))); });
    body.oninput = () => { dirty = true; total(); };
    // Enter / "volgende" op het toetsenbord springt naar het volgende bedrag
    body.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
      e.preventDefault();
      const list = [...body.querySelectorAll('input:not([type=checkbox])')].filter(i => i.offsetParent);
      (list[list.indexOf(e.target) + 1] || saveBtn).focus();
    };
  }

  // Dagtotalen uit de oude registratie: toewijzen aan een bron of weghalen
  function drawLegacy() {
    const box = body.querySelector('.ds-legacy');
    box.innerHTML = state.legacy.length ? `
      <div class="card-title">Nog zonder bron</div>
      ${state.legacy.map(e => `
        <div class="ds-leg" data-id="${escapeHTML(e.id)}">
          <span class="money blurred-amount">${fmtMoney(e.amount, true)}</span>
          <span class="ds-leg-note">${escapeHTML(e.note)}</span>
          <select aria-label="Toewijzen aan bron"><option value="">Wijs toe aan…</option>${CHANNELS.map(c => `<option value="${c.id}">${c.label}</option>`).join('')}</select>
          <button type="button" class="ds-del" aria-label="Verwijderen">×</button>
        </div>`).join('')}` : '';
    box.querySelectorAll('.ds-leg').forEach(el => {
      const e = state.legacy.find(x => x.id === el.dataset.id);
      const gone = () => { state.legacy = state.legacy.filter(x => x !== e); state.remove.add(e.id); dirty = true; drawLegacy(); total(); };
      el.querySelector('select').onchange = (ev) => {
        const row = body.querySelector(`.ds-row[data-ch="${ev.target.value}"]`), inp = row.querySelector('[data-k="amount"]');
        inp.value = amountInput(round2((parseAmount(inp.value) || 0) + e.amount));
        const note = row.querySelector('[data-k="note"]'); if (e.note && !note.value) note.value = e.note;
        gone();
      };
      el.querySelector('.ds-del').onclick = async () => { if (await confirmModal(`${fmtMoney(e.amount, true)} van deze dag verwijderen?`, { title: 'Verwijderen', confirmLabel: 'Verwijderen', danger: true })) gone(); };
    });
  }

  const read = (row, k) => { const el = row.querySelector(`[data-k="${k}"]`); if (!el || !el.value.trim()) return 0; return parseAmount(el.value); };
  function total() {
    let t = state.legacy.reduce((s, e) => s + e.amount, 0), n = state.legacy.length ? 1 : 0;
    for (const row of body.querySelectorAll('.ds-row')) {
      const v = read(row, 'amount'), good = isFinite(v);
      row.classList.toggle('on', good && v !== 0);
      row.querySelectorAll('input[inputmode]').forEach(i => i.classList.toggle('bad', !!i.value.trim() && !isFinite(parseAmount(i.value))));
      if (good && v) { t += v; n++; }
    }
    body.querySelector('.ds-total-v').textContent = fmtMoney(round2(t), true);
    body.querySelector('.ds-total small').textContent = n ? `${n} ${n === 1 ? 'bron' : 'bronnen'}` : 'Nog niets ingevuld';
  }

  async function save(quiet) {
    const bad = body.querySelector('input.bad');
    if (bad) { const d = bad.closest('.ds-detail'); if (d) d.hidden = false; bad.focus(); err('Dit is geen geldig bedrag'); return false; }
    const puts = [], dels = [...state.remove];
    for (const row of body.querySelectorAll('.ds-row')) {
      const c = channel(row.dataset.ch), id = incomeId(day, c.id), old = state.byCh[c.id] || [];
      const amount = round2(read(row, 'amount'));
      // Regels met een andere id (spraakinvoer, oudere versie) gaan op in de vaste regel
      for (const e of old) if (e.id !== id || !amount) dels.push(e.id);
      const noteEl = row.querySelector('[data-k="note"]');
      if (!amount) { if (['commission', 'tips', 'gross', 'tax'].some(k => read(row, k)) || noteEl.value.trim()) { row.querySelector('[data-k="amount"]').focus(); err(`Vul bij ${c.label} ook het bedrag in`); return false; } continue; }
      const base = old.find(e => e.id === id)?.record || {};
      const rec = { ...base, id, date: new Date(day + 'T12:00:00').toISOString(), channel: c.id, amount, source: 'daily', km: null, note: noteEl.value.trim() || null };
      for (const k of ['commission', 'tips', 'gross', 'tax']) { const v = round2(read(row, k)); if (v) rec[k] = v; else delete rec[k]; }
      if (rec.tips > amount) { err(`De fooi bij ${c.label} is hoger dan het bedrag`); return false; }
      const inv = row.querySelector('[data-k="invoiced"]');
      if (inv) rec.invoiced = inv.checked;
      puts.push(rec);
    }
    const m = {};
    for (const i of body.querySelectorAll('[data-m]')) { const v = i.value.trim() ? parseAmount(i.value) : 0; if (!isFinite(v) || v < 0 || (i.dataset.m === 'hours' && v > 24)) { i.focus(); err(i.dataset.m === 'hours' ? 'Vul uren in tussen 0 en 24' : 'Vul een geldig aantal km in'); return false; } m[i.dataset.m] = v; }
    for (const r of puts) await put('rides', r);
    for (const id of new Set(dels)) await del('rides', id);
    if (m.hours || m.km) await put('books', { ...(state.meta || {}), id: `day-${day}`, hours: m.hours, km: m.km });
    else if (state.meta) await del('books', `day-${day}`);
    dirty = false; changed = true;
    const t = puts.reduce((s, r) => s + r.amount, 0);
    if (!quiet) ok(`Opgeslagen: ${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}, ${fmtMoney(round2(t), true)}`);
    return true;
  }
  saveBtn.onclick = async () => { saveBtn.disabled = true; try { if (await save()) sheet.close(); } finally { saveBtn.disabled = false; } };
  await load(day);
  return sheet;
}
