// Kosten boeken: één venster voor elke uitgave (met bon-scanner), plus vaste lasten
import { all, put, del } from './db.js';
import { openSheet, confirmModal } from './components/modal.js';
import { ok, err } from './components/toast.js';
import { icon } from './icons.js';
import { uid, fmtMoney, parseAmount, amountInput, escapeHTML, ymd, effectiveNow, round2 } from './utils.js';
import { ADMINS } from './company.js';
import { CATS, category, guessCategory, calcVat, purchaseLine, fixedId, fixedAmount, unbookedFixed, MONTHS, lastDayOf } from './ledger.js';
import { MIN_INVESTERING } from './fiscal.js';

const catOptions = (sel) => CATS.map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${c.label}</option>`).join('');
const seg = (name, list, val) => `<div class="segmented" role="group">${list.map(([v, l]) => `<button type="button" class="seg${String(v) === String(val) ? ' active' : ''}" data-${name}="${v}" aria-pressed="${String(v) === String(val)}">${l}</button>`).join('')}</div>`;
const tog = (k, label, small, on) => `<label class="ds-tog"><span>${label}<small>${small}</small></span><span class="bk-ios-tog"><input type="checkbox" data-k="${k}" ${on ? 'checked' : ''} /><span class="bk-tog-track"></span></span></label>`;

// line = kostenregel uit het grootboek (bewerken) · prefill = losse beginwaarden (nieuw)
export async function openCostSheet({ line = null, prefill = {}, scan = false, onSaved } = {}) {
  const old = line?.src === 'inkoop' ? line.record : null, legacy = line?.src === 'taxikosten' ? line.record : null;
  const purchases = await all('purchase_invoices');
  const p = old || (legacy ? { date: line.date, vendor: legacy.name, description: legacy.note || '', category: line.category, amountIncl: line.incl, vatRate: category(line.category).vat } : { date: ymd(effectiveNow()), ...prefill });
  const cat0 = p.category || 'brandstof';
  const st = { rate: p.reverse ? 'eu' : String(p.vatRate ?? category(cat0).vat), vatTouched: !!old && p.vatAmount != null && Math.abs(calcVat(p.amountIncl, Number(p.vatRate || 0), true).vatAmount - p.vatAmount) > .011, catTouched: !!line || !!prefill.category };
  const admin = p.adminId || 'taxi';
  const dedu0 = p.deductible ?? (admin !== 'adab' && !category(cat0).novat);
  const more = !!(p.description || p.invoiceNumber || admin !== 'taxi' || (p.pct != null && p.pct !== 100) || p.invest || (old && p.deductible === false));

  // Laatst gebruikte categorie en btw per leverancier
  const known = new Map();
  for (const x of [...purchases].sort((a, b) => (a.date || '').localeCompare(b.date || ''))) if (x.vendor) known.set(x.vendor.trim().toLowerCase(), x);

  const sheet = openSheet({
    title: old || legacy ? 'Kostenpost' : 'Kosten boeken', cls: 'bx-cost',
    sub: legacy ? 'Uit de oude registratie. Kies het btw-tarief van de bon, dan telt de btw mee.' : '',
    html: `
      <input type="file" accept="image/*" data-file hidden />
      ${old || legacy ? '' : `<button type="button" class="btn secondary block bx-scan" data-scan>${icon('camera')} Bon scannen</button><div class="bx-scan-st" data-scanst hidden><i></i><span></span></div>`}
      <label class="ds-f"><span>Leverancier</span><input data-k="vendor" type="text" list="bx-vendors" autocomplete="off" placeholder="bijv. Shell" value="${escapeHTML(p.vendor || '')}" /></label>
      <datalist id="bx-vendors">${[...known.values()].reverse().slice(0, 60).map(x => `<option value="${escapeHTML(x.vendor)}"></option>`).join('')}</datalist>
      <div class="bx-two">
        <label class="ds-f"><span>Bedrag incl. btw</span><input data-k="amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${amountInput(p.amountIncl)}" /></label>
        <label class="ds-f"><span>Datum</span><input data-k="date" type="date" value="${escapeHTML(p.date || '')}" /></label>
      </div>
      <label class="ds-f"><span>Categorie</span><select data-k="category">${catOptions(cat0)}</select></label>
      <div class="ds-f"><span>Btw op de bon</span>${seg('rate', [[21, '21%'], [9, '9%'], [0, 'Geen'], ['eu', 'Verlegd']], st.rate)}</div>
      <label class="ds-f" data-vatrow><span>Btw-bedrag <em>klopt het niet met de bon? Pas het aan</em></span><input data-k="vat" type="text" inputmode="decimal" autocomplete="off" value="${st.vatTouched ? amountInput(p.vatAmount) : ''}" /></label>
      <div class="bx-calc" data-calc></div>
      <details class="bx-more" ${more ? 'open' : ''}><summary>Meer opties</summary>
        <label class="ds-f"><span>Omschrijving</span><input data-k="description" type="text" autocomplete="off" value="${escapeHTML(p.description || '')}" /></label>
        <div class="bx-two">
          <label class="ds-f"><span>Bon- of factuurnummer</span><input data-k="invoiceNumber" type="text" autocomplete="off" value="${escapeHTML(p.invoiceNumber || '')}" /></label>
          <label class="ds-f"><span>Zakelijk deel (%)</span><input data-k="pct" type="text" inputmode="decimal" autocomplete="off" value="${p.pct ?? 100}" /></label>
        </div>
        <div class="ds-f"><span>Voor</span>${seg('admin', Object.values(ADMINS).map(a => [a.id, a.label]), admin)}</div>
        ${tog('deductible', 'Btw terugvragen', 'Uit voor btw-vrij werk (Adab), horeca en privé', dedu0)}
        ${tog('invest', 'Afschrijven', `Voor spullen vanaf € ${MIN_INVESTERING} excl. btw die jaren meegaan`, !!p.invest)}
        <div class="bx-two" data-inv hidden>
          <label class="ds-f"><span>Aantal jaren (min. 5)</span><input data-k="years" type="text" inputmode="numeric" value="${p.invest?.years || 5}" /></label>
          <label class="ds-f"><span>Restwaarde</span><input data-k="residual" type="text" inputmode="decimal" value="${amountInput(p.invest?.residual || 0) || '0'}" /></label>
        </div>
      </details>
      ${old || legacy ? '<button type="button" class="bx-del" data-del>Verwijderen</button>' : ''}`,
    foot: '<button type="button" class="btn block" data-save>Opslaan</button>',
  });
  const { $, $$, close } = sheet, k = (n) => $(`[data-k="${n}"]`);
  let adm = admin;

  const collect = () => {
    const amount = parseAmount(k('amount').value), eu = st.rate === 'eu', rate = eu ? 0 : Number(st.rate);
    const auto = calcVat(amount, rate, true);
    const vat = eu || !rate ? 0 : st.vatTouched && k('vat').value.trim() ? parseAmount(k('vat').value) : auto.vatAmount;
    const rec = {
      ...(old || {}), id: old?.id || uid(), adminId: adm, date: k('date').value, vendor: k('vendor').value.trim(),
      description: k('description').value.trim(), category: k('category').value, invoiceNumber: k('invoiceNumber').value.trim(),
      amountIncl: round2(amount), vatAmount: round2(vat), amountExcl: round2(amount - vat), vatRate: rate,
      deductible: k('deductible').checked, pct: parseAmount(k('pct').value),
    };
    if (eu) rec.reverse = true; else delete rec.reverse;
    if (k('invest').checked) rec.invest = { years: Math.max(5, Math.round(parseAmount(k('years').value)) || 5), residual: round2(parseAmount(k('residual').value) || 0) }; else delete rec.invest;
    return rec;
  };
  const draw = () => {
    const r = collect(), c = category(r.category), box = $('[data-calc]');
    $$('[data-rate]').forEach(b => { const on = b.dataset.rate === st.rate; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    $$('[data-admin]').forEach(b => { const on = b.dataset.admin === adm; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    $('[data-vatrow]').hidden = ['0', 'eu'].includes(st.rate);
    $('[data-inv]').hidden = !k('invest').checked;
    k('deductible').disabled = !!c.novat;
    if (!st.vatTouched) k('vat').value = isFinite(r.vatAmount) && r.amountIncl > 0 ? amountInput(r.vatAmount) : '';
    if (!(r.amountIncl > 0) || !isFinite(r.vatAmount) || !isFinite(r.pct)) { box.innerHTML = ''; return; }
    const l = purchaseLine(r), years = r.invest?.years;
    box.innerHTML = `
      <div><span>Btw die je terugkrijgt</span><b class="blurred-amount">${fmtMoney(l.vat, true)}</b></div>
      <div><span>${years ? `Afschrijven in ${years} jaar` : 'Kosten in je boekhouding'}</span><b class="blurred-amount">${fmtMoney(l.cost, true)}</b></div>
      ${c.novat && r.vatAmount ? `<p>${c.id === 'horeca' ? 'Btw op eten en drinken is niet aftrekbaar. Van de kosten telt 80% mee voor de belasting.' : 'Deze btw is niet aftrekbaar.'}</p>` : ''}
      ${c.id === 'boete' ? '<p>Boetes zijn niet aftrekbaar voor de belasting. Ze staan wel in je overzicht.</p>' : ''}
      ${r.reverse ? '<p>Buitenlandse EU-factuur met “btw verlegd”: de app zet 21% btw in rubriek 4b en trekt die meteen weer af.</p>' : ''}
      ${!years && r.amountExcl >= MIN_INVESTERING && ['apparatuur', 'telefoon', 'overig'].includes(c.id) ? `<p>Gaat dit langer dan een jaar mee? Zet dan “Afschrijven” aan bij Meer opties.</p>` : ''}`;
  };
  const setCat = (id) => {
    k('category').value = id; const c = category(id);
    if (!old && st.rate !== 'eu') { st.rate = String(c.vat); st.vatTouched = false; }
    if (c.novat) k('deductible').checked = false; else if (!old) k('deductible').checked = adm !== 'adab';
  };
  sheet.root.addEventListener('input', (e) => {
    const key = e.target.dataset.k;
    if (key === 'vat') st.vatTouched = !!e.target.value.trim();
    if (key === 'vendor' && !old) {
      const prev = known.get(e.target.value.trim().toLowerCase());
      if (prev) { setCat(prev.category || 'overig'); st.rate = prev.reverse ? 'eu' : String(prev.vatRate ?? 21); if (prev.pct != null) k('pct').value = prev.pct; if (prev.deductible != null) k('deductible').checked = prev.deductible; st.catTouched = true; }
      else if (!st.catTouched) { const g = guessCategory(e.target.value); if (g !== 'overig') setCat(g); }
    }
    draw();
  });
  k('category').onchange = (e) => { st.catTouched = true; setCat(e.target.value); draw(); };
  $$('[data-rate]').forEach(b => { b.onclick = () => { st.rate = b.dataset.rate; st.vatTouched = false; draw(); }; });
  $$('[data-admin]').forEach(b => { b.onclick = () => { adm = b.dataset.admin; if (!category(k('category').value).novat) k('deductible').checked = adm !== 'adab'; draw(); }; });

  const file = $('[data-file]'), scanBtn = $('[data-scan]');
  if (scanBtn) {
    scanBtn.onclick = () => file.click();
    file.onchange = async () => {
      if (!file.files[0]) return;
      const box = $('[data-scanst]'), bar = box.querySelector('i'), txt = box.querySelector('span');
      box.hidden = false; scanBtn.disabled = true;
      try {
        const { ocrReceipt, parseReceiptText } = await import('./receipt-ocr.js');
        const r = parseReceiptText(await ocrReceipt(file.files[0], (m, v) => { txt.textContent = m; bar.style.width = Math.round((v || 0) * 100) + '%'; }));
        if (r.vendor) k('vendor').value = r.vendor;
        const cat = r.vendor && guessCategory(r.vendor) !== 'overig' ? guessCategory(r.vendor) : CATS.some(c => c.id === r.category) ? r.category : null;
        if (cat) { setCat(cat); st.catTouched = true; }
        if (r.date) k('date').value = r.date;
        if (r.totalAmount) k('amount').value = amountInput(r.totalAmount);
        if (r.vatRate != null) { st.rate = String(r.vatRate); st.vatTouched = !!r.vatAmount; if (r.vatAmount) k('vat').value = amountInput(r.vatAmount); }
        draw();
        txt.textContent = r.totalAmount ? 'Gelezen. Controleer bedrag, btw en datum met de bon.' : 'Bedrag niet gevonden, vul het zelf in.';
        bar.style.width = '100%';
      } catch (e) { txt.textContent = e.message || 'Scannen lukt niet, vul de bon zelf in.'; }
      finally { scanBtn.disabled = false; file.value = ''; }
    };
    if (scan) file.click();
  }

  const delBtn = $('[data-del]');
  if (delBtn) delBtn.onclick = async () => {
    if (!await confirmModal(`${p.vendor || 'Kostenpost'}, ${fmtMoney(p.amountIncl || 0, true)}. Dit kun je niet terugdraaien.`, { title: 'Kostenpost verwijderen?', confirmLabel: 'Verwijderen', danger: true })) return;
    await del(legacy ? 'taxi_expenses' : 'purchase_invoices', (legacy || old).id);
    ok('Kostenpost verwijderd'); close(); onSaved?.();
  };
  $('[data-save]').onclick = async () => {
    const r = collect();
    const stop = (key, m) => { const d = k(key).closest('details'); if (d) d.open = true; k(key).focus(); err(m); };
    if (!r.vendor) return stop('vendor', 'Vul een leverancier in');
    if (!(r.amountIncl > 0)) return stop('amount', 'Vul een geldig bedrag in');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return stop('date', 'Kies een datum');
    if (!isFinite(r.vatAmount) || r.vatAmount < 0 || r.vatAmount >= r.amountIncl) return stop('vat', 'Het btw-bedrag klopt niet');
    if (!(r.pct > 0 && r.pct <= 100)) return stop('pct', 'Het zakelijke deel ligt tussen 1 en 100');
    await put('purchase_invoices', r);
    if (legacy) await del('taxi_expenses', legacy.id);
    ok(`${escapeHTML(r.vendor)} geboekt, ${fmtMoney(r.amountIncl, true)}`); close(); onSaved?.(r);
  };
  draw();
  return sheet;
}

// ─── VASTE LASTEN ────────────────────────────────────────────────────────────
// Sjabloon in `taxi_expenses` (maand/week). Boeken maakt een echte kostenpost per maand.
export function openFixedSheet(e = null, { onSaved } = {}) {
  const cat0 = e ? (e.category || guessCategory(e.name)) : 'verzekering';
  let freq = e?.frequency || 'monthly', rate = String(e?.vatRate ?? category(cat0).vat);
  const { $, $$, close } = openSheet({
    title: e ? 'Vaste last' : 'Nieuwe vaste last', cls: 'bx-cost', sub: 'Je boekt hem elke maand met één tik.',
    html: `
      <label class="ds-f"><span>Naam</span><input data-k="name" type="text" autocomplete="off" placeholder="bijv. Taxiverzekering" value="${escapeHTML(e?.name || '')}" /></label>
      <div class="bx-two">
        <label class="ds-f"><span>Bedrag incl. btw</span><input data-k="amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${amountInput(e?.amount)}" /></label>
        <label class="ds-f"><span>Dag van de maand</span><input data-k="day" type="text" inputmode="numeric" autocomplete="off" value="${e?.day || 1}" /></label>
      </div>
      <div class="ds-f"><span>Hoe vaak</span>${seg('freq', [['monthly', 'Per maand'], ['weekly', 'Per week']], freq)}</div>
      <label class="ds-f"><span>Categorie</span><select data-k="category">${catOptions(cat0)}</select></label>
      <div class="ds-f"><span>Btw</span>${seg('rate', [[21, '21%'], [9, '9%'], [0, 'Geen']], rate)}</div>
      ${e ? '<button type="button" class="bx-del" data-del>Verwijderen</button>' : ''}`,
    foot: '<button type="button" class="btn block" data-save>Opslaan</button>',
  });
  const k = (n) => $(`[data-k="${n}"]`);
  const mark = () => { $$('[data-rate]').forEach(b => b.classList.toggle('active', b.dataset.rate === rate)); $$('[data-freq]').forEach(b => b.classList.toggle('active', b.dataset.freq === freq)); };
  $$('[data-rate]').forEach(b => { b.onclick = () => { rate = b.dataset.rate; mark(); }; });
  $$('[data-freq]').forEach(b => { b.onclick = () => { freq = b.dataset.freq; mark(); }; });
  let touched = !!e;
  k('category').onchange = () => { touched = true; rate = String(category(k('category').value).vat); mark(); };
  k('name').oninput = () => { if (touched) return; const g = guessCategory(k('name').value); if (g !== 'overig') { k('category').value = g; rate = String(category(g).vat); mark(); } };
  if (e) $('[data-del]').onclick = async () => {
    if (!await confirmModal('Al geboekte maanden blijven gewoon staan.', { title: `${e.name} stoppen?`, confirmLabel: 'Verwijderen', danger: true })) return;
    await del('taxi_expenses', e.id); ok('Vaste last verwijderd'); close(); onSaved?.();
  };
  $('[data-save]').onclick = async () => {
    const name = k('name').value.trim(), amount = round2(parseAmount(k('amount').value)), day = Math.round(parseAmount(k('day').value));
    if (!name) { k('name').focus(); return err('Vul een naam in'); }
    if (!(amount > 0)) { k('amount').focus(); return err('Vul een geldig bedrag in'); }
    if (!(day >= 1 && day <= 31)) { k('day').focus(); return err('De dag ligt tussen 1 en 31'); }
    await put('taxi_expenses', { ...(e || {}), id: e?.id || uid(), name, amount, frequency: freq, category: k('category').value, vatRate: Number(rate), day });
    ok('Vaste last opgeslagen'); close(); onSaved?.();
  };
}

// Alle nog niet geboekte vaste lasten van een maand ("2027-03") in één keer boeken
export async function bookFixed(data, ym) {
  const list = unbookedFixed(data, ym), [y, m] = ym.split('-').map(Number), last = lastDayOf(y, m - 1);
  for (const e of list) {
    const cat = e.category || guessCategory(e.name), rate = e.vatRate ?? category(cat).vat;
    const v = calcVat(fixedAmount(e, ym), rate, true);
    const date = `${ym}-${String(Math.min(e.day || 1, Number(last.slice(8)))).padStart(2, '0')}`;
    await put('purchase_invoices', { id: fixedId(e.id, ym), adminId: 'taxi', date, vendor: e.name, description: `Vaste last ${MONTHS[m - 1]}`, category: cat, invoiceNumber: '', vatRate: rate, ...v, deductible: !category(cat).novat, pct: 100, fixed: e.id });
  }
  if (list.length) ok(`${list.length} ${list.length === 1 ? 'vaste last' : 'vaste lasten'} geboekt in ${MONTHS[m - 1]}`);
  return list.length;
}
