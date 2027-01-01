// ─── GROOTBOEK ───────────────────────────────────────────────────────────────
// Eén rekenkern voor Boekhouding, Stats, Taxi en de exports. Puur rekenwerk:
// geen DOM, geen opslag — alles komt binnen als `data` en is los te testen in Node.
//
// Uitgangspunten (boekhoudkundig):
//  • Omzet = brutorit. Wat Uber/Bolt uitbetaalt is ná commissie; btw reken je over
//    de ritprijs vóór commissie. Commissie is een aparte kostenpost (met eigen btw).
//  • Elke euro telt één keer: een dagregel "via factuur" telt niet mee, de factuur wel.
//    Een platform-afrekening vervangt de dagregels van dat platform in die maand.
//  • Loondienst is geen omzet: wel inkomen, geen btw, geen winst.
//  • Btw op factuurdatum/ritdatum; aangifte in hele euro's, afgerond in je voordeel.
import { ymd, effectiveDate, round2 } from './utils.js';
import { fiscal, estimateTax, MIN_INVESTERING, URENCRITERIUM } from './fiscal.js';

export const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
export const MONTHS_SHORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

// ─── INKOMENSBRONNEN ─────────────────────────────────────────────────────────
// kind: 'platform' (uitbetaling na commissie) · 'rit' · 'vrij' (btw-vrijgesteld) · 'loon'
// chart: sleutel voor de grafiekkleur (--ch-<chart> in styles.css)
export const CHANNELS = [
  { id: 'uber',     label: 'Uber',            icon: 'car',       kind: 'platform', vat: 9 },
  { id: 'bolt',     label: 'Bolt',            icon: 'w-storm',   kind: 'platform', vat: 9 },
  { id: 'ns',       label: 'NS vervoer',      icon: 'route',     kind: 'rit',      vat: 9 },
  { id: 'schiphol', label: 'Schiphol ritten', icon: 'pin',       kind: 'rit',      vat: 9 },
  { id: 'loon',     label: 'Loondienst',      icon: 'briefcase', kind: 'loon',     vat: null },
  { id: 'adab',     label: 'Adab moves',      icon: 'ball',      kind: 'vrij',     vat: 0, invoiced: true },
  { id: 'cash',     label: 'Cash ritten',     icon: 'money',     kind: 'rit',      vat: 9 },
  { id: 'overig',   label: 'Overige ritten',  icon: 'taxi',      kind: 'rit',      vat: 9, chart: 'overig' },
];
// Bronnen die niet per dag worden ingevuld
const EXTRA_CHANNELS = [
  { id: 'taxi',    label: 'Taxi (niet uitgesplitst)', icon: 'taxi',    kind: 'rit', vat: 9 },
  { id: 'factuur', label: 'Ritten op factuur',        icon: 'receipt', kind: 'rit', vat: 9, chart: 'overig' },
  { id: 'olijf',   label: 'Olijf',                    icon: 'leaf',    kind: 'handel', vat: 21 },
];
export const ALL_CHANNELS = [...CHANNELS, ...EXTRA_CHANNELS];
const CH = new Map(ALL_CHANNELS.map(c => [c.id, c]));
export const channel = (id) => CH.get(id) || { id, label: id || 'Onbekend', icon: 'dot', kind: 'rit', vat: 9, chart: 'overig' };
export const chartKey = (id) => channel(id).chart || channel(id).id;
// Vaste stapelvolgorde in grafieken (kleuren zijn in deze volgorde op contrast gecontroleerd)
export const CHART_ORDER = ['taxi', 'uber', 'schiphol', 'bolt', 'ns', 'adab', 'cash', 'loon', 'olijf', 'overig'];
export const chartLabel = (key) => key === 'overig' ? 'Overige ritten' : channel(key).label;
export const isDriving = (id) => ['uber', 'bolt', 'ns', 'schiphol', 'cash', 'overig', 'taxi', 'factuur'].includes(id);

// ─── KOSTENCATEGORIEËN ───────────────────────────────────────────────────────
// vat = gebruikelijk btw-tarief · car = autokosten (vervallen bij privéauto + km-vergoeding)
// novat = btw nooit aftrekbaar · ib = aftrekbaar deel voor de inkomstenbelasting
export const CATS = [
  { id: 'brandstof',   label: 'Brandstof & laden',      icon: 'fuel',      vat: 21, car: true },
  { id: 'onderhoud',   label: 'Onderhoud & reparatie',  icon: 'wrench',    vat: 21, car: true },
  { id: 'verzekering', label: 'Verzekering',            icon: 'shield',    vat: 0,  car: true },
  { id: 'lease',       label: 'Lease & financiering',   icon: 'car',       vat: 21, car: true },
  { id: 'mrb',         label: 'Wegenbelasting',         icon: 'route',     vat: 0,  car: true },
  { id: 'parkeren',    label: 'Parkeren, tol & wassen', icon: 'pin',       vat: 21, car: true },
  { id: 'commissie',   label: 'Platformcommissie',      icon: 'grid',      vat: 21 },
  { id: 'licentie',    label: 'Vergunning & keuring',   icon: 'doc',       vat: 0 },
  { id: 'telefoon',    label: 'Telefoon & data',        icon: 'phone',     vat: 21 },
  { id: 'software',    label: 'Software & apps',        icon: 'laptop',    vat: 21 },
  { id: 'apparatuur',  label: 'Apparatuur & inventaris', icon: 'box',      vat: 21 },
  { id: 'accountant',  label: 'Accountant & advies',    icon: 'stats',     vat: 21 },
  { id: 'marketing',   label: 'Reclame & website',      icon: 'tag',       vat: 21 },
  { id: 'materiaal',   label: 'Sport- & lesmateriaal',  icon: 'ball',      vat: 21 },
  { id: 'inkoop',      label: 'Inkoop handelsgoederen', icon: 'leaf',      vat: 9 },
  { id: 'bank',        label: 'Bank- & pinkosten',      icon: 'euro',      vat: 0 },
  { id: 'horeca',      label: 'Eten & representatie',   icon: 'users',     vat: 9,  novat: true, ib: .8 },
  { id: 'opleiding',   label: 'Opleiding & vakkennis',  icon: 'book',      vat: 21 },
  { id: 'boete',       label: 'Boetes (niet aftrekbaar)', icon: 'warning', vat: 0,  novat: true, ib: 0 },
  { id: 'overig',      label: 'Overige kosten',         icon: 'dot',       vat: 21 },
];
const CAT = new Map(CATS.map(c => [c.id, c]));
export const category = (id) => CAT.get(id) || CAT.get('overig');

