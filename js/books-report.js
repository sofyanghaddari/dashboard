// Financieel rapport als pdf (A4): kerncijfers, grafiek, tabellen per bron en
// categorie, btw, winst & belasting en desgewenst alle regels erbij.
import { newPdf, fmtMoneyPDF as eur, drawCompanyLogo } from './pdf-kit.js';
import { ADMINS } from './company.js';
import { CHART_HEX, costNote, isCredit } from './books-workbook.js';
import {
  MONTHS, MONTHS_SHORT, CHANNELS, CHART_ORDER, channel, category, costLabel, chartKey, chartLabel,
  scoped, vatReturn, quarterLabel, profitLoss, taxEstimate, audit, position, invoiceStatus, yearOf, kmTotals, hoursTotal,
} from './ledger.js';
import { ymd, round2, fmtNum } from './utils.js';

const INK = [31, 35, 40], MED = [88, 93, 101], DIM = [128, 133, 141], LINE = [221, 223, 227], SOFT = [247, 244, 237], GOLD = [138, 106, 31], RED = [179, 38, 30], HEAD = [31, 42, 55];
const hex = (h) => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
const nlDate = (d) => d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '';
const dash = (v) => Math.abs(v) < .005 ? '–' : fmtNum(v, 2);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export async function buildReport(L, scope, { details = scope.kind !== 'jaar', today = ymd() } = {}) {
  const doc = await newPdf();
  const co = ADMINS.taxi, S = scoped(L, scope), full = scope.kind === 'jaar';
  const X0 = 16, X1 = 194, W = X1 - X0, BOTTOM = 276;
  let y = 0;
  const font = (style, size, color = INK) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };
  doc.setProperties({ title: `Financieel overzicht ${scope.label}`, author: co.naam, creator: co.naam });

  const newPage = () => {
    doc.addPage();
    font('bold', 8, MED); doc.text(co.naam, X0, 12);
    font('normal', 8, DIM); doc.text(`Financieel overzicht ${scope.label}`, X1, 12, { align: 'right' });
    doc.setDrawColor(...LINE); doc.setLineWidth(.25); doc.line(X0, 14.5, X1, 14.5);
    y = 24;
  };
  const need = (h) => { if (y + h > BOTTOM) newPage(); };
  // Titel wordt pas getekend als duidelijk is of het blok eronder nog op de pagina past
  let pending = null;
  const title = (t, sub, keep) => { pending = [t, sub]; if (keep) flush(keep); };
  const flush = (keep) => {
    if (!pending) return need(keep);
    need(keep + 4);
    const [t, sub] = pending; pending = null;
    font('bold', 12, GOLD); doc.text(t, X0, y);
    if (sub) { font('normal', 8, DIM); doc.text(sub, X1, y, { align: 'right' }); }
    y += 4;
  };

  // Tabel. cols: [{ t: kop, w: breedte, a: 'r' }]; rij: { c: [...], bold, total, dim, color, bar }
  const table = (cols, rows, { size = 8.5, rowH = 5.6 } = {}) => {
    const xs = []; let x = X0;
    for (const c of cols) { xs.push(x); x += c.w; }
    const headRow = () => {
      doc.setFillColor(...HEAD); doc.rect(X0, y, x - X0, 6.6, 'F');
      font('bold', size - .8, [255, 255, 255]);
      cols.forEach((c, i) => doc.text(c.t, c.a === 'r' ? xs[i] + c.w - 2 : xs[i] + 2, y + 4.4, { align: c.a === 'r' ? 'right' : 'left' }));
      y += 6.6;
    };
    // Korte tabellen blijven heel; lange lopen door met herhaalde kop
    const full = 6.6 + rowH * rows.length + 1;
    flush(full < 130 ? full : 6.6 + rowH * 4); headRow();
    rows.forEach((r, ri) => {
      const left = rows.length - ri; // laatste regels + totaal samen houden
      if (y + rowH > BOTTOM || (left === 3 && y + rowH * 3 + .6 > BOTTOM)) { newPage(); headRow(); }
      if (r.total) { doc.setFillColor(...SOFT); doc.rect(X0, y, x - X0, rowH + .6, 'F'); doc.setDrawColor(...INK); doc.setLineWidth(.3); doc.line(X0, y, x, y); }
      const base = y + rowH / 2 + size * .125;
      r.c.forEach((v, i) => {
        if (v == null || v === '') return;
        const c = cols[i];
        if (typeof v === 'object') { // { dot: kleur, t } of { bar: 0-1, color }
          if (v.bar != null) { const bw = c.w - 6; doc.setFillColor(...LINE); doc.roundedRect(xs[i] + 4, y + rowH / 2 - .9, bw, 1.8, .9, .9, 'F'); if (v.bar > .01) { doc.setFillColor(...v.color); doc.roundedRect(xs[i] + 4, y + rowH / 2 - .9, Math.max(1.8, bw * Math.min(1, v.bar)), 1.8, .9, .9, 'F'); } return; }
          doc.setFillColor(...v.dot); doc.roundedRect(xs[i] + 2, y + rowH / 2 - 1.2, 2.4, 2.4, .5, .5, 'F');
          font(r.total || r.bold ? 'bold' : 'normal', size); doc.text(v.t, xs[i] + 6.4, base); return;
        }
        const neg = c.a === 'r' && /^(€ )?-/.test(String(v));
        font(r.total || r.bold || c.b ? 'bold' : 'normal', size, r.color || (neg ? RED : r.dim || c.dim ? MED : INK));
        let t = String(v); const max = c.w - 3;
        if (doc.getTextWidth(t) > max) { while (t.length > 2 && doc.getTextWidth(t + '…') > max) t = t.slice(0, -1); t = t.trimEnd() + '…'; }
        doc.text(t, c.a === 'r' ? xs[i] + c.w - 2 : xs[i] + 2, base, { align: c.a === 'r' ? 'right' : 'left' });
      });
      y += rowH + (r.total ? .6 : 0);
      if (!r.total && ri < rows.length - 1) { doc.setDrawColor(...LINE); doc.setLineWidth(.15); doc.line(X0, y, x, y); }
    });
    y += 9;
  };

  // ── Kop ────────────────────────────────────────────────────────────────────
  doc.setFillColor(...HEAD); doc.rect(0, 0, 210, 36, 'F');
  drawCompanyLogo(doc, { ...co, logoGlyph: 'taxi' }, X0, 10, 15, [201, 167, 90], INK);
  font('bold', 20, [255, 255, 255]); doc.text('Financieel overzicht', X0 + 20, 17);
  font('normal', 12, [226, 205, 152]); doc.text(cap(scope.label), X0 + 20, 24);
  font('normal', 8, [196, 201, 208]);
  doc.text([co.naam, `${co.adres}, ${co.postcode}`, `KvK ${co.kvk}`, `Btw ${co.btw}`], X1, 12.5, { align: 'right', lineHeightFactor: 1.45 });
  y = 43;

  // ── Kerncijfers ────────────────────────────────────────────────────────────
  const pos = position(L, today);
  const kpi = [['Omzet excl. btw', S.omzet], ['Kosten', S.kosten], ['Resultaat', S.resultaat], ['Btw af te dragen', S.vat]];
  const kw = (W - 9) / 4;
  kpi.forEach(([l, v], i) => {
    const x = X0 + i * (kw + 3), hi = i === 2;
    doc.setFillColor(...(hi ? GOLD : SOFT)); doc.roundedRect(x, y, kw, 19, 1.8, 1.8, 'F');
    font('normal', 8, hi ? [245, 235, 210] : MED); doc.text(l, x + 4, y + 6.5);
    font('bold', 13, hi ? [255, 255, 255] : v < 0 ? RED : INK);
    const t = eur(v); let sz = 13; while (doc.getTextWidth(t) > kw - 7 && sz > 8) doc.setFontSize(sz -= .5);
    doc.text(t, x + 4, y + 14);
  });
  y += 24;
  const extra = [];
  if (S.loon) extra.push(`Loondienst netto ${eur(S.loon)} (geen omzet)`);
  if (pos.debiteuren) extra.push(`Nog te ontvangen van klanten ${eur(pos.debiteuren)}`);
  if (S.omzet > 0) extra.push(`Marge ${Math.round(S.resultaat / S.omzet * 100)}%`);
  if (extra.length) { font('normal', 8.5, MED); doc.text(extra.join('   ·   '), X0, y + 1); y += 5; }
  y += 6;

  // ── Grafiek ────────────────────────────────────────────────────────────────
  const multi = scope.months.length > 1;
  const byKey = {}; let labels = [], n = 0, cTitle = '';
  const put = (ch, i, v) => { const k = chartKey(ch); (byKey[k] ||= Array(n).fill(0))[i] += v; };
  if (multi) {
    n = scope.months.length; labels = scope.months.map(m => MONTHS_SHORT[m]); cTitle = 'Omzet per maand, per bron';
    for (const [ch, arr] of Object.entries(S.mon.excl)) scope.months.forEach((m, i) => put(ch, i, arr[m]));
  } else {
    n = new Date(L.year, scope.index + 1, 0).getDate(); labels = Array.from({ length: n }, (_, i) => String(i + 1)); cTitle = 'Ontvangen per dag, per bron';
    for (const e of S.entries) put(e.channel, Number(e.day.slice(8)) - 1, e.amount);
  }
  const keys = CHART_ORDER.filter(k => byKey[k]?.some(v => v > 0));
  if (keys.length) {
    title(cTitle, multi ? 'bedragen excl. btw' : 'zoals genoteerd op het dagscherm', 70);
    const top = y + 2, hgt = 46, x0 = X0 + 13, cw = (X1 - x0) / n, bw = Math.min(multi ? 9 : 4, cw * .68);
    const tot = Array.from({ length: n }, (_, i) => keys.reduce((s, k) => s + Math.max(0, byKey[k][i]), 0));
    const max = Math.max(...tot, 1), p = 10 ** Math.floor(Math.log10(max)), step = [.25, .5, 1, 2, 2.5].map(f => f * p).find(s => max / s <= 4.4) || p * 5, yMax = Math.ceil(max / step) * step;
    for (let v = 0; v <= yMax + 1e-6; v += step) {
      const ly = top + hgt - v / yMax * hgt;
      doc.setDrawColor(...(v ? LINE : [170, 175, 182])); doc.setLineWidth(v ? .15 : .3); doc.line(x0, ly, X1, ly);
      font('normal', 7, DIM); doc.text(fmtNum(v, step < 1 ? 1 : 0), x0 - 2, ly + 1, { align: 'right' });
    }
    for (let i = 0; i < n; i++) {
      const bx = x0 + i * cw + (cw - bw) / 2; let by = top + hgt;
      for (const k of keys) {
        const v = Math.max(0, byKey[k][i]); if (!v) continue;
        const h = v / yMax * hgt; by -= h;
        doc.setFillColor(...hex(CHART_HEX[k])); doc.rect(bx, by + .25, bw, Math.max(.3, h - .5), 'F');
      }
      font('normal', 7, MED); doc.text(labels[i], bx + bw / 2, top + hgt + 4.5, { align: 'center' });
      if (multi && n <= 12 && tot[i] > 0) { font('normal', 6.5, MED); doc.text(fmtNum(tot[i], 0), bx + bw / 2, by - 1.3, { align: 'center' }); }
    }
    y = top + hgt + 11;
    let lx = X0; font('normal', 8, MED);
    for (const k of keys) {
      const t = chartLabel(k), w = doc.getTextWidth(t) + 9;
      if (lx + w > X1) { lx = X0; y += 5; }
      doc.setFillColor(...hex(CHART_HEX[k])); doc.roundedRect(lx, y - 2.3, 2.6, 2.6, .5, .5, 'F');
      font('normal', 8, MED); doc.text(t, lx + 4, y); lx += w;
    }
    y += 11;
  }

  // ── Omzet per bron en kosten per categorie ─────────────────────────────────
  title('Omzet per bron');
  const inclOf = (ch) => round2(scope.months.reduce((s, m) => s + (S.mon.incl[ch]?.[m] || 0), 0));
  const maxO = Math.max(1, ...S.omzetList.map(([, v]) => v)), inclT = round2(S.omzetList.reduce((s, [ch]) => s + inclOf(ch), 0));
  table([{ t: 'Bron', w: 50 }, { t: '', w: 42 }, { t: 'Aandeel', w: 17, a: 'r', dim: 1 }, { t: 'Excl. btw', w: 24, a: 'r', b: 1 }, { t: 'Btw', w: 21, a: 'r' }, { t: 'Incl. btw', w: 24, a: 'r' }],
    S.omzetList.length ? [...S.omzetList.map(([ch, v]) => ({ c: [{ dot: hex(CHART_HEX[chartKey(ch)]), t: channel(ch).label }, { bar: v / maxO, color: hex(CHART_HEX[chartKey(ch)]) }, S.omzet ? Math.round(v / S.omzet * 100) + '%' : '', dash(v), dash(inclOf(ch) - v), dash(inclOf(ch))] })),
      { total: 1, c: ['Totaal', '', '', dash(S.omzet), dash(inclT - S.omzet), dash(inclT)] }] : [{ dim: 1, c: ['Geen omzet in deze periode'] }]);
  title('Kosten per categorie');
  const maxK = Math.max(1, ...S.kostenList.map(([, v]) => v));
  table([{ t: 'Categorie', w: 50 }, { t: '', w: 42 }, { t: 'Aandeel', w: 17, a: 'r', dim: 1 }, { t: 'Bedrag', w: 24, a: 'r', b: 1 }],
    S.kostenList.length ? [...S.kostenList.map(([k, v]) => ({ c: [costLabel(k), { bar: v / maxK, color: [120, 126, 135] }, S.kosten ? Math.round(v / S.kosten * 100) + '%' : '', dash(v)] })),
      { total: 1, c: ['Totaal', '', '', dash(S.kosten)] }] : [{ dim: 1, c: ['Geen kosten in deze periode'] }]);

  // ── Per maand ──────────────────────────────────────────────────────────────
  if (multi) {
    title('Per maand', 'excl. btw');
    table([{ t: 'Maand', w: 34 }, ...['Omzet', 'Kosten', 'Resultaat', 'Btw af te dragen', 'Loon netto'].map((t, i) => ({ t, w: 28.8, a: 'r', b: i === 2 }))], [
      ...scope.months.map(m => ({ c: [cap(MONTHS[m]), dash(S.mon.omzet[m]), dash(S.mon.kosten[m]), dash(S.mon.resultaat[m]), dash(S.mon.vatDue[m] - S.mon.vatVoor[m]), dash(S.mon.wage[m])] })),
      { total: 1, c: ['Totaal', dash(S.omzet), dash(S.kosten), dash(S.resultaat), dash(S.vat), dash(S.loon)] }]);
  }

  // ── Btw ────────────────────────────────────────────────────────────────────
  if (scope.kind !== 'maand') {
    const V = (full ? [0, 1, 2, 3] : [scope.index]).map(q => vatReturn(L, q));
    title('Btw-aangifte', 'hele euro\'s, zoals in te vullen bij Mijn Belastingdienst');
    const rub = [['1a', 'Hoog tarief 21%'], ['1b', 'Laag tarief 9%'], ['1c', 'Overige tarieven'], ['1d', 'Privégebruik'], ['1e', '0% of verlegd'], ['4b', 'Diensten uit de EU']].filter(([k]) => ['1a', '1b'].includes(k) || V.some(v => v.r[k].base || v.r[k].vat));
    const z = (v) => v ? fmtNum(v, 0) : '–';
    if (full) {
      const w = 21.5, f = (k, key) => V.map(v => z(key ? v.fill[k][key] : v.fill[k]));
      table([{ t: '', w: 10 }, { t: 'Rubriek', w: 60 }, ...V.map((v, i) => ({ t: `K${i + 1}`, w, a: 'r' })), { t: 'Jaar', w: 22, a: 'r', b: 1 }], [
        ...rub.flatMap(([k, t]) => [
          ...(k === '1d' ? [] : [{ c: [k, `${t}, omzet`, ...f(k, 'base'), z(V.reduce((s, v) => s + v.fill[k].base, 0))] }]),
          ...(k === '1e' ? [] : [{ c: [k === '1d' ? k : '', k === '1d' ? t : `${t}, btw`, ...f(k, 'vat'), z(V.reduce((s, v) => s + v.fill[k].vat, 0))] }]),
        ]),
        { c: ['5a', 'Verschuldigde btw', ...f('5a'), z(V.reduce((s, v) => s + v.fill['5a'], 0))] },
        { c: ['5b', 'Voorbelasting', ...f('5b'), z(V.reduce((s, v) => s + v.fill['5b'], 0))] },
        { total: 1, c: ['', 'Te betalen', ...f('total'), z(V.reduce((s, v) => s + v.fill.total, 0))] },
        { dim: 1, c: ['', 'Aangeven en betalen uiterlijk', ...V.map(v => nlDate(v.deadline).slice(0, 5) + '-' + nlDate(v.deadline).slice(8)), ''] },
        { dim: 1, c: ['', 'Ingediend', ...V.map(v => v.filed ? nlDate(v.filed.filedAt).slice(0, 5) : '–'), ''] },
      ]);
    } else {
      const v = V[0];
      table([{ t: '', w: 12 }, { t: 'Rubriek', w: 74 }, { t: 'Omzet', w: 30, a: 'r' }, { t: 'Btw', w: 30, a: 'r', b: 1 }], [
        ...rub.map(([k, t]) => ({ c: [k, t, z(v.fill[k].base), z(v.fill[k].vat)] })),
        { c: ['5a', 'Verschuldigde btw', '', z(v.fill['5a'])] }, { c: ['5b', 'Voorbelasting', '', z(v.fill['5b'])] },
        { total: 1, c: ['', `${v.fill.total >= 0 ? 'Te betalen' : 'Terug te vragen'} uiterlijk ${nlDate(v.deadline)}`, '', z(v.fill.total)] }]);
    }
  }

  // ── Winst & belasting ──────────────────────────────────────────────────────
  if (full) {
    const pl = profitLoss(L), t = taxEstimate(L, pl);
    title('Van winst naar belasting', `schatting, tarieven ${L.f.year}`);
    const r = [[`Winst uit onderneming ${L.year}`, pl.winst, 'b']];
    if (pl.beperkt) r.push(['Bij: beperkt aftrekbare kosten (eten, boetes)', pl.beperkt]);
    if (pl.bijtelling) r.push(['Bij: privégebruik auto', pl.bijtelling]);
    if (t.kia) r.push(['Af: kleinschaligheidsinvesteringsaftrek', -t.kia]);
    r.push([`Af: zelfstandigenaftrek${L.fy.urencriterium ? '' : ' (urencriterium niet gehaald)'}`, -t.za], ['Af: mkb-winstvrijstelling 12,7%', -t.mkb], ['Belastbare winst', t.belastbareWinst, 'b']);
    if (t.wages.gross) r.push([`Loon uit loondienst${t.wages.source === 'netto' ? ' (let op: netto, bruto onbekend)' : ''}`, t.wages.gross]);
    r.push(['Inkomstenbelasting box 1', t.ib], ['Af: heffingskortingen', -t.kortingen]);
    if (t.loonheffing) r.push(['Af: al ingehouden loonheffing', -t.loonheffing]);
    r.push(['Bijdrage Zorgverzekeringswet', t.zvw]);
    table([{ t: '', w: 120 }, { t: 'Bedrag', w: 36, a: 'r' }], [...r.map(([a, v, b]) => ({ bold: b, c: [a, dash(round2(v))] })), { total: 1, c: [t.teBetalen >= 0 ? 'Geschat te betalen' : 'Geschat terug te krijgen', dash(round2(Math.abs(t.teBetalen)))] }]);
    y -= 4; font('normal', 7.5, DIM);
    doc.text(doc.splitTextToSize('Schatting voor één persoon onder de AOW-leeftijd, zonder partner, eigen woning of andere aftrekposten. De zelfstandigenaftrek geldt alleen bij minimaal 1.225 uur per jaar in de onderneming.', W), X0, y); y += 12;
  }

  // ── Openstaande facturen ───────────────────────────────────────────────────
  const invs = (L.data.invoices || []).filter(i => yearOf(i.date) === L.year && scope.months.includes(Number(i.date.slice(5, 7)) - 1)).sort((a, b) => a.date.localeCompare(b.date));
  const invRows = details ? invs : invs.filter(i => i.status !== 'betaald');
  if (invRows.length) {
    title(details ? 'Verkoopfacturen' : 'Openstaande facturen');
    table([{ t: 'Nummer', w: 34 }, { t: 'Datum', w: 21 }, { t: 'Klant', w: 56 }, { t: 'Excl. btw', w: 23, a: 'r' }, { t: 'Incl. btw', w: 23, a: 'r', b: 1 }, { t: 'Status', w: 21 }], [
      ...invRows.map(i => { const st = invoiceStatus(i, today); return { c: [i.number, nlDate(i.date), i.client?.name || '', dash(i.totalExcl || 0), dash(i.totalIncl || 0), isCredit(i) ? 'Credit' : i.creditedBy ? 'Gecrediteerd' : st === 'betaald' ? 'Betaald' : st === 'te-laat' ? 'Vervallen' : 'Open'] }; }),
      { total: 1, c: ['Totaal', '', '', dash(round2(invRows.reduce((s, i) => s + (i.totalExcl || 0), 0))), dash(round2(invRows.reduce((s, i) => s + (i.totalIncl || 0), 0)))] }], { size: 8 });
  }

  if (details) {
    // ── Per dag ──────────────────────────────────────────────────────────────
    const days = new Map();
    for (const e of S.entries) { const d = days.get(e.day) || {}; d[e.channel] = round2((d[e.channel] || 0) + e.amount); days.set(e.day, d); }
    const used = [...CHANNELS.map(c => c.id), 'taxi'].filter(id => [...days.values()].some(d => d[id]));
    if (used.length) {
      title('Inkomen per dag', 'ontvangen bedragen zoals genoteerd');
      const cw = Math.min(30, (W - 26 - 24) / used.length), short = { schiphol: 'Schiphol', ns: 'NS', adab: 'Adab', cash: 'Cash', overig: 'Overig', taxi: 'Taxi' };
      const list = [...days.keys()].sort(), cs = (f) => round2(list.reduce((s, d) => s + f(days.get(d)), 0));
      table([{ t: 'Datum', w: 26 }, ...used.map(id => ({ t: short[id] || channel(id).label, w: cw, a: 'r' })), { t: 'Totaal', w: 24, a: 'r', b: 1 }], [
        ...list.map(day => { const d = days.get(day); return { c: [`${new Date(day + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'short' })} ${nlDate(day).slice(0, 5)}`, ...used.map(id => dash(d[id] || 0)), dash(round2(used.reduce((s, id) => s + (d[id] || 0), 0)))] }; }),
        { total: 1, c: ['Totaal', ...used.map(id => dash(cs(d => d[id] || 0))), dash(cs(d => used.reduce((s, id) => s + (d[id] || 0), 0)))] }], { size: 8, rowH: 5.2 });
    }
    // ── Kostenregels ─────────────────────────────────────────────────────────
    if (S.costs.length) {
      title('Kosten, alle posten');
      table([{ t: 'Datum', w: 20 }, { t: 'Leverancier', w: 44 }, { t: 'Categorie', w: 42 }, { t: 'Excl. btw', w: 24, a: 'r' }, { t: 'Btw', w: 22, a: 'r' }, { t: 'Incl. btw', w: 26, a: 'r', b: 1 }], [
        ...S.costs.map(c => ({ c: [nlDate(c.date), c.party + (costNote(c) ? ' *' : ''), category(c.category).label, dash(c.excl), dash(c.vatPaid), dash(c.incl)] })),
        { total: 1, c: ['Totaal', '', '', dash(round2(S.costs.reduce((s, c) => s + c.excl, 0))), dash(round2(S.costs.reduce((s, c) => s + c.vatPaid, 0))), dash(round2(S.costs.reduce((s, c) => s + c.incl, 0)))] }], { size: 8, rowH: 5.2 });
      const notes = S.costs.filter(costNote);
      if (notes.length) {
        y -= 4; font('normal', 7.5, DIM);
        for (const c of notes.slice(0, 25)) { if (y > 281) newPage(); font('normal', 7.5, DIM); doc.text(`* ${c.party}, ${nlDate(c.date)}: ${costNote(c)}`, X0, y); y += 3.8; }
        y += 8;
      }
    }
  }

  // ── Kilometers, uren en controle ───────────────────────────────────────────
  if (full) {
    const k = kmTotals(L), h = hoursTotal(L);
    if (k.zakelijk || h) {
      title('Kilometers en uren', '', 24);
      font('normal', 9, MED); doc.text(`Zakelijk ${fmtNum(k.zakelijk, 0)} km   ·   privé ${fmtNum(k.prive, 0)} km   ·   ${fmtNum(h, 1).replace(',0', '')} uur geregistreerd (norm zelfstandigenaftrek: 1.225)`, X0, y + 2); y += 13;
    }
    const list = audit(L, today).filter(a => a.level !== 'tip');
    if (list.length) {
      title('Nog na te lopen', '', 30);
      for (const a of list) {
        font('normal', 8, MED); const tx = doc.splitTextToSize(a.text, W - 7);
        need(7 + tx.length * 3.8);
        doc.setFillColor(...(a.level === 'fout' ? RED : [214, 158, 46])); doc.circle(X0 + 1.5, y + .9, 1.1, 'F');
        font('bold', 8.5); doc.text(a.title, X0 + 6, y + 2);
        font('normal', 8, MED); doc.text(tx, X0 + 6, y + 6, { lineHeightFactor: 1.3 }); y += 6 + tx.length * 3.8 + 2;
      }
    }
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE); doc.setLineWidth(.25); doc.line(X0, 284, X1, 284);
    font('normal', 7.5, DIM);
    doc.text(`Gemaakt op ${nlDate(today)} uit eigen administratie`, X0, 289);
    doc.text(`Pagina ${p} van ${pages}`, X1, 289, { align: 'right' });
  }
  return doc.output('blob');
}
