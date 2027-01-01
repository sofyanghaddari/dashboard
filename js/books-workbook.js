// Excel-werkmap van de boekhouding. Geen DOM: krijgt grootboek + periode, geeft Workbook terug.
import { Workbook, ref, colName } from './xlsx.js';
import { ADMINS } from './company.js';
import {
  MONTHS, MONTHS_SHORT, CHANNELS, ALL_CHANNELS, CHART_ORDER, channel, category, costLabel, chartLabel, chartKey, isDriving,
  scoped, vatReturn, quarterLabel, profitLoss, taxEstimate, audit, position, kmTotals, hoursTotal, invoiceStatus, pad2, yearOf,
} from './ledger.js';
import { ymd, round2 } from './utils.js';
import { URENCRITERIUM } from './fiscal.js';

// Zelfde kleuren als de grafieken in de app (licht thema)
export const CHART_HEX = {
  taxi: '8A6A1F', uber: '257DE0', schiphol: 'F47230', bolt: '00B894', ns: 'F2A600',
  adab: 'EE7FAC', cash: '008A17', loon: '6A4CE2', olijf: 'EC4647', overig: '8B9099',
};
const nlDate = (d) => d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '';
const STATUS = { betaald: 'Betaald', 'te-laat': 'Vervallen', open: 'Open' };
const SRC = { dag: 'Dagregistratie', factuur: 'Factuur', afrekening: 'Platformafrekening' };
const WEEKDAY = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
export const isCredit = (inv) => Number(inv.totalIncl || 0) < 0;

export function costNote(c) {
  const n = [];
  if (c.noVat) n.push('btw-uitsplitsing ontbreekt');
  if (c.eu) n.push('btw verlegd (EU), rubriek 4b');
  if (!c.deductible && c.vatPaid) n.push('btw niet aftrekbaar');
  if (c.pct < 1) n.push(`${Math.round(c.pct * 100)}% zakelijk`);
  if (c.invest) n.push(`investering, afschrijven in ${c.invest.years} jaar`);
  const ib = category(c.category).ib;
  if (ib === 0) n.push('niet aftrekbaar');
  else if (ib) n.push(`voor ${Math.round(ib * 100)}% aftrekbaar`);
  return n.join('; ');
}