// Vrije naam (oude taxikosten, OCR) → categorie
export function guessCategory(name) {
  const s = String(name || '').toLowerCase();
  const rules = [
    [/boete|cjib|naheff/, 'boete'],
    [/brandstof|benzine|diesel|tank|laden|laadpaal|shell|esso|bp\b|tango|tinq|total|fastned|allego/, 'brandstof'],
    [/onderhoud|garage|reparatie|band|apk|olie ?wissel|kwikfit|euromaster/, 'onderhoud'],
    [/wegenbelasting|motorrijtuig|mrb/, 'mrb'],
    [/verzeker/, 'verzekering'],
    [/lease|financier|afbetaling|huur auto/, 'lease'],
    [/park(eer|ing|eren)|tol\b|wasstraat|wassen|carwash|poets/, 'parkeren'],
    [/vergunning|licentie|keuring|chauffeurs?(kaart|pas)|boordcomputer|bct|kiwa|tto\b|taxameter/, 'licentie'],
    [/commissie|uber|bolt\b/, 'commissie'],
    [/telefoon|abonnement|kpn|vodafone|odido|data\b|simkaart/, 'telefoon'],
    [/software|app\b|apps|hosting|domein/, 'software'],
    [/laptop|dashcam|ipad|telefoonhouder|printer|apparatuur/, 'apparatuur'],
    [/accountant|boekhoud|advies|administratie/, 'accountant'],
    [/reclame|marketing|website|drukwerk|advert/, 'marketing'],
    [/pin|sumup|bank|zettle/, 'bank'],
    [/eten|lunch|diner|koffie|restaurant|represent/, 'horeca'],
    [/opleiding|cursus|boek/, 'opleiding'],
  ];
  for (const [re, id] of rules) if (re.test(s)) return id;
  return 'overig';
}

// ─── HULPJES ─────────────────────────────────────────────────────────────────
const num = (v) => (isFinite(v) ? Number(v) : 0);
const sum = (arr, f) => arr.reduce((s, x) => s + num(f(x)), 0);
export const monthIdx = (d) => parseInt(String(d).slice(5, 7), 10) - 1;
export const yearOf = (d) => parseInt(String(d).slice(0, 4), 10);
export const pad2 = (n) => String(n).padStart(2, '0');
export const lastDayOf = (y, m) => `${y}-${pad2(m + 1)}-${pad2(new Date(y, m + 1, 0).getDate())}`;

export function calcVat(amount, vatRate, isIncl) {
  if (isIncl) {
    const excl = round2(amount / (1 + vatRate / 100));
    return { amountExcl: excl, vatAmount: round2(amount - excl), amountIncl: round2(amount) };
  }
  const vat = round2(amount * (vatRate / 100));
  return { amountExcl: round2(amount), vatAmount: vat, amountIncl: round2(amount + vat) };
}

// BTW per tarief: [tarief, bedrag excl., btw] — verplicht per tarief op de factuur
export function vatBreakdown(lines) {
  const map = new Map();
  for (const l of lines || []) {
    const rate = Number(l.vatRate ?? 0);
    const excl = Number(l.amountExcl ?? 0);
    const vat  = Number(l.vatAmount ?? ((l.amountIncl ?? 0) - excl));
    const cur  = map.get(rate) || [0, 0];
    map.set(rate, [cur[0] + excl, cur[1] + vat]);
  }
  return [...map].map(([rate, [excl, vat]]) => [rate, round2(excl), round2(vat)]).sort((a, b) => b[0] - a[0]);
}

export function invoiceStatus(inv, today = ymd()) {
  if (inv.status === 'betaald') return 'betaald';
  if (inv.dueDate && inv.dueDate < today && !inv.creditOf) return 'te-laat';
  return 'open';
}

// ─── JAARINSTELLINGEN ────────────────────────────────────────────────────────
// Record `fy-<jaar>` in store `books`. Ontbreekt het, dan gelden deze standaarden.
export function yearSettings(books, year) {
  const rec = (books || []).find(b => b.id === `fy-${year}`) || {};
  return {
    id: `fy-${year}`,
    carMode: 'zaak',                 // 'zaak' = werkelijke autokosten · 'prive' = km-vergoeding
    invoicesInDaily: year <= 2026,   // t/m 2026 zaten taxifacturen in het dagtotaal
    urencriterium: true,
    loonBruto: null, loonheffing: null,
    bijtelling: 0,                   // privégebruik auto van de zaak (telt bij de winst op)
    btwPrive: 0,                     // btw-correctie privégebruik (rubriek 1d, 4e kwartaal)
    kmStart: null, kmEnd: null,
    tasks: {},
    ...rec,
  };
}

// ─── DAGREGISTRATIE ──────────────────────────────────────────────────────────
export const rideDay = (r) => ymd(effectiveDate(r.date));
export const rideChannel = (r) => r.channel || 'taxi';
// Vaste id per dag + bron: twee apparaten die hetzelfde invullen maken geen dubbele regel
export const incomeId = (day, ch) => `inc-${day}-${ch}`;
export const stmtId = (ch, ym) => `stmt-${ch}-${ym}`;

// Alle dagregels genormaliseerd: { day, channel, amount, commission, tips, invoiced, gross, tax, note, record }
export function dayEntries(rides) {
  return (rides || []).filter(r => num(r.amount) !== 0 || num(r.gross) !== 0).map(r => ({
    id: r.id, day: rideDay(r), channel: rideChannel(r),
    amount: num(r.amount), commission: num(r.commission), tips: num(r.tips),
    invoiced: !!r.invoiced, gross: r.gross ?? null, tax: r.tax ?? null,
    note: r.note || '', record: r,
  })).sort((a, b) => a.day.localeCompare(b.day));
}

// Som per dag en per bron (voor kalender, dagscherm en Taxi-tab)
export function byDay(rides) {
  const map = new Map();
  for (const e of dayEntries(rides)) {
    const d = map.get(e.day) || { total: 0, channels: {}, entries: [] };
    d.total = round2(d.total + e.amount);
    d.channels[e.channel] = round2((d.channels[e.channel] || 0) + e.amount);
    d.entries.push(e);
    map.set(e.day, d);
  }
  return map;
}

// Eén regel per dag (som van alle bronnen), voor schermen die per dag rekenen: patronen, records, weekdagen
export const perDay = (rides) => [...byDay(rides)].map(([day, d]) => ({ id: day, date: new Date(day + 'T12:00:00').toISOString(), amount: d.total }));

