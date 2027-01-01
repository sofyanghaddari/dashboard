// Exportvenster: maand, kwartaal of jaar als Excel-werkmap of pdf-rapport
import { openSheet } from './components/modal.js';
import { ok, err } from './components/toast.js';
import { icon } from './icons.js';
import { ymd } from './utils.js';
import { loadBooks } from './books-data.js';
import { buildLedger, makeScope, yearsWithData, MONTHS, monthIdx, yearOf } from './ledger.js';

let lastFormat = 'pdf';
const KINDS = [['maand', 'Maand'], ['kwartaal', 'Kwartaal'], ['jaar', 'Jaar']];
const QUARTERS = ['1e kwartaal', '2e kwartaal', '3e kwartaal', '4e kwartaal'];

export async function openExport({ kind = 'maand', year, index, format } = {}) {
  const data = await loadBooks(), today = ymd();
  const st = {
    kind, format: format || lastFormat, details: null,
    year: year || yearOf(today), month: monthIdx(today), q: Math.floor(monthIdx(today) / 3),
  };
  if (index != null && kind === 'maand') st.month = index;
  if (index != null && kind === 'kwartaal') st.q = index;
  const years = [...new Set([st.year, ...yearsWithData(data)])].sort((a, b) => b - a);

  const { root, $, $$ } = openSheet({
    title: 'Exporteren', sub: 'Voor je administratie of je boekhouder.', cls: 'bx-export',
    html: `
      <div class="segmented" role="group" aria-label="Periode">${KINDS.map(([k, l]) => `<button type="button" class="seg" data-kind="${k}">${l}</button>`).join('')}</div>
      <div class="bx-two">
        <label class="ds-f" data-sub><span></span><select data-sel></select></label>
        <label class="ds-f"><span>Jaar</span><select data-year>${years.map(y => `<option>${y}</option>`).join('')}</select></label>
      </div>
      <div class="bx-formats">
        <button type="button" data-fmt="pdf">${icon('doc')}<b>Pdf-rapport</b><small>Om te lezen, printen of door te sturen</small></button>
        <button type="button" data-fmt="xlsx">${icon('grid')}<b>Excel-map</b><small>Alle regels, met tabbladen en formules</small></button>
      </div>
      <label class="ds-tog" data-det><span>Alle regels meenemen<small>Inkomen per dag, kostenposten en facturen</small></span><span class="bk-ios-tog"><input type="checkbox" /><span class="bk-tog-track"></span></span></label>
      <p class="bx-note" data-msg aria-live="polite"></p>`,
    foot: '<button type="button" class="btn block" data-make>Maak bestand</button>',
  });
  const btn = $('[data-make]'), msg = $('[data-msg]');
  let ready = null;

  const draw = () => {
    ready = null;
    btn.textContent = 'Maak bestand';
    btn.disabled = false;
    msg.textContent = '';
    const mark = (sel, key, val) => $$(sel).forEach(b => { const on = b.dataset[key] === val; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    mark('[data-kind]', 'kind', st.kind);
    mark('[data-fmt]', 'fmt', st.format);
    const sub = $('[data-sub]'), sel = $('[data-sel]');
    sub.hidden = st.kind === 'jaar';
    sub.querySelector('span').textContent = st.kind === 'maand' ? 'Maand' : 'Kwartaal';
    sel.innerHTML = (st.kind === 'maand' ? MONTHS : QUARTERS).map((t, i) => `<option value="${i}">${t}</option>`).join('');
    sel.value = st.kind === 'maand' ? st.month : st.q;
    $('[data-year]').value = st.year;
    $('[data-det]').hidden = st.format !== 'pdf';
    $('[data-det] input').checked = st.details ?? st.kind !== 'jaar';
  };
  $$('[data-kind]').forEach(b => { b.onclick = () => { st.kind = b.dataset.kind; st.details = null; draw(); }; });
  $$('[data-fmt]').forEach(b => { b.onclick = () => { st.format = b.dataset.fmt; draw(); }; });
  $('[data-sel]').onchange = (e) => { if (st.kind === 'maand') st.month = Number(e.target.value); else st.q = Number(e.target.value); draw(); };
  $('[data-year]').onchange = (e) => { st.year = Number(e.target.value); draw(); };
  $('[data-det] input').onchange = (e) => { st.details = e.target.checked; draw(); };

  btn.onclick = async () => {
    const { shareFile } = await import('./pdf-kit.js');
    if (ready) {
      // Tweede tik: delen of bewaren direct vanuit de tik, anders blokkeert iOS het
      const res = await shareFile(ready.blob, ready.name, ready.title);
      if (res === 'opgeslagen') ok(`${ready.name} opgeslagen`);
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Bezig…';
    await new Promise(r => setTimeout(r, 30)); // knop eerst laten tekenen
    try {
      const S = makeScope(st.kind, st.year, st.kind === 'maand' ? st.month : st.kind === 'kwartaal' ? st.q : 0);
      const L = buildLedger(data, S.year), title = `Financieel overzicht ${S.label}`;
      if (st.format === 'pdf') {
        const { buildReport } = await import('./books-report.js');
        ready = { blob: await buildReport(L, S, { details: st.details ?? undefined, today }), name: `Overzicht-${S.file}.pdf`, title };
      } else {
        const { buildWorkbook } = await import('./books-workbook.js');
        ready = { blob: buildWorkbook(L, S, today).blob(), name: `Boekhouding-${S.file}.xlsx`, title };
      }
      lastFormat = st.format;
      const inS = (x) => S.months.includes(x.m);
      const empty = !L.income.some(inS) && !L.costs.some(inS);
      msg.innerHTML = `${icon('check')} <b>${ready.name}</b> is klaar (${Math.max(1, Math.round(ready.blob.size / 1024))} kB).${empty ? ' Let op: in deze periode is nog niets geboekt.' : ''}`;
      btn.textContent = 'Openen of bewaren';
    } catch (e) {
      console.error(e);
      err('Het bestand maken is niet gelukt');
      btn.textContent = 'Opnieuw proberen';
      ready = null;
    } finally {
      btn.disabled = false;
    }
  };
  draw();
  return root;
}