export function buildWorkbook(L, scope, today = ymd()) {
  const co = ADMINS.taxi, S = scoped(L, scope), full = scope.kind === 'jaar';
  const wb = new Workbook({ title: `Boekhouding ${scope.label}`, author: co.naam });
  const multi = scope.months.length > 1;

  const banner = (ws, title, sub) => {
    ws.row([{ v: title, s: 'title mid' }], { h: 32 });
    ws.row([{ v: sub, s: 'dim' }]);
    ws.gap(10);
  };
  // Kop: vanaf `rightFrom` rechts uitgelijnd (bedragen), behalve kolommen in `left`
  const head = (ws, labels, rightFrom = 1, h = 22, left = []) => ws.row(labels.map((v, i) => ({ v, s: 'head' + (left.includes(i) ? ' indent' : i >= rightFrom ? ' right' : '') })), { h });
  const sumF = (c, r1, r2) => `SUM(${ref(c, r1)}:${ref(c, r2)})`;

  // ── Overzicht ──────────────────────────────────────────────────────────────
  const ov = wb.sheet('Overzicht', { cols: [27, 15, 15, 15, 15, 15, 15], tab: '8A6A1F', onePage: true });
  banner(ov, `Financieel overzicht ${scope.label}`, `${co.naam}  ·  KvK ${co.kvk}  ·  Btw ${co.btw}  ·  gemaakt op ${nlDate(today)}`);
  const kpiL = ov.row([]), kpiV = ov.row([], { h: 28 });
  ov.gap(14);

  let chartRow = null, monTot = null;
  if (multi) {
    ov.row([{ v: 'Per maand', s: 'h2' }], { h: 22 });
    const h = head(ov, ['Maand', 'Omzet excl. btw', 'Kosten', 'Resultaat', 'Btw af te dragen', 'Loon (netto)', 'Resultaat t/m']);
    const first = ov.n;
    let run = 0;
    for (const m of scope.months) {
      const r = ov.n, o = S.mon.omzet[m], k = S.mon.kosten[m];
      run = round2(run + o - k);
      ov.row([
        { v: MONTHS[m][0].toUpperCase() + MONTHS[m].slice(1), s: 'line' }, { v: o, s: 'money line' }, { v: k, s: 'money line' },
        { f: `${ref(1, r)}-${ref(2, r)}`, v: round2(o - k), s: 'money line bold' },
        { v: round2(S.mon.vatDue[m] - S.mon.vatVoor[m]), s: 'money line' }, { v: S.mon.wage[m], s: 'money line' },
        { f: `SUM(${ref(3, first).replace(/(\D+)(\d+)/, '$1$$$2')}:${ref(3, r)})`, v: run, s: 'money line dim' },
      ]);
    }
    const last = ov.n - 1;
    monTot = ov.row([{ v: 'Totaal', s: 'total' }, ...[S.omzet, S.kosten, S.resultaat, S.vat, S.loon].map((v, i) => ({ f: sumF(i + 1, first, last), v, s: 'money total' })), { v: '', s: 'total' }], { h: 20 });
    ov.gap(14);
    chartRow = ov.n;
    for (let i = 0; i < 15; i++) ov.row([], { h: 17 });
    const a = (c) => `Overzicht!$${colName(c)}$${first + 1}:$${colName(c)}$${last + 1}`;
    ov.chart({
      title: 'Omzet en kosten per maand (excl. btw)', at: [0, chartRow, 7, chartRow + 14], cats: a(0), catCache: scope.months.map(m => MONTHS[m][0].toUpperCase() + MONTHS[m].slice(1)),
      series: [
        { name: 'Omzet', nameRef: `Overzicht!$B$${h + 1}`, vals: a(1), color: '257DE0', cache: scope.months.map(m => S.mon.omzet[m]) },
        { name: 'Kosten', nameRef: `Overzicht!$C$${h + 1}`, vals: a(2), color: 'F47230', cache: scope.months.map(m => S.mon.kosten[m]) },
      ],
    });
  }

  ov.row([{ v: 'Omzet per bron', s: 'h2' }], { h: 22 });
  head(ov, ['Bron', 'Excl. btw', 'Btw', 'Incl. btw', 'Aandeel']);
  let f1 = ov.n;
  const totRow1 = f1 + Math.max(1, S.omzetList.length);
  for (const [ch, excl] of S.omzetList) {
    const incl = round2(scope.months.reduce((s, m) => s + (S.mon.incl[ch]?.[m] || 0), 0)), r = ov.n;
    ov.row([{ v: channel(ch).label, s: 'line' }, { v: excl, s: 'money line' }, { v: round2(incl - excl), s: 'money line' }, { f: `${ref(1, r)}+${ref(2, r)}`, v: incl, s: 'money line' },
      { f: `IF(${ref(1, totRow1)}=0,0,${ref(1, r)}/${ref(1, totRow1)})`, v: S.omzet ? excl / S.omzet : 0, s: 'pct line dim' }]);
  }
  if (!S.omzetList.length) ov.row([{ v: 'Geen omzet in deze periode', s: 'dim line' }, ...[1, 2, 3, 4].map(() => ({ v: '', s: 'line' }))]);
  const inclTot = round2(S.inclList.reduce((s, [, v]) => s + v, 0));
  const omzetRow = ov.row([{ v: 'Totaal omzet', s: 'total' }, { f: sumF(1, f1, ov.n - 1), v: S.omzet, s: 'money total' }, { f: sumF(2, f1, ov.n - 1), v: round2(inclTot - S.omzet), s: 'money total' }, { f: sumF(3, f1, ov.n - 1), v: inclTot, s: 'money total' }, { v: '', s: 'total' }], { h: 20 });
  if (S.loon) ov.row([{ v: 'Loondienst (netto, geen omzet)', s: 'dim italic' }, null, null, { v: S.loon, s: 'money dim italic' }]);
  ov.gap(14);

  ov.row([{ v: 'Kosten per categorie', s: 'h2' }], { h: 22 });
  head(ov, ['Categorie', 'Bedrag', 'Aandeel']);
  f1 = ov.n;
  const totRow2 = f1 + Math.max(1, S.kostenList.length);
  for (const [k, v] of S.kostenList) ov.row([{ v: costLabel(k), s: 'line' }, { v, s: 'money line' }, { f: `IF(${ref(1, totRow2)}=0,0,${ref(1, ov.n)}/${ref(1, totRow2)})`, v: S.kosten ? v / S.kosten : 0, s: 'pct line dim' }]);
  if (!S.kostenList.length) ov.row([{ v: 'Geen kosten in deze periode', s: 'dim line' }, { v: '', s: 'line' }, { v: '', s: 'line' }]);
  const kostenRow = ov.row([{ v: 'Totaal kosten', s: 'total' }, { f: sumF(1, f1, ov.n - 1), v: S.kosten, s: 'money total' }, { v: '', s: 'total' }], { h: 20 });

  // KPI-blok bovenaan verwijst naar de totalen hieronder
  const pos = position(L, today);
  const kpis = [
    ['Omzet excl. btw', ref(1, omzetRow), S.omzet], ['Kosten', ref(1, kostenRow), S.kosten],
    ['Resultaat', `${ref(1, omzetRow)}-${ref(1, kostenRow)}`, S.resultaat],
    ['Btw af te dragen', monTot != null ? ref(4, monTot) : null, S.vat], ['Nog te ontvangen', null, pos.debiteuren],
  ];
  const cols = [0, 1, 2, 3, 4];
  ov.rows[kpiL].cells = cols.map(i => ({ v: kpis[i][0], s: 'card small dim' + (i ? ' right' : '') }));
  ov.rows[kpiV].cells = cols.map(i => ({ ...(kpis[i][1] ? { f: kpis[i][1] } : {}), v: kpis[i][2], s: 'card bold mid euro' + (i ? '' : ' indent') }));
  ov.rows[kpiV].cells[0].s = 'card bold mid euro';

  // ── Matrix per maand ───────────────────────────────────────────────────────
  const matrix = (ws, title, entries, labelOf) => {
    ws.row([{ v: title, s: 'h2' }], { h: 22 });
    head(ws, ['', ...scope.months.map(m => MONTHS_SHORT[m]), 'Totaal']);
    const a = ws.n, M = scope.months.length;
    for (const [k, arr] of entries) {
      const r = ws.n, vals = scope.months.map(m => arr[m]);
      ws.row([{ v: labelOf(k), s: 'line' }, ...vals.map(v => ({ v, s: 'money line' })), { f: `SUM(${ref(1, r)}:${ref(M, r)})`, v: round2(vals.reduce((s, v) => s + v, 0)), s: 'money line bold' }]);
    }
    const colTot = (i) => round2(entries.reduce((s, [, arr]) => s + arr[scope.months[i]], 0));
    const t = scope.months.map((_, i) => colTot(i));
    ws.row([{ v: 'Totaal', s: 'total' }, ...t.map((v, i) => ({ f: sumF(i + 1, a, ws.n - 1), v, s: 'money total' })), { f: sumF(M + 1, a, ws.n - 1), v: round2(t.reduce((s, v) => s + v, 0)), s: 'money total' }], { h: 20 });
    return a;
  };
  const order = (o) => ALL_CHANNELS.map(c => c.id).filter(id => o[id] && scope.months.some(m => o[id][m])).map(id => [id, o[id]]);
  const mcols = [27, ...scope.months.map(() => multi && full ? 11 : 14), 13];
  if (multi) {
    const im = wb.sheet('Inkomen per maand', { cols: mcols, landscape: true, freeze: [3, 1], tab: '257DE0', onePage: true });
    banner(im, `Inkomen per maand ${scope.label}`, 'Omzet per bron. Loondienst staat apart: dat is inkomen, geen omzet.');
    const ex = order(S.mon.excl), ic = order(S.mon.incl);
    if (ex.length) {
      const a = matrix(im, 'Omzet exclusief btw', ex, k => channel(k).label);
      const hr = a - 1, lastC = colName(scope.months.length);
      im.gap(12);
      matrix(im, 'Omzet inclusief btw', ic, k => channel(k).label);
      if (S.loon) { im.gap(12); matrix(im, 'Loondienst (netto ontvangen)', [['loon', S.mon.wage]], k => channel(k).label); }
      im.gap(12);
      const top = im.n;
      const cRow = (i) => `'Inkomen per maand'!$B$${a + i + 1}:$${lastC}$${a + i + 1}`;
      im.chart({
        title: 'Omzet per maand, per bron (excl. btw)', stacked: true, at: [0, top, Math.min(mcols.length, 12), top + 17],
        cats: `'Inkomen per maand'!$B$${hr + 1}:$${lastC}$${hr + 1}`, catCache: scope.months.map(m => MONTHS_SHORT[m]),
        series: ex.map(([id, arr], i) => ({ id, i, arr })).sort((p, q) => CHART_ORDER.indexOf(chartKey(p.id)) - CHART_ORDER.indexOf(chartKey(q.id)))
          .map(({ id, i, arr }) => ({ name: channel(id).label, nameRef: `'Inkomen per maand'!$A$${a + i + 1}`, vals: cRow(i), color: CHART_HEX[chartKey(id)], cache: scope.months.map(m => arr[m]) })),
      });
    } else im.row([{ v: 'Geen omzet in deze periode', s: 'dim' }]);
  }

  // ── Per dag ────────────────────────────────────────────────────────────────
  const days = new Map();
  for (const e of S.entries) { const d = days.get(e.day) || {}; d[e.channel] = round2((d[e.channel] || 0) + e.amount); days.set(e.day, d); }
  const dayMeta = new Map(S.days.map(d => [d.id.slice(4), d]));
  for (const k of dayMeta.keys()) if (!days.has(k)) days.set(k, {});
  if (days.size) {
    const used = [...CHANNELS.map(c => c.id), 'taxi'].filter(id => [...days.values()].some(d => d[id]));
    const hasH = S.days.some(d => d.hours), hasK = S.days.some(d => d.km);
    const pd = wb.sheet('Per dag', { cols: [12, 6, ...used.map(() => 13), 14, ...(hasH ? [8] : []), ...(hasK ? [9] : [])], freeze: [5, 2], landscape: used.length > 4, tab: '257DE0', repeat: 3 });
    banner(pd, `Inkomen per dag ${scope.label}`, 'Wat je per dag en per bron hebt genoteerd (ontvangen bedrag, na aftrek van platformcommissie).');
    head(pd, ['Datum', 'Dag', ...used.map(id => channel(id).label), 'Totaal', ...(hasH ? ['Uren'] : []), ...(hasK ? ['Km'] : [])], 2, 32);
    const totAt = pd.row([]), a = pd.n, nU = used.length, list = [...days.keys()].sort();
    let pm = null, band = false;
    for (const day of list) {
      if (day.slice(0, 7) !== pm) { pm = day.slice(0, 7); band = !band; }
      const d = days.get(day), meta = dayMeta.get(day) || {}, r = pd.n, b = band ? '' : ' band';
      const tot = round2(used.reduce((s, id) => s + (d[id] || 0), 0));
      pd.row([{ v: day, s: 'date line' + b }, { v: WEEKDAY[new Date(day + 'T12:00:00').getDay()], s: 'dim line' + b }, ...used.map(id => ({ v: d[id] || 0, s: 'money line' + b })),
        { f: `SUM(${ref(2, r)}:${ref(1 + nU, r)})`, v: tot, s: 'money line bold' + b }, ...(hasH ? [{ v: Number(meta.hours) || 0, s: 'dec1 line' + b }] : []), ...(hasK ? [{ v: Number(meta.km) || 0, s: 'int line' + b }] : [])]);
    }
    const z = pd.n - 1, cs = (f) => round2(list.reduce((s, day) => s + f(day), 0));
    const tot = [...used.map(id => cs(day => days.get(day)[id] || 0)), cs(day => used.reduce((s, id) => s + (days.get(day)[id] || 0), 0)), ...(hasH ? [cs(d => Number(dayMeta.get(d)?.hours) || 0)] : []), ...(hasK ? [cs(d => Number(dayMeta.get(d)?.km) || 0)] : [])];
    pd.rows[totAt].cells = [{ v: 'Totaal', s: 'sub' }, { v: '', s: 'sub' }, ...tot.map((v, i) => ({ f: `SUBTOTAL(9,${ref(i + 2, a)}:${ref(i + 2, z)})`, v, s: `sub ${hasH && i === nU + 1 ? 'dec1' : i > nU ? 'int' : 'money'}` }))];
  }

  // ── Omzetregels ────────────────────────────────────────────────────────────
  const listSheet = (name, title, sub, colsW, labels, rightFrom, rows, totals, tab, left = [], opts = {}) => {
    const ws = wb.sheet(name, { cols: colsW, freeze: [5, 1], landscape: true, tab, repeat: 3, ...opts });
    banner(ws, title, sub);
    head(ws, labels, rightFrom, 32, left);
    const tr = ws.row([]), a = ws.n;
    rows.forEach((cells, i) => ws.row(cells.map(c => ({ ...c, s: `${c.s || ''} line${i % 2 ? ' band' : ''}`.trim() }))));
    if (!rows.length) ws.row([{ v: 'Geen regels in deze periode', s: 'dim' }]);
    const z = Math.max(a, ws.n - 1);
    ws.rows[tr].cells = labels.map((_, i) => totals[i] != null ? { f: `SUBTOTAL(9,${ref(i, a)}:${ref(i, z)})`, v: totals[i], s: 'sub money' } : { v: i === 0 ? 'Totaal' : '', s: 'sub' });
    return ws;
  };
  const tot = (list, f) => round2(list.reduce((s, x) => s + (Number(f(x)) || 0), 0));
  const inc = S.income.filter(x => !x.wage);
  listSheet('Omzet', `Omzet ${scope.label}`, 'Elke regel die meetelt als omzet. Dagregels "via factuur" staan hier niet dubbel: daarvoor telt de factuur.',
    [12, 20, 17, 26, 34, 16, 13, 7, 11, 13, 11, 12, 13, 11],
    ['Datum', 'Bron', 'Soort', 'Klant', 'Omschrijving', 'Factuurnr.', 'Omzet excl. btw', 'Btw %', 'Btw', 'Totaal incl. btw', 'Waarvan fooi', 'Commissie', 'Ontvangen', 'Status'], 6,
    inc.map(x => [
      { v: x.date, s: 'date' }, { v: channel(x.channel).label }, { v: SRC[x.src], s: 'dim' }, { v: x.party }, { v: x.desc }, { v: x.ref },
      { v: x.excl, s: 'money' }, { v: x.rate, s: 'rate' }, { v: x.vat, s: 'money' }, { v: x.incl, s: 'money bold' }, { v: x.tips, s: 'money' }, { v: x.commission, s: 'money' }, { v: x.received, s: 'money' },
      { v: x.src === 'factuur' ? STATUS[x.status] : 'Ontvangen', s: (x.status === 'te-laat' ? 'red' : 'dim') + ' indent' },
    ]),
    { 6: tot(inc, x => x.excl), 8: tot(inc, x => x.vat), 9: tot(inc, x => x.incl), 10: tot(inc, x => x.tips), 11: tot(inc, x => x.commission), 12: tot(inc, x => x.received) }, '257DE0', [13]);

  // ── Kosten ─────────────────────────────────────────────────────────────────
  listSheet('Kosten', `Kosten ${scope.label}`, 'Alle geboekte kosten met btw. "Kosten" is wat ten laste van je winst komt (investeringen via afschrijving).',
    [12, 24, 23, 32, 16, 13, 7, 11, 13, 13, 13, 38],
    ['Datum', 'Leverancier', 'Categorie', 'Omschrijving', 'Bonnr.', 'Excl. btw', 'Btw %', 'Btw', 'Incl. btw', 'Aftrekbare btw', 'Kosten', 'Opmerking'], 5,
    S.costs.map(c => [
      { v: c.date, s: 'date' }, { v: c.party }, { v: category(c.category).label }, { v: c.desc }, { v: c.ref },
      { v: c.excl, s: 'money' }, { v: c.rate, s: 'rate' }, { v: c.vatPaid, s: 'money' }, { v: c.incl, s: 'money bold' }, { v: c.vat, s: 'money' }, { v: c.invest ? 0 : c.cost, s: 'money' }, { v: costNote(c), s: (c.noVat ? 'red' : 'dim') + ' indent' },
    ]),
    { 5: tot(S.costs, c => c.excl), 7: tot(S.costs, c => c.vatPaid), 8: tot(S.costs, c => c.incl), 9: tot(S.costs, c => c.vat), 10: tot(S.costs, c => c.invest ? 0 : c.cost) }, 'F47230', [11]);
  if (multi && S.kostenList.length) {
    const km = wb.sheet('Kosten per maand', { cols: mcols, landscape: true, freeze: [3, 1], tab: 'F47230', onePage: true });
    banner(km, `Kosten per maand ${scope.label}`, 'Kosten zoals ze in de winst-en-verliesrekening staan, inclusief afschrijving.');
    matrix(km, 'Kosten', S.kostenList.map(([k]) => [k, S.mon.cost[k]]), costLabel);
  }

  // ── Facturen ───────────────────────────────────────────────────────────────
  const invs = (L.data.invoices || []).filter(i => yearOf(i.date) === L.year && scope.months.includes(Number(i.date.slice(5, 7)) - 1)).sort((a, b) => a.date.localeCompare(b.date) || String(a.number).localeCompare(String(b.number)));
  if (invs.length) listSheet('Facturen', `Verkoopfacturen ${scope.label}`, `Openstaand: ${invs.filter(i => i.status !== 'betaald').length} facturen.`,
    [17, 12, 12, 30, 12, 36, 13, 11, 13, 11, 12], ['Nummer', 'Datum', 'Vervaldatum', 'Klant', 'Administratie', 'Omschrijving', 'Excl. btw', 'Btw', 'Incl. btw', 'Status', 'Betaald op'], 6,
    invs.map(i => {
      const st = invoiceStatus(i, today);
      return [{ v: i.number }, { v: i.date, s: 'date' }, { v: i.dueDate, s: 'date' }, { v: i.client?.name }, { v: ADMINS[i.adminId || 'taxi']?.label || '' }, { v: String(i.lines?.[0]?.description || '').split('\n')[0] },
        { v: Number(i.totalExcl) || 0, s: 'money' }, { v: Number(i.totalVat ?? round2((i.totalIncl || 0) - (i.totalExcl || 0))) || 0, s: 'money' }, { v: Number(i.totalIncl) || 0, s: 'money bold' },
        { v: isCredit(i) ? 'Credit' : i.creditedBy ? 'Gecrediteerd' : STATUS[st], s: (st === 'te-laat' ? 'red bold' : st === 'betaald' ? 'green' : '') + ' indent' }, { v: i.paidAt || '', s: 'date' }];
    }),
    { 6: tot(invs, i => i.totalExcl), 7: tot(invs, i => i.totalVat ?? (i.totalIncl || 0) - (i.totalExcl || 0)), 8: tot(invs, i => i.totalIncl) }, '257DE0', [9, 10]);

  // ── Btw ────────────────────────────────────────────────────────────────────
  if (scope.kind !== 'maand') {
    const qs = scope.kind === 'kwartaal' ? [scope.index] : [0, 1, 2, 3];
    const bw = wb.sheet('Btw', { cols: [9, 44, 15, 14, 16, 14], tab: '00B894' });
    banner(bw, `Btw-aangifte ${scope.label}`, 'De laatste twee kolommen zijn hele euro\'s, zoals je ze invult bij Mijn Belastingdienst Zakelijk.');
    const V = qs.map(q => vatReturn(L, q));
    if (qs.length > 1) {
      bw.row([{ v: 'Samenvatting', s: 'h2' }], { h: 22 });
      head(bw, ['', 'Kwartaal', 'Verschuldigd', 'Voorbelasting', 'Te betalen', 'Uiterlijk'], 2);
      const a = bw.n;
      for (const v of V) bw.row([{ v: v.filed ? 'klaar' : '', s: 'line small green' }, { v: quarterLabel(v.q, L.year) + (v.filed ? `, ingediend ${nlDate(v.filed.filedAt)}` : ''), s: 'line' }, { v: v.fill['5a'], s: 'money line' }, { v: v.fill['5b'], s: 'money line' }, { f: `${ref(2, bw.n)}-${ref(3, bw.n)}`, v: v.fill.total, s: 'money line bold' }, { v: v.deadline, s: 'date line right' }]);
      bw.row([{ v: '', s: 'total' }, { v: 'Totaal', s: 'total' }, ...['5a', '5b', 'total'].map((k, i) => ({ f: sumF(i + 2, a, bw.n - 1), v: V.reduce((s, v) => s + v.fill[k], 0), s: 'money total' })), { v: '', s: 'total' }], { h: 20 });
      bw.gap(16);
    }
    const NAMES = { '1a': 'Leveringen/diensten hoog tarief (21%)', '1b': 'Leveringen/diensten laag tarief (9%)', '1c': 'Leveringen/diensten overige tarieven', '1d': 'Privégebruik', '1e': 'Leveringen/diensten 0% of verlegd', '4b': 'Diensten uit landen binnen de EU' };
    for (const v of V) {
      bw.row([{ v: quarterLabel(v.q, L.year), s: 'h2' }, null, null, null, { v: `uiterlijk ${nlDate(v.deadline)}`, s: 'dim right' }], { h: 22 });
      head(bw, ['Rubriek', 'Omschrijving', 'Omzet', 'Btw', 'Invullen omzet', 'Invullen btw'], 2);
      for (const k of Object.keys(NAMES)) {
        if (!['1a', '1b'].includes(k) && !v.r[k].base && !v.r[k].vat) continue;
        bw.row([{ v: k, s: 'line bold' }, { v: NAMES[k], s: 'line' }, { v: v.r[k].base, s: 'money line' }, { v: v.r[k].vat, s: 'money line' }, { v: v.fill[k].base, s: 'int line bold' }, { v: v.fill[k].vat, s: 'int line bold' }]);
      }
      bw.row([{ v: '5a', s: 'line bold' }, { v: 'Verschuldigde btw', s: 'line' }, { v: '', s: 'line' }, { v: v.due, s: 'money line' }, { v: '', s: 'line' }, { v: v.fill['5a'], s: 'int line bold' }]);
      bw.row([{ v: '5b', s: 'line bold' }, { v: 'Voorbelasting', s: 'line' }, { v: '', s: 'line' }, { v: v.voor, s: 'money line' }, { v: '', s: 'line' }, { v: v.fill['5b'], s: 'int line bold' }]);
      bw.row([{ v: '5g', s: 'total' }, { v: v.fill.total >= 0 ? 'Te betalen' : 'Terug te vragen', s: 'total' }, { v: '', s: 'total' }, { v: v.total, s: 'money total' }, { v: '', s: 'total' }, { v: v.fill.total, s: 'int total' }], { h: 20 });
      if (v.vrij.base) bw.row([null, { v: 'Vrijgestelde omzet: hoort niet in de aangifte', s: 'dim italic' }, { v: v.vrij.base, s: 'money dim italic' }]);
      if (v.filed && Math.abs(v.diff) >= 1) bw.row([null, { v: `Ingediend: € ${v.filed.total}. Verschil met de boeken: € ${v.diff}`, s: 'red' }]);
      bw.gap(16);
    }
  }

  // ── Winst & belasting ──────────────────────────────────────────────────────
  if (full) {
    const pl = profitLoss(L), t = taxEstimate(L, pl);
    const w = wb.sheet('Winst & belasting', { cols: [52, 16, 16, 40], tab: '8A6A1F' });
    banner(w, `Winst en belasting ${L.year}`, `Winst-en-verliesrekening en een schatting van je inkomstenbelasting${L.f.exact ? '' : ` (cijfers van ${L.f.year})`}.`);
    const line = (label, v, note = '', s = 'line') => w.row([{ v: label, s }, { v, s: 'money ' + s }, { v: '', s }, { v: note, s: 'dim indent line' }]);
    const totl = (label, f, v, note = '') => w.row([{ v: label, s: 'total' }, { v: '', s: 'total' }, { f, v, s: 'money total' }, { v: note, s: 'total dim indent' }], { h: 20 });
    w.row([{ v: 'Winst-en-verliesrekening', s: 'h2' }], { h: 22 }); head(w, ['Post', 'Bedrag', 'Totaal', 'Toelichting'], 1, 22, [3]);
    let a = w.n; for (const [k, v] of pl.omzetList) line(channel(k).label, v); if (!pl.omzetList.length) line('Omzet', 0);
    const oR = totl('Omzet excl. btw', sumF(1, a, w.n - 1), pl.omzetTotal);
    a = w.n; for (const [k, v] of pl.kostenList) line(category(k).label, v);
    if (pl.kmBedrag) line(`Kilometervergoeding (${Math.round(pl.km.zakelijk).toLocaleString('nl-NL')} km x € ${String(L.f.km.toFixed(2)).replace('.', ',')})`, pl.kmBedrag);
    if (pl.afschrijving) line('Afschrijving', pl.afschrijving, `${pl.depr.length} investering${pl.depr.length === 1 ? '' : 'en'}`);
    if (w.n === a) line('Kosten', 0);
    const kR = totl('Kosten', sumF(1, a, w.n - 1), pl.kostenTotal);
    const wR = totl('Winst', `${ref(2, oR)}-${ref(2, kR)}`, pl.winst);
    w.gap(16);
    w.row([{ v: 'Van winst naar belasting (schatting)', s: 'h2' }], { h: 22 }); head(w, ['Stap', 'Bedrag', 'Totaal', 'Toelichting'], 1, 22, [3]);
    const step = (label, v, note) => line(label, v, note);
    w.row([{ v: 'Winst', s: 'line' }, { f: ref(2, wR), v: pl.winst, s: 'money line' }, { v: '', s: 'line' }, { v: '', s: 'line' }]);
    if (pl.beperkt) step('Bij: beperkt aftrekbare kosten', pl.beperkt, 'eten 80% aftrekbaar, boetes niet');
    if (pl.bijtelling) step('Bij: privégebruik auto', pl.bijtelling);
    if (t.kia) step('Af: investeringsaftrek (KIA)', -t.kia, L.f.kia.voorlopig ? 'op basis van de tabel 2026' : '');
    step('Af: zelfstandigenaftrek', -t.za, L.fy.urencriterium ? `alleen bij ${URENCRITERIUM.toLocaleString('nl-NL')} uur of meer` : 'urencriterium niet gehaald');
    step('Af: mkb-winstvrijstelling', -round2(t.mkb), '12,7%');
    totl('Belastbare winst', null, round2(t.belastbareWinst)).toString();
    if (t.wages.gross) step('Loon uit loondienst (bruto)', t.wages.gross, { jaaropgaaf: 'volgens jaaropgaaf', loonstroken: 'volgens loonstroken', netto: 'LET OP: nettobedrag, bruto onbekend' }[t.wages.source] || '');
    step('Inkomstenbelasting box 1', round2(t.ib));
    step('Af: algemene heffingskorting en arbeidskorting', -round2(t.kortingen));
    if (t.loonheffing) step('Af: loonheffing die al is ingehouden', -round2(t.loonheffing));
    step('Bijdrage Zvw', round2(t.zvw), `${(L.f.zvw.rate * 100).toFixed(2).replace('.', ',')}% over de belastbare winst`);
    totl(t.teBetalen >= 0 ? 'Geschat te betalen' : 'Geschat terug', null, round2(t.teBetalen));
    w.gap(8);
    for (const n of ['Schatting voor één persoon onder de AOW-leeftijd, zonder partner, hypotheek of andere aftrekposten.', 'De btw-aangifte en deze cijfers zijn zo goed als de boekingen: zie het tabblad Controle.']) w.row([{ v: n, s: 'dim italic' }]);
    if (L.investments.length) {
      w.gap(16);
      w.row([{ v: 'Investeringen en afschrijving', s: 'h2' }], { h: 22 }); head(w, ['Investering', 'Aanschaf', `Afschrijving ${L.year}`, `Boekwaarde 31-12-${L.year}`]);
      for (const d of L.investments) w.row([{ v: `${d.line.party} ${d.line.desc}`.trim() + ` (${nlDate(d.line.date)}, ${d.years} jaar)`, s: 'line' }, { v: d.base, s: 'money line' }, { v: d.amount, s: 'money line' }, { v: d.bookEnd, s: 'money line' }]);
    }
  }

  // ── Km en uren ─────────────────────────────────────────────────────────────
  if (S.km.length || S.days.length) {
    const k = kmTotals(L), ws = wb.sheet('Km en uren', { cols: [12, 30, 30, 32, 11, 11, 11], tab: '8B9099' });
    banner(ws, `Kilometers en uren ${scope.label}`, full ? `Zakelijk ${Math.round(k.zakelijk).toLocaleString('nl-NL')} km  ·  privé ${Math.round(k.prive).toLocaleString('nl-NL')} km${k.teller != null ? `  ·  teller ${L.fy.kmStart.toLocaleString('nl-NL')} naar ${L.fy.kmEnd.toLocaleString('nl-NL')}` : ''}  ·  ${hoursTotal(L).toLocaleString('nl-NL')} uur` : 'Kilometerregistratie en gewerkte uren.');
    head(ws, ['Datum', 'Van', 'Naar', 'Doel', 'Zakelijk km', 'Privé km', 'Uren'], 4);
    const a = ws.n, rows = [
      ...S.km.map(x => [x.date, x.from, x.to, x.purpose, x.isPrivate ? 0 : x.km, x.isPrivate ? x.km : 0, 0]),
      ...S.days.map(d => [d.id.slice(4), 'Taxidienst', '', '', Number(d.km) || 0, 0, Number(d.hours) || 0]),
    ].sort((p, q) => String(p[0]).localeCompare(String(q[0])));
    for (const r of rows) ws.row([{ v: r[0], s: 'date line' }, ...r.slice(1, 4).map(v => ({ v, s: 'line' })), { v: r[4], s: 'int line' }, { v: r[5], s: 'int line' }, { v: r[6], s: 'dec1 line' }]);
    ws.row([{ v: 'Totaal', s: 'total' }, ...[1, 2, 3].map(() => ({ v: '', s: 'total' })), ...[4, 5, 6].map(i => ({ f: sumF(i, a, ws.n - 1), v: round2(rows.reduce((s, r) => s + r[i], 0)), s: `total ${i === 6 ? 'dec1' : 'int'}` }))], { h: 20 });
  }

  // ── Controle ───────────────────────────────────────────────────────────────
  if (full) {
    const list = audit(L, today), ws = wb.sheet('Controle', { cols: [13, 52, 80], tab: list.some(x => x.level === 'fout') ? 'B3261E' : '1E7B46' });
    banner(ws, `Controle ${L.year}`, list.length ? 'Punten om na te lopen voordat je hiermee aangifte doet.' : 'Geen bijzonderheden gevonden.');
    if (list.length) {
      head(ws, ['Soort', 'Punt', 'Toelichting'], 9);
      const M = { fout: ['Oplossen', 'warn'], 'let-op': ['Let op', 'hint'], tip: ['Tip', 'okay'] };
      for (const x of list) ws.row([{ v: M[x.level][0], s: `${M[x.level][1]} bold line wrap` }, { v: x.title, s: 'line bold wrap' }, { v: x.text, s: 'line wrap' }], { h: Math.max(18, 15 * Math.max(Math.ceil(x.text.length / 78), Math.ceil(x.title.length / 48))) + 4 });
    }
    ws.gap(12);
    ws.row([{ v: 'Zo is gerekend', s: 'h2' }], { h: 22 });
    for (const n of [
      'Ritten: 9% btw over de ritprijs vóór commissie. Fooi is wel omzet, maar zonder btw.',
      'Uber en Bolt: staat er een maandafrekening, dan vervangt die de dagbedragen van dat platform.',
      'Dagregels "via factuur" tellen niet mee; de factuur zelf wel, op factuurdatum.',
      L.fy.invoicesInDaily ? `Taxifacturen uit ${L.year} tellen niet apart mee in maanden met dagtotalen zonder bron (die ritten zaten in het dagtotaal).` : `Taxifacturen uit ${L.year} tellen mee als omzet.`,
      L.fy.carMode === 'prive' ? 'Auto is privé: autokosten tellen niet mee, wel de kilometervergoeding.' : 'Auto is van de zaak: werkelijke autokosten, geen kilometervergoeding.',
    ]) ws.row([{ v: n }]);
  }
  return wb;
}