// Een rit-opbrengst splitsen: brutorit (incl. 9%) − commissie + fooi = ontvangen
//   netto ontvangen = gross − commission + tips
function fare({ gross, tips, rate }) {
  const base = round2(gross / (1 + rate / 100));
  const vat = round2(gross - base);
  return { base, vat, excl: round2(base + tips), incl: round2(gross + tips) };
}

// Commissie → kostenregel. vatMode '21' = NL-btw op de factuur, 'verlegd' = EU-dienst
function commissionLine({ id, date, channel: ch, commission, vatMode, party }) {
  const eu = vatMode === 'verlegd';
  const excl = eu ? round2(commission) : round2(commission / 1.21);
  const vat = eu ? 0 : round2(commission - excl);
  return costLine({
    id, src: 'commissie', date, category: 'commissie', party: party || channel(ch).label,
    desc: `Commissie ${channel(ch).label}`, excl, vatPaid: vat, incl: round2(commission), rate: eu ? 0 : 21, eu,
  });
}

function costLine(o) {
  const cat = category(o.category);
  const pct = o.pct == null ? 1 : Math.min(100, Math.max(0, num(o.pct))) / 100;
  const deductible = !cat.novat && o.deductible !== false;
  const vat = deductible ? round2(num(o.vatPaid) * pct) : 0;           // aftrekbare btw
  const bookCost = round2((num(o.excl) + (deductible ? 0 : num(o.vatPaid))) * pct); // kosten in de boeken
  return {
    m: monthIdx(o.date), ref: '', desc: '', party: '', record: null, eu: false, rate: 0,
    ...o, category: cat.id, pct, deductible, vat, cost: bookCost,
    fiscal: round2(bookCost * (cat.ib ?? 1)),                        // fiscaal aftrekbaar deel
  };
}

// ─── KOSTEN ──────────────────────────────────────────────────────────────────
export function purchaseLine(p) {
  const incl = num(p.amountIncl), excl = p.amountExcl != null ? num(p.amountExcl) : incl;
  const deductible = p.deductible != null ? p.deductible : (p.adminId || 'taxi') !== 'adab';
  const line = costLine({
    id: p.id, src: 'inkoop', date: p.date || '', category: p.category || 'overig',
    party: p.vendor || '', desc: p.description || '', ref: p.invoiceNumber || '',
    excl, vatPaid: p.vatAmount != null ? num(p.vatAmount) : round2(incl - excl), incl,
    rate: Number(p.vatRate || 0), eu: !!p.reverse, pct: p.pct, deductible,
    adminId: p.adminId || 'taxi', record: p,
  });
  if (p.invest) line.invest = { years: Math.max(5, num(p.invest.years) || 5), residual: num(p.invest.residual) };
  return line;
}

// Oude eenmalige taxikosten (zonder btw-uitsplitsing) tellen mee tot ze zijn omgezet
export function legacyCostLine(e) {
  return {
    ...costLine({
      id: e.id, src: 'taxikosten', date: String(e.date || '').slice(0, 10), category: guessCategory(e.name),
      party: e.name || 'Kosten', desc: e.note || '', excl: num(e.amount), vatPaid: 0, incl: num(e.amount), rate: 0,
      adminId: 'taxi', record: e,
    }),
    noVat: true,
  };
}

// Afschrijving van één investering in een jaar (maandbasis, vanaf de aankoopmaand)
export function depreciation(line, year) {
  const base = line.cost, { years, residual } = line.invest;
  const total = years * 12;
  const perMonth = Math.max(0, base - residual) / total;
  const startIdx = yearOf(line.date) * 12 + line.m;
  const before = Math.max(0, Math.min(total, year * 12 - startIdx));
  const through = Math.max(0, Math.min(total, (year + 1) * 12 - startIdx));
  // Cumulatief afronden: de maanden tellen dan op de cent nauwkeurig op tot het totaal
  const cum = (i) => round2(perMonth * Math.max(0, Math.min(total, i)));
  const months = Array.from({ length: 12 }, (_, m) => {
    const i = year * 12 + m - startIdx;
    return round2(cum(i + 1) - cum(i));
  });
  return {
    line, base, residual, years, perMonth,
    amount: round2(cum(through) - cum(before)), months,
    bookStart: startIdx >= year * 12 ? 0 : round2(base - perMonth * before),
    bookEnd: startIdx >= (year + 1) * 12 ? 0 : round2(base - perMonth * through),
  };
}

