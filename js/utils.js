export function uid() { return crypto.randomUUID(); }

// Dag-cutoff: de nieuwe dag begint officieel om 02:00, niet om 00:00.
// Zo telt 01:30 als 'gisteren' ipv 'vandaag' — handig voor taxiritten 's nachts.
export const DAY_CUTOFF_HOUR = 2;

// Geeft de huidige tijd terug, maar verschoven met de cutoff.
// 01:30 → 23:30 vorige dag; 02:00 → 00:00 huidige dag.
export function effectiveNow() {
  return new Date(Date.now() - DAY_CUTOFF_HOUR * 3_600_000);
}

// Pas dezelfde verschuiving toe op een opgeslagen timestamp, zodat je kunt
// bepalen op welke 'effectieve dag' een rit of log-entry valt.
export function effectiveDate(d) {
  return new Date(new Date(d).getTime() - DAY_CUTOFF_HOUR * 3_600_000);
}
// NL-getalnotatie: punt voor duizendtallen, komma voor decimalen (1.455,00)
export function fmtNum(n, decimals = 2) {
  const v = isFinite(n) ? +n : 0;
  const f = 10 ** decimals;
  let [int, dec] = Math.abs(Math.round((v + Math.sign(v) * 1e-9) * f) / f).toFixed(decimals).split('.');
  int = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const neg = v < 0 && (Number(int.replace(/\./g, '')) > 0 || Number(dec || 0) > 0);
  return (neg ? '-' : '') + int + (dec ? ',' + dec : '');
}
export function fmtMoney(n, raw = false) {
  const text = '€ ' + fmtNum(n, 2);
  return raw ? text : `<span class="blurred-amount">${text}</span>`;
}
// Bedrag-invoer tolerant parsen. Het NL-toetsenbord op iPhone typt een KOMMA
// ("187,50"); type="number"-velden maken de waarde dan stilletjes leeg.
// Gebruik daarom type="text" inputmode="decimal" + deze parser.
//   "187,50" → 187.5 · "1.250,50" → 1250.5 · "1,250.50" → 1250.5
//   "1.250" → 1250 (punt + precies 3 cijfers = duizendtal) · "12.5" → 12.5
// Geen geldig getal → NaN (nooit stilletjes een half getal overnemen).
export function parseAmount(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/[€\s\u00a0'’]/g, '').replace(/,-+$/, '');
  if (!s) return NaN;
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    // Beide aanwezig: de laatste is het decimaalteken
    s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (comma >= 0) {
    s = (s.match(/,/g).length > 1) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (dot >= 0) {
    const groups = /^-?\d{1,3}(\.\d{3})+$/.test(s) && !/^-?0\./.test(s);
    if (groups) s = s.replace(/\./g, '');
  }
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
}
// Bedrag als invoerwaarde (zonder duizendpunten, met komma): 1250.5 → "1250,50"
export function amountInput(n) {
  return (n == null || n === '' || !isFinite(n)) ? '' : (Math.round(+n * 100) / 100).toFixed(2).replace('.', ',').replace(/,00$/, '');
}
export const round2 = (n) => Math.round((+n + Math.sign(+n || 0) * 1e-9) * 100) / 100 || 0;
export function todayISO() { return new Date().toISOString(); }
export function ymd(d = new Date()) {
  const x = new Date(d);
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}
export function startOfWeek(d = new Date()) {
  const x = new Date(d); const day = (x.getDay() + 6) % 7;
  x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - day); return x;
}
export function startOfMonth(d = new Date()) {
  const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(1); return x;
}
export function sameDay(a, b) { return ymd(a) === ymd(b); }
export function monthKey(d) {
  const x = new Date(d);
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0');
}
export function escapeHTML(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
}
export function orderedHabits(list) {
  const heads = list.filter(h => !h.after);
  const followers = list.filter(h => h.after);
  const out = [];
  function add(h) { out.push(h); followers.filter(f => f.after === h.id).forEach(add); }
  heads.forEach(add);
  list.forEach(h => { if (!out.some(x => x.id === h.id)) out.push(h); });
  return out;
}
