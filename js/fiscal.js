// Fiscale cijfers per jaar + rekenregels inkomstenbelasting (eenmanszaak, onder AOW-leeftijd).
// Puur rekenwerk, geen DOM en geen opslag — ook los te testen in Node.
// Bron: belastingdienst.nl (tarieven, heffingskortingen, Zvw, ondernemersaftrek, KIA).
// Nieuw jaar? Alleen hier een blok toevoegen; alle schermen en exports volgen mee.

export const FISCAL = {
  2025: {
    box1: [[38441, .3582], [76817, .3748], [Infinity, .4950]],
    ahk:  { max: 3068, from: 28406, rate: .06337, zero: 76817 },
    ak:   { to1: 12169, r1: .08053, b1: 980,  to2: 26288, r2: .30030, b2: 5220, to3: 43071, r3: .02258, max: 5599, r4: .0651, zero: 129078 },
    zelfstandigenaftrek: 2470, mkb: .127,
    zvw:  { rate: .0526, max: 75864 },
    km:   .23,
    kia:  { min: 2901, flatFrom: 70602, rate: .28, flat: 19769, downFrom: 130744, down: .0756 },
  },
  2026: {
    box1: [[38883, .3575], [78426, .3756], [Infinity, .4950]],
    ahk:  { max: 3115, from: 29736, rate: .06398, zero: 78426 },
    ak:   { to1: 11965, r1: .08324, b1: 996,  to2: 25845, r2: .31009, b2: 5300, to3: 45592, r3: .01950, max: 5685, r4: .0651, zero: 132920 },
    zelfstandigenaftrek: 1200, mkb: .127,
    zvw:  { rate: .0485, max: 79409 },
    km:   .25,
    kia:  { min: 2901, flatFrom: 71683, rate: .28, flat: 20072, downFrom: 132746, down: .0756 },
  },
  2027: {
    box1: [[39337, .3584], [80819, .3802], [Infinity, .4950]],
    ahk:  { max: 3164, from: 30910, rate: .06340, zero: 80819 },
    ak:   { to1: 12438, r1: .08273, b1: 1029, to2: 26865, r2: .30297, b2: 5400, to3: 47784, r3: .01869, max: 5791, r4: .0651, zero: 136740 },
    zelfstandigenaftrek: 900, mkb: .127,
    zvw:  { rate: .0502, max: 82543 },
    km:   .25,
    // KIA-tabel 2027 nog niet gepubliceerd bij het bouwen: bedragen van 2026
    kia:  { min: 2901, flatFrom: 71683, rate: .28, flat: 20072, downFrom: 132746, down: .0756, voorlopig: true },
  },
};

const YEARS = Object.keys(FISCAL).map(Number).sort((a, b) => a - b);

// Cijfers voor een jaar; buiten de tabel het dichtstbijzijnde jaar met exact:false
export function fiscal(year) {
  const y = Number(year);
  if (FISCAL[y]) return { ...FISCAL[y], year: y, exact: true };
  const near = y < YEARS[0] ? YEARS[0] : YEARS[YEARS.length - 1];
  return { ...FISCAL[near], year: near, exact: false, km: y < 2026 ? .23 : FISCAL[near].km };
}

export const URENCRITERIUM = 1225;
export const MIN_INVESTERING = 450; // excl. btw — vanaf hier afschrijven i.p.v. direct aftrekken

export function box1Tax(income, f) {
  let tax = 0, prev = 0;
  for (const [to, rate] of f.box1) {
    if (income <= prev) break;
    tax += (Math.min(income, to) - prev) * rate;
    prev = to;
  }
  return tax;
}

export function algemeneHeffingskorting(income, f) {
  const { max, from, rate, zero } = f.ahk;
  if (income >= zero) return 0;
  return Math.max(0, max - Math.max(0, income - from) * rate);
}

export function arbeidskorting(work, f) {
  const a = f.ak;
  if (work <= 0 || work >= a.zero) return 0;
  if (work <= a.to1) return work * a.r1;
  if (work <= a.to2) return a.b1 + (work - a.to1) * a.r2;
  if (work <= a.to3) return a.b2 + (work - a.to2) * a.r3;
  return Math.max(0, a.max - (work - a.to3) * a.r4);
}

// Kleinschaligheidsinvesteringsaftrek over het totaal aan investeringen in een jaar
export function kiaDeduction(total, f) {
  const k = f.kia;
  if (total < k.min) return 0;
  if (total <= k.flatFrom) return total * k.rate;
  if (total <= k.downFrom) return k.flat;
  return Math.max(0, k.flat - (total - k.downFrom) * k.down);
}

// Schatting inkomstenbelasting + Zvw over winst uit onderneming en loon samen.
//   winst       = winst na kosten/afschrijving (vóór investeringsaftrek)
//   investering = totaal geïnvesteerd dit jaar (voor de KIA)
//   loonBruto   = fiscaal loon uit de jaaropgaaf, loonheffing = al ingehouden
export function estimateTax({ year, winst = 0, investering = 0, loonBruto = 0, loonheffing = 0, urencriterium = true }) {
  const f = fiscal(year);
  const kia = Math.min(kiaDeduction(investering, f), Math.max(0, winst));
  const winstFiscaal = winst - kia;
  const za = urencriterium ? Math.min(f.zelfstandigenaftrek, Math.max(0, winstFiscaal)) : 0;
  const mkb = (winstFiscaal - za) * f.mkb;
  const belastbareWinst = winstFiscaal - za - mkb;
  const box1 = Math.max(0, belastbareWinst + loonBruto);

  let ib = box1Tax(box1, f);
  // Ondernemersaftrek en mkb-vrijstelling leveren in de hoogste schijf maar het tarief van schijf 2 op
  const topFrom = f.box1[1][0], top = f.box1[2][1], cap = f.box1[1][1];
  const aftrek = Math.max(0, za + mkb);
  const inTop = Math.min(aftrek, Math.max(0, box1 + aftrek - topFrom));
  const tariefsaanpassing = inTop * (top - cap);
  ib += tariefsaanpassing;

  const ahk = algemeneHeffingskorting(box1, f);
  const ak  = arbeidskorting(Math.max(0, winstFiscaal) + loonBruto, f);
  const kortingen = Math.min(ib, ahk + ak);
  const ibNetto = ib - kortingen;
  const zvwGrondslag = Math.min(Math.max(0, belastbareWinst), Math.max(0, f.zvw.max - loonBruto));
  const zvw = zvwGrondslag * f.zvw.rate;
  const teBetalen = ibNetto - loonheffing + zvw;
  return {
    f, kia, winstFiscaal, za, mkb, belastbareWinst, box1, ib, tariefsaanpassing,
    ahk, ak, kortingen, ibNetto, loonheffing, zvwGrondslag, zvw, teBetalen,
  };
}