// ─── GROOTBOEK VAN EEN JAAR ──────────────────────────────────────────────────
// data = { rides, invoices, purchases, expenses, kmLog, books }
export function buildLedger(data, year) {
  const fy = yearSettings(data.books, year);
  const inYear = (d) => yearOf(d) === year;
  const entries = dayEntries(data.rides).filter(e => inYear(e.day));
  const statements = (data.books || []).filter(b => String(b.id).startsWith('stmt-') && yearOf(b.ym) === year);
  const income = [], costs = [], excluded = [];

  // 1. Platform-afrekeningen (bruto ritten, commissie, fooi) per maand
  const stmtKey = new Set();
  const coveredByStmt = Array(12).fill(0);
  for (const s of statements) {
    const m = monthIdx(s.ym), ch = s.channel, date = lastDayOf(year, m);
    stmtKey.add(`${ch}-${m}`);
    const gross = num(s.gross), tips = num(s.tips), commission = num(s.commission);
    const f = fare({ gross, tips, rate: 9 });
    const payout = round2(gross + tips - commission);
    const own = entries.some(e => e.channel === ch && monthIdx(e.day) === m);
    if (!own) coveredByStmt[m] += payout;
    income.push({
      id: s.id, src: 'afrekening', date, m, channel: ch, desc: `Afrekening ${channel(ch).label} ${MONTHS[m]}`, party: channel(ch).label, ref: '',
      ...f, rate: 9, code: '1b', received: payout, commission, tips, record: s,
    });
    if (commission) costs.push(commissionLine({ id: `c-${s.id}`, date, channel: ch, commission, vatMode: s.vatMode }));
  }

  // 2. Dagregels
  const legacyMonths = Array.from({ length: 12 }, () => []);
  for (const e of entries) {
    const m = monthIdx(e.day), ch = channel(e.channel);
    if (ch.kind === 'loon') {
      income.push({
        id: e.id, src: 'dag', date: e.day, m, channel: e.channel, desc: e.note || 'Loon', party: '', ref: '', wage: true,
        base: 0, vat: 0, excl: 0, incl: 0, rate: null, code: 'loon', received: e.amount, commission: 0, tips: 0, record: e.record,
      });
      continue;
    }
    if (e.invoiced) { excluded.push({ ...e, reason: 'factuur' }); continue; }
    if (stmtKey.has(`${e.channel}-${m}`)) { excluded.push({ ...e, reason: 'afrekening' }); continue; }
    if (e.channel === 'taxi' && coveredByStmt[m] > 0) { legacyMonths[m].push(e); continue; }
    income.push(entryLine(e, m, ch));
    if (e.commission) costs.push(commissionLine({ id: `c-${e.id}`, date: e.day, channel: e.channel, commission: e.commission, vatMode: e.record.vatMode }));
  }
  // Ongesplitste dagtotalen waarvan een deel al in een afrekening zit: alleen de rest telt
  legacyMonths.forEach((list, m) => {
    if (!list.length) return;
    const total = sum(list, e => e.amount);
    const rest = Math.max(0, round2(total - coveredByStmt[m]));
    list.forEach(e => excluded.push({ ...e, reason: 'rest' }));
    if (rest > 0) income.push({
      ...entryLine({ id: `rest-${year}-${pad2(m + 1)}`, day: lastDayOf(year, m), channel: 'taxi', amount: rest, commission: 0, tips: 0, note: '' }, m, channel('taxi')),
      desc: `Dagtotalen ${MONTHS[m]} min afrekeningen`, src: 'dag',
    });
  });

  // 3. Verkoopfacturen
  const legacyIn = new Set(entries.filter(e => e.channel === 'taxi').map(e => monthIdx(e.day)));
  for (const inv of data.invoices || []) {
    if (!inYear(inv.date)) continue;
    const admin = inv.adminId || 'taxi', m = monthIdx(inv.date);
    const ch = admin === 'olijfolie' ? 'olijf' : admin === 'adab' ? 'adab' : (inv.channel || 'factuur');
    if (admin === 'taxi' && fy.invoicesInDaily && legacyIn.has(m)) { excluded.push({ reason: 'dagtotaal', invoice: inv, channel: ch, day: inv.date, amount: num(inv.totalIncl) }); continue; }
    const verlegd = /verlegd/i.test(inv.vatNote || '');
    const lines = vatBreakdown(inv.lines);
    lines.forEach(([rate, excl, vat], i) => {
      const code = rate === 21 ? '1a' : rate === 9 ? '1b' : rate > 0 ? '1c' : verlegd ? '1e' : 'vrij';
      income.push({
        id: inv.id + (i ? `-${rate}` : ''), src: 'factuur', date: inv.date, m, channel: ch,
        desc: String(inv.lines?.find(l => Number(l.vatRate ?? 0) === rate)?.description || '').split('\n')[0],
        party: inv.client?.name || '', ref: inv.number || '', base: excl, vat, excl, incl: round2(excl + vat), rate, code,
        received: inv.status === 'betaald' ? round2(excl + vat) : 0, commission: 0, tips: 0, status: invoiceStatus(inv), record: inv,
      });
    });
  }

  // 4. Inkoopfacturen en oude taxikosten
  const allPurchases = (data.purchases || []).map(purchaseLine);
  for (const c of allPurchases) if (inYear(c.date)) costs.push(c);
  for (const e of data.expenses || []) {
    if (e.frequency !== 'eenmalig' || !e.date) continue;
    const c = legacyCostLine(e);
    if (inYear(c.date)) costs.push(c);
  }
  const investments = allPurchases.filter(c => c.invest && yearOf(c.date) <= year).map(c => depreciation(c, year)).filter(d => d.amount > 0 || d.bookEnd > 0 || yearOf(d.line.date) === year);

  // 5. Kilometers en uren
  const days = (data.books || []).filter(b => String(b.id).startsWith('day-') && inYear(b.id.slice(4)));
  const km = (data.kmLog || []).filter(k => inYear(k.date)).map(k => ({ ...k, km: num(k.km), m: monthIdx(k.date) }));

  const byDate = (a, b) => a.date.localeCompare(b.date);
  income.sort(byDate); costs.sort(byDate);
  return { year, fy, f: fiscal(year), entries, statements, income, costs, excluded, investments, km, days, data };
}

function entryLine(e, m, ch) {
  const rate = ch.kind === 'vrij' ? 0 : 9;
  const tips = Math.min(e.tips, e.amount);
  const f = fare({ gross: round2(e.amount + e.commission - tips), tips, rate });
  return {
    id: e.id, src: 'dag', date: e.day, m, channel: e.channel, desc: e.note || '', party: '', ref: '',
    ...f, rate, code: rate ? '1b' : 'vrij', received: e.amount, commission: e.commission, tips, record: e.record || null,
  };
}

// ─── BTW-AANGIFTE ────────────────────────────────────────────────────────────
export const quarterLabel = (q, y) => `${q + 1}e kwartaal ${y}`;
// Aangifte én betaling uiterlijk de laatste dag van de maand ná het kwartaal
export const quarterDeadline = (y, q) => q === 3 ? `${y + 1}-01-31` : lastDayOf(y, q * 3 + 3);
export const quarterEnd = (y, q) => lastDayOf(y, q * 3 + 2);

export function vatReturn(L, q) {
  const inQ = (x) => Math.floor(x.m / 3) === q;
  const inc = L.income.filter(x => inQ(x) && !x.wage), cost = L.costs.filter(inQ);
  const rub = (code) => { const l = inc.filter(x => x.code === code); return { base: round2(sum(l, x => x.base)), vat: round2(sum(l, x => x.vat)), n: l.length }; };
  const eu = cost.filter(c => c.eu);
  const euBase = round2(sum(eu, c => c.excl)), euVat = round2(euBase * .21);
  const euDed = round2(sum(eu, c => c.deductible ? c.excl * .21 * c.pct : 0));
  const prive = q === 3 ? round2(L.fy.btwPrive) : 0;
  const r = {
    '1a': rub('1a'), '1b': rub('1b'), '1c': rub('1c'),
    '1d': { base: 0, vat: prive, n: prive ? 1 : 0 },
    '1e': rub('1e'),
    '4b': { base: euBase, vat: euVat, n: eu.length },
  };
  const due = round2(r['1a'].vat + r['1b'].vat + r['1c'].vat + r['1d'].vat + euVat);
  const voor = round2(sum(cost, c => c.vat) + euDed);
  const vrij = rub('vrij');
  // Invullen in hele euro's: verschuldigd naar beneden, voorbelasting naar boven
  const down = (v) => Math.floor(v + 1e-6), up = (v) => Math.ceil(v - 1e-6);
  const fill = {};
  for (const k of Object.keys(r)) fill[k] = { base: down(r[k].base), vat: down(r[k].vat) };
  fill['5a'] = Object.keys(r).reduce((s, k) => s + fill[k].vat, 0);
  fill['5b'] = up(voor);
  fill.total = fill['5a'] - fill['5b'];
  const tipsTotal = round2(sum(inc, x => x.tips));
  const filed = (L.data.books || []).find(b => b.id === `btw-${L.year}-${q + 1}`) || null;
  return {
    year: L.year, q, r, due, voor, total: round2(due - voor), fill, vrij, tips: tipsTotal,
    filed, diff: filed ? fill.total - num(filed.total) : 0,
    deadline: quarterDeadline(L.year, q), end: quarterEnd(L.year, q),
    income: inc, costs: cost.filter(c => c.vat || c.eu),
    empty: !inc.length && !cost.length,
  };
}

// Eerstvolgende aangifte die nog open staat: het laatst afgesloten kwartaal
export function currentDeadline(data, today = ymd()) {
  const y = yearOf(today), q = Math.floor(monthIdx(today) / 3);
  const pq = q === 0 ? 3 : q - 1, py = q === 0 ? y - 1 : y;
  const filed = (data.books || []).some(b => b.id === `btw-${py}-${pq + 1}`);
  const deadline = quarterDeadline(py, pq);
  const days = Math.round((new Date(deadline + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000);
  return { year: py, q: pq, deadline, filed, days };
}

// ─── WINST & VERLIES ─────────────────────────────────────────────────────────
const group = (list, key, val) => {
  const o = {};
  for (const x of list) { const k = key(x); o[k] = round2((o[k] || 0) + num(val(x))); }
  return o;
};
const sortDesc = (o) => Object.entries(o).filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);

export function kmTotals(L) {
  const zakelijkLog = sum(L.km.filter(k => !k.isPrivate), k => k.km);
  const priveLog = sum(L.km.filter(k => k.isPrivate), k => k.km);
  const dagKm = sum(L.days, d => d.km);
  const zakelijk = zakelijkLog + dagKm;
  const { kmStart, kmEnd } = L.fy;
  const teller = kmStart != null && kmEnd != null && kmEnd > kmStart ? kmEnd - kmStart : null;
  return { zakelijk, zakelijkLog, dagKm, priveLog, teller, prive: teller != null ? Math.max(0, teller - zakelijk) : priveLog };
}
export const hoursTotal = (L) => round2(sum(L.days, d => d.hours));

export function profitLoss(L) {
  const turnover = L.income.filter(x => !x.wage);
  const omzet = group(turnover, x => x.channel, x => x.excl);
  const omzetTotal = round2(sum(turnover, x => x.excl));
  const prive = L.fy.carMode === 'prive';
  const costs = L.costs.filter(c => !c.invest);
  const carOut = prive ? costs.filter(c => category(c.category).car) : [];
  const counted = prive ? costs.filter(c => !category(c.category).car) : costs;
  const kosten = group(counted, c => c.category, c => c.cost);
  const km = kmTotals(L);
  const kmBedrag = prive ? round2(km.zakelijk * L.f.km) : 0;
  const depr = L.investments.filter(d => !(prive && category(d.line.category).car));
  const afschrijving = round2(sum(depr, d => d.amount));
  const kostenTotal = round2(sum(counted, c => c.cost) + kmBedrag + afschrijving);
  const winst = round2(omzetTotal - kostenTotal);
  // Deels of niet aftrekbare kosten weer bijtellen voor de fiscale winst
  const beperkt = round2(sum(counted, c => c.cost - c.fiscal));
  const bijtelling = round2(L.fy.bijtelling);
  return {
    omzet, omzetList: sortDesc(omzet), omzetTotal, kosten, kostenList: sortDesc(kosten),
    kmBedrag, km, depr, afschrijving, kostenTotal, winst, beperkt, bijtelling,
    fiscaleWinst: round2(winst + beperkt + bijtelling),
    carOut: round2(sum(carOut, c => c.cost)),
    marge: omzetTotal > 0 ? winst / omzetTotal : 0,
  };
}

// Loon: jaaropgaaf gaat vóór de dagregels
export function wages(L) {
  const e = L.entries.filter(x => channel(x.channel).kind === 'loon');
  const net = round2(sum(e, x => x.amount));
  const withGross = e.filter(x => x.gross != null);
  const grossDays = round2(sum(withGross, x => x.gross)), taxDays = round2(sum(withGross, x => x.tax));
  const official = L.fy.loonBruto != null;
  const complete = e.length > 0 && withGross.length === e.length;
  return {
    days: e.length, net,
    gross: official ? num(L.fy.loonBruto) : (withGross.length ? grossDays : net),
    tax: official ? num(L.fy.loonheffing) : taxDays,
    source: official ? 'jaaropgaaf' : complete ? 'loonstroken' : e.length ? 'netto' : 'geen',
  };
}

export function taxEstimate(L, pl = profitLoss(L)) {
  const w = wages(L);
  const investering = round2(sum(L.investments.filter(d => yearOf(d.line.date) === L.year && d.base >= MIN_INVESTERING), d => d.base));
  const t = estimateTax({
    year: L.year, winst: pl.fiscaleWinst, investering,
    loonBruto: w.gross, loonheffing: w.tax, urencriterium: L.fy.urencriterium,
  });
  return { ...t, investering, wages: w, netto: round2(pl.winst - t.teBetalen + w.net) };
}

// Maandtabellen: inkomen per bron (excl. en incl.) en kosten per categorie
export function monthly(L) {
  const zeros = () => Array(12).fill(0);
  const add = (o, k, m, v) => { (o[k] ||= zeros())[m] = round2(o[k][m] + num(v)); };
  const excl = {}, incl = {}, cost = {}, vatDue = zeros(), vatVoor = zeros(), wage = zeros();
  for (const x of L.income) {
    if (x.wage) { wage[x.m] = round2(wage[x.m] + x.received); continue; }
    add(excl, x.channel, x.m, x.excl); add(incl, x.channel, x.m, x.incl);
    vatDue[x.m] = round2(vatDue[x.m] + x.vat);
  }
  const prive = L.fy.carMode === 'prive';
  for (const c of L.costs) {
    vatVoor[c.m] = round2(vatVoor[c.m] + c.vat);
    if (c.invest || (prive && category(c.category).car)) continue;
    add(cost, c.category, c.m, c.cost);
  }
  for (const d of L.investments) {
    if (prive && category(d.line.category).car) continue;
    d.months.forEach((v, m) => { if (v) add(cost, 'afschrijving', m, v); });
  }
  if (prive) {
    const perM = zeros();
    for (const k of L.km) if (!k.isPrivate) perM[k.m] += k.km;
    for (const d of L.days) perM[monthIdx(d.id.slice(4))] += num(d.km);
    let run = 0;
    perM.forEach((v, m) => { const a = round2(run * L.f.km); run += v; if (v) add(cost, 'km', m, round2(run * L.f.km) - a); });
  }
  const tot = (o) => Array.from({ length: 12 }, (_, m) => round2(Object.values(o).reduce((s, a) => s + a[m], 0)));
  const omzet = tot(excl), kosten = tot(cost);
  return { excl, incl, cost, omzet, omzetIncl: tot(incl), kosten, resultaat: omzet.map((v, m) => round2(v - kosten[m])), vatDue, vatVoor, wage };
}
export const costLabel = (k) => k === 'afschrijving' ? 'Afschrijving' : k === 'km' ? 'Kilometervergoeding' : category(k).label;

// ─── PERIODE ─────────────────────────────────────────────────────────────────
// Een maand, kwartaal of heel jaar uit het grootboek van dat jaar
export function makeScope(kind, year, index = 0) {
  if (kind === 'maand') return { kind, year, index, months: [index], label: `${MONTHS[index]} ${year}`, file: `${year}-${pad2(index + 1)}` };
  if (kind === 'kwartaal') return { kind, year, index, months: [0, 1, 2].map(i => index * 3 + i), label: quarterLabel(index, year), file: `${year}-K${index + 1}` };
  return { kind: 'jaar', year, index: 0, months: MONTHS.map((_, i) => i), label: String(year), file: String(year) };
}
export function scoped(L, scope) {
  const mon = monthly(L), inS = (x) => scope.months.includes(x.m);
  const pick = (arr) => round2(scope.months.reduce((s, m) => s + arr[m], 0));
  const reduce = (o) => sortDesc(Object.fromEntries(Object.entries(o).map(([k, a]) => [k, pick(a)])));
  const income = L.income.filter(inS), costs = L.costs.filter(inS);
  const omzet = pick(mon.omzet), kosten = pick(mon.kosten);
  return {
    mon, income, costs, omzetList: reduce(mon.excl), inclList: reduce(mon.incl), kostenList: reduce(mon.cost),
    omzet, kosten, resultaat: round2(omzet - kosten),
    vatDue: pick(mon.vatDue), vatVoor: pick(mon.vatVoor), vat: round2(pick(mon.vatDue) - pick(mon.vatVoor)),
    loon: pick(mon.wage), entries: L.entries.filter(e => scope.months.includes(monthIdx(e.day))),
    days: L.days.filter(d => scope.months.includes(monthIdx(d.id.slice(4)))), km: L.km.filter(inS),
  };
}

// Wat staat er open en wat zit er in het bedrijf (voor het jaaroverzicht)
export function position(L, today = ymd()) {
  const open = (L.data.invoices || []).filter(i => i.status !== 'betaald' && yearOf(i.date) <= L.year);
  const boekwaarde = round2(sum(L.investments, d => d.bookEnd));
  return {
    debiteuren: round2(sum(open, i => i.totalIncl)), aantalOpen: open.length,
    teLaat: open.filter(i => invoiceStatus(i, today) === 'te-laat'), boekwaarde,
  };
}

// Vaste lasten die in een maand nog niet geboekt zijn (id = vl-<lastId>-<maand>)
export const fixedId = (expenseId, ym) => `vl-${expenseId}-${ym}`;
export function unbookedFixed(data, ym) {
  const inMonth = (data.purchases || []).filter(p => String(p.date).startsWith(ym));
  const ids = new Set((data.purchases || []).map(p => p.id));
  return (data.expenses || []).filter(e => e.frequency !== 'eenmalig')
    .filter(e => !ids.has(fixedId(e.id, ym)))
    // Al met de hand geboekt? Zelfde categorie en (bijna) zelfde bedrag in die maand
    .filter(e => !inMonth.some(p => (p.category || 'overig') === (e.category || guessCategory(e.name)) && Math.abs(num(p.amountIncl) - fixedAmount(e, ym)) <= fixedAmount(e, ym) * .15));
}
// Maandbedrag van een vaste last. Per week: × het aantal maandagen in die maand,
// zonder maand het gemiddelde (52/12).
export function fixedAmount(e, ym) {
  if (e.frequency !== 'weekly') return round2(num(e.amount));
  if (!ym) return round2(num(e.amount) * 52 / 12);
  const [y, m] = ym.split('-').map(Number), days = new Date(y, m, 0).getDate(), first = (8 - new Date(y, m - 1, 1).getDay()) % 7 + 1;
  return round2(num(e.amount) * (Math.floor((days - first) / 7) + 1));
}

// Kasblik op één maand voor Inkomen en Dashboard: wat kwam binnen, wat ging eruit en welke
// vaste lasten komen nog. Platformcommissie zit al in de uitbetaling, Olijf staat los hiervan.
export function cashMonth(data, ym) {
  const earned = round2(sum(dayEntries(data.rides).filter(e => e.day.startsWith(ym)), e => e.amount));
  const booked = round2(
    sum((data.purchases || []).filter(p => String(p.date).startsWith(ym) && p.adminId !== 'olijfolie'), p => num(p.amountIncl))
    + sum((data.expenses || []).filter(e => e.frequency === 'eenmalig' && String(e.date || '').startsWith(ym)), e => num(e.amount)));
  const toBook = round2(sum(unbookedFixed(data, ym), e => fixedAmount(e, ym)));
  const fixed = round2(sum((data.expenses || []).filter(e => e.frequency !== 'eenmalig'), e => fixedAmount(e)));
  return { earned, booked, toBook, costs: round2(booked + toBook), netto: round2(earned - booked - toBook), fixed, breakEven: round2(fixed / 30) };
}

// Welke jaren bevatten data?
export function yearsWithData(data, today = ymd()) {
  const s = new Set([yearOf(today), yearOf(today) - 1]);
  for (const r of data.rides || []) s.add(yearOf(rideDay(r)));
  for (const k of ['invoices', 'purchases', 'expenses', 'kmLog']) for (const r of data[k] || []) if (r.date) s.add(yearOf(r.date));
  return [...s].filter(y => y > 2000 && y < 2100).sort((a, b) => b - a);
}

// ─── CONTROLE ────────────────────────────────────────────────────────────────
// De vragen die een boekhouder zou stellen vóór hij een aangifte indient.
// level: 'fout' (moet je oplossen) · 'let-op' · 'tip'
export function audit(L, today = ymd()) {
  const out = [], { year, data } = L;
  const thisMonth = today.slice(0, 7);
  const done = (m) => `${year}-${pad2(m + 1)}` < thisMonth;
  const names = (ms) => ms.map(m => MONTHS_SHORT[m]).join(', ');
  const eur = (v) => '€ ' + Math.round(v).toLocaleString('nl-NL');
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // Ingediende aangifte wijkt af van de boeken
  for (let q = 0; q < 4; q++) {
    const v = vatReturn(L, q);
    if (v.filed && Math.abs(v.diff) >= 1) out.push({
      level: 'fout', id: `btw-diff-${q}`, tab: 'btw', q,
      title: `Btw ${q + 1}e kwartaal wijkt af van je aangifte`,
      text: `Verschil ${eur(Math.abs(v.diff))} ${v.diff > 0 ? 'extra te betalen' : 'terug te vragen'}. ${Math.abs(v.diff) <= 1000 ? 'Tot € 1.000 mag je dit meenemen in de volgende aangifte.' : 'Boven € 1.000 dien je een suppletie in.'}`,
    });
  }

  // Platforms zonder bruto-opgave
  for (const id of ['uber', 'bolt']) {
    const ms = [...new Set(L.entries.filter(e => e.channel === id && !e.commission && !L.statements.some(s => s.channel === id && monthIdx(s.ym) === monthIdx(e.day))).map(e => monthIdx(e.day)))].filter(done);
    if (ms.length) out.push({
      level: 'fout', id: `stmt-${id}`, tab: 'inkomen',
      title: `${channel(id).label}: afrekening ontbreekt (${names(ms)})`,
      text: 'Je boekt nu de uitbetaling. Btw gaat over de ritprijs vóór commissie, dus de aangifte is te laag en je mist de btw op de commissie. Vul de maandafrekening in.',
    });
  }
  const legacy = L.entries.filter(e => e.channel === 'taxi');
  if (legacy.length) out.push({
    level: 'let-op', id: 'legacy', tab: 'inkomen',
    title: `${plural(new Set(legacy.map(e => e.day)).size, 'dag', 'dagen')} zonder bron (${eur(sum(legacy, e => e.amount))})`,
    text: 'Dagtotalen uit de oude registratie. Er is 9% btw over het genoteerde bedrag gerekend. Zat daar Uber of Bolt bij, vul dan per maand de afrekening in; de rest wordt vanzelf verrekend.',
  });
  const inDaily = L.excluded.filter(e => e.reason === 'dagtotaal');
  if (inDaily.length) out.push({
    level: 'let-op', id: 'in-daily', tab: 'winst',
    title: `${plural(inDaily.length, 'taxifactuur telt', 'taxifacturen tellen')} niet apart mee (${eur(sum(inDaily, e => e.amount))})`,
    text: `Aanname voor ${year}: deze ritten zitten al in je dagtotalen. Klopt dat niet, zet het dan om bij Winst → Instellingen ${year}.`,
  });

  // Via factuur genoteerd versus echt gefactureerd
  for (const ch of new Set(L.excluded.filter(e => e.reason === 'factuur').map(e => e.channel))) {
    const noted = round2(sum(L.excluded.filter(e => e.reason === 'factuur' && e.channel === ch && monthIdx(e.day) >= 0 && done(monthIdx(e.day))), e => e.amount));
    const billed = round2(sum(L.income.filter(x => x.src === 'factuur' && (x.channel === ch || (ch !== 'adab' && x.channel === 'factuur'))), x => x.incl));
    if (noted - billed > 1) out.push({
      level: 'fout', id: `unbilled-${ch}`, tab: 'facturen',
      title: `${channel(ch).label}: ${eur(noted - billed)} nog niet gefactureerd`,
      text: `Je noteerde ${eur(noted)} "via factuur", maar er staat voor ${eur(billed)} aan facturen. Zonder factuur telt dit niet mee als omzet.`,
    });
  }

  // Facturen
  const invs = (data.invoices || []).filter(i => yearOf(i.date) === year);
  const late = invs.filter(i => invoiceStatus(i, today) === 'te-laat');
  if (late.length) out.push({
    level: 'let-op', id: 'late', tab: 'facturen', filter: 'te-laat',
    title: `${plural(late.length, 'factuur', 'facturen')} over de betaaldatum (${eur(sum(late, i => i.totalIncl))})`,
    text: late.slice(0, 3).map(i => `${i.number || ''} ${i.client?.name || ''}`.trim()).join(' · '),
  });
  const noNote = invs.filter(i => (i.lines || []).some(l => Number(l.vatRate ?? 0) === 0 && num(l.amountExcl) !== 0) && !i.vatNote);
  if (noNote.length) out.push({
    level: 'let-op', id: 'no-note', tab: 'facturen',
    title: `${plural(noNote.length, 'factuur', 'facturen')} met 0% btw zonder reden`,
    text: `Op een factuur zonder btw hoort te staan waarom (vrijgesteld of verlegd): ${noNote.slice(0, 4).map(i => i.number).join(', ')}.`,
  });
  const series = new Map();
  for (const i of invs) {
    const m = String(i.number || '').match(/^(.*?)(\d+)$/);
    if (m) (series.get(m[1]) || series.set(m[1], []).get(m[1])).push(Number(m[2]));
  }
  for (const [prefix, nums] of series) {
    const set = new Set(nums), max = Math.max(...nums), min = Math.min(...nums);
    const miss = []; for (let n = min; n < max && miss.length < 20; n++) if (!set.has(n)) miss.push(n);
    if (set.size !== nums.length) out.push({ level: 'fout', id: `dup-${prefix}`, tab: 'facturen', title: `Dubbel factuurnummer in ${prefix}…`, text: 'Elk factuurnummer mag maar één keer voorkomen.' });
    if (miss.length) out.push({ level: 'let-op', id: `gap-${prefix}`, tab: 'facturen', title: `Factuurnummer ontbreekt: ${miss.slice(0, 4).map(n => prefix + String(n).padStart(3, '0')).join(', ')}`, text: 'Nummers moeten doorlopen. Verwijderd? Noteer de reden. Maak voortaan een creditfactuur in plaats van verwijderen.' });
  }

  // Kosten
  const noVat = L.costs.filter(c => c.noVat);
  if (noVat.length) out.push({
    level: 'let-op', id: 'no-vat', tab: 'kosten', filter: 'nobtw',
    title: `${plural(noVat.length, 'kostenpost', 'kostenposten')} zonder btw-uitsplitsing (${eur(sum(noVat, c => c.incl))})`,
    text: 'Zolang het btw-bedrag ontbreekt, vraag je die btw niet terug. Open de post en kies het tarief van de bon.',
  });
  const seen = new Map(), dups = [];
  for (const c of L.costs.filter(c => c.src !== 'commissie')) {
    const k = `${c.date}|${c.incl}|${c.party.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6)}`;
    if (seen.has(k)) dups.push(c); else seen.set(k, c);
  }
  if (dups.length) out.push({
    level: 'let-op', id: 'dup-cost', tab: 'kosten',
    title: `${plural(dups.length, 'kostenpost lijkt', 'kostenposten lijken')} dubbel geboekt`,
    text: dups.slice(0, 3).map(c => `${c.party} ${eur(c.incl)} op ${c.date.slice(8)}-${c.date.slice(5, 7)}`).join(' · '),
  });
  const big = L.costs.filter(c => !c.invest && c.src === 'inkoop' && c.excl >= MIN_INVESTERING && ['apparatuur', 'overig', 'telefoon', 'software'].includes(c.category));
  if (big.length) out.push({
    level: 'tip', id: 'invest', tab: 'kosten',
    title: `${plural(big.length, 'aankoop', 'aankopen')} vanaf € ${MIN_INVESTERING}: afschrijven?`,
    text: 'Gaat het langer dan een jaar mee, dan hoort het op de balans en schrijf je het in minimaal 5 jaar af. Totaal boven de drempel geeft recht op investeringsaftrek.',
  });
  if (L.fy.carMode === 'zaak') {
    const drove = [...new Set(L.entries.filter(e => isDriving(e.channel)).map(e => monthIdx(e.day)))].filter(done);
    const fuel = new Set(L.costs.filter(c => c.category === 'brandstof').map(c => c.m));
    const miss = drove.filter(m => !fuel.has(m));
    if (miss.length) out.push({
      level: 'let-op', id: 'fuel', tab: 'kosten',
      title: `Geen brandstof geboekt in ${names(miss)}`,
      text: 'Je reed wel. Zoek de tankbonnen of pastransacties op: 21% btw terug en lagere winstbelasting.',
    });
  }
  const openMonths = Array.from({ length: 12 }, (_, m) => m).filter(m => done(m) && L.entries.some(e => monthIdx(e.day) === m) && unbookedFixed(data, `${year}-${pad2(m + 1)}`).length);
  if (openMonths.length && (data.expenses || []).some(e => e.frequency !== 'eenmalig') && year >= 2027) out.push({
    level: 'let-op', id: 'fixed', tab: 'kosten',
    title: `Vaste lasten niet geboekt (${names(openMonths)})`,
    text: 'Verzekering, lease en abonnementen tellen pas mee als je ze boekt. In Kosten kan dat met één tik per maand.',
  });

  const w = wages(L);
  if (w.source === 'netto') out.push({
    level: 'tip', id: 'loon', tab: 'winst',
    title: 'Loondienst: alleen netto bekend',
    text: 'Voor de belastingschatting is het brutoloon en de ingehouden loonheffing nodig. Neem ze over van je loonstrook of jaaropgaaf.',
  });

  const rank = { fout: 0, 'let-op': 1, tip: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

// ─── JAARSTART ───────────────────────────────────────────────────────────────
// auto(data, L) = true zodra de app zelf ziet dat het gedaan is
export function yearStartTasks(year) {
  return [
    { id: 'btw-q4', title: `Btw-aangifte 4e kwartaal ${year - 1} indienen én betalen`, text: `Uiterlijk 31 januari ${year}. Controleer eerst of je dagomzet erin zit.`, tab: 'btw', year: year - 1, auto: (d) => (d.books || []).some(b => b.id === `btw-${year - 1}-4`) },
    { id: 'km-start', title: `Kilometerstand op 1 januari ${year} noteren`, text: 'Maak ook een foto van de teller. Zonder begin- en eindstand kun je zakelijk en privé niet onderbouwen.', tab: 'km', auto: (d, L) => L.fy.kmStart != null },
    { id: 'fixed', title: 'Vaste lasten invoeren', text: 'Verzekering, lease, telefoon, vergunning. Daarna boek je ze elke maand met één tik.', tab: 'kosten', auto: (d) => (d.expenses || []).some(e => e.frequency === 'monthly' || e.frequency === 'weekly') },
    { id: 'open-inv', title: `Facturen van ${year - 1} nalopen`, text: 'Alles van december verstuurd? Openstaande facturen herinneren. De omzet hoort bij het jaar waarin je het werk deed.', tab: 'facturen' },
    { id: 'statements', title: `Jaaroverzichten Uber en Bolt ${year - 1} downloaden`, text: 'Brutoritten, commissie en btw-facturen. Nodig voor je btw én je aangifte inkomstenbelasting.', tab: 'inkomen', year: year - 1 },
    { id: 'jaaropgaaf', title: `Jaaropgaaf ${year - 1} van je werkgever bewaren`, text: 'Komt meestal in januari of februari. Vul bruto loon en loonheffing in bij Winst.', tab: 'winst', year: year - 1, auto: (d) => yearSettings(d.books, year - 1).loonBruto != null },
    { id: 'va', title: `Voorlopige aanslag ${year} aanvragen of aanpassen`, text: 'Zo betaal je in termijnen en voorkom je een klap achteraf plus belastingrente.', link: 'Mijn Belastingdienst' },
    { id: 'uren', title: `Uren bijhouden vanaf 1 januari`, text: `Voor de zelfstandigenaftrek heb je ${URENCRITERIUM.toLocaleString('nl-NL')} uur nodig, en meer dan de helft van je werktijd in je bedrijf als je ook in loondienst bent. Vul ze in op het dagscherm.`, tab: 'km', auto: (d, L) => L.days.some(x => num(x.hours) > 0) },
    { id: 'bonnen', title: 'Eén vaste plek voor bonnen en facturen', text: 'Bewaarplicht: 7 jaar. Scan of foto mag, mits volledig en leesbaar.' },
  ];
}
