// Gedeelde bouwstenen voor pdf's: jsPDF laden (lokaal, werkt dus ook offline),
// tekst opschonen voor de standaardfonts, het vector-logo en het delen van bestanden.
import { fmtNum } from './utils.js';

export function fmtMoneyPDF(n) { return '€ ' + fmtNum(n, 2); }

// jsPDF-standaardfonts kennen alleen WinAnsi (Latin-1 + €, “”, –, …). Alles daarbuiten
// werd onleesbaar ("Şahin" → "^ahin", emoji/pijlen → rommel). Daarom: letters met
// accent terug naar de basisletter, bekende tekens vervangen, de rest weglaten.
const _WIN_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const _PDF_MAP = {
  '→': '->', '←': '<-', '⇒': '=>', '↔': '<->', '➔': '->', '≈': '~', '✓': 'v', '✔': 'v',
  '−': '-', '‐': '-', '‑': '-', ' ': ' ', ' ': ' ', '​': '', '\t': ' ',
  'ı': 'i', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ħ': 'h', 'ŀ': 'l',
};
export function pdfText(s) {
  return String(s ?? '').replace(/\r/g, '').replace(/[^\n\x20-\x7E\xA0-\xFF]/g, ch => {
    if (_WIN_EXTRA.includes(ch)) return ch;
    if (_PDF_MAP[ch] != null) return _PDF_MAP[ch];
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return base !== ch && /^[\x20-\x7E\xA0-\xFF]+$/.test(base) ? base : '';
  }).replace(/ {2,}/g, ' ');
}

let _loading = null;
export function loadJsPdf() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  _loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/jspdf.umd.min.js', import.meta.url).href;
    s.onload  = () => resolve(window.jspdf.jsPDF);
    s.onerror = () => { _loading = null; reject(new Error('PDF-bibliotheek kon niet laden. Probeer het opnieuw.')); };
    document.head.appendChild(s);
  });
  return _loading;
}

// Nieuw document waarvan alle tekst automatisch door pdfText() gaat
export async function newPdf(opts = {}) {
  const JsPDF = await loadJsPdf();
  const doc = new JsPDF({ unit: 'mm', format: 'a4', ...opts });
  const _text = doc.text.bind(doc), _split = doc.splitTextToSize.bind(doc), _width = doc.getTextWidth.bind(doc);
  doc.text = (t, ...rest) => _text(Array.isArray(t) ? t.map(pdfText) : pdfText(t), ...rest);
  doc.splitTextToSize = (t, w, o) => _split(pdfText(t), w, o);
  doc.getTextWidth = (t) => _width(pdfText(t));
  return doc;
}

// Delen via het iOS-deelmenu (Bestanden, Mail, WhatsApp…), anders downloaden.
// Geeft 'gedeeld' | 'opgeslagen' | 'geannuleerd' terug.
export async function shareFile(blob, filename, title = filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ title, files: [file] }); return 'gedeeld'; }
    catch (e) {
      if (e.name === 'AbortError') return 'geannuleerd';
      // NotAllowedError: te lang na de tik (iOS) → gewoon downloaden
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'opgeslagen';
}

// Vector-logo (geen afbeelding nodig) — taxi-badge of blad, in accentkleur
export function drawCompanyLogo(doc, bedrijf, x, y, s, TAUPE, DARK) {
  // Afgeronde badge in accentkleur
  doc.setFillColor(...TAUPE);
  doc.roundedRect(x, y, s, s, s * 0.17, s * 0.17, 'F');

  const glyph = bedrijf.logoGlyph || (bedrijf.id === 'olijfolie' ? 'leaf' : 'taxi');

  if (glyph === 'taxi') {
    // Witte taxi-silhouet
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x + s * 0.30, y + s * 0.24, s * 0.40, s * 0.18, 0.5, 0.5, 'F'); // dak
    doc.roundedRect(x + s * 0.15, y + s * 0.40, s * 0.70, s * 0.26, 0.9, 0.9, 'F'); // body
    // Dambord-streep (taupe blokjes op de body)
    doc.setFillColor(...TAUPE);
    const cw = s * 0.075, cby = y + s * 0.46;
    for (let i = 0; i < 3; i++) doc.rect(x + s * 0.31 + i * cw * 1.5, cby, cw, cw, 'F');
    // Wielen (donker) met witte naaf
    const wy = y + s * 0.70, r = s * 0.105;
    doc.setFillColor(...DARK);
    doc.circle(x + s * 0.33, wy, r, 'F');
    doc.circle(x + s * 0.67, wy, r, 'F');
    doc.setFillColor(255, 255, 255);
    doc.circle(x + s * 0.33, wy, r * 0.42, 'F');
    doc.circle(x + s * 0.67, wy, r * 0.42, 'F');
  } else if (glyph === 'ball') {
    // Bal-silhouet: witte bal met vijfhoek + naden in accentkleur
    const cx = x + s / 2, cy = y + s / 2, r = s * 0.32;
    doc.setFillColor(255, 255, 255);
    doc.circle(cx, cy, r, 'F');
    const pts = [0, 1, 2, 3, 4].map(i => {
      const a = -Math.PI / 2 + i * 2 * Math.PI / 5;
      return [cx + Math.cos(a) * r * 0.42, cy + Math.sin(a) * r * 0.42, cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    });
    doc.setFillColor(...TAUPE);
    doc.setDrawColor(...TAUPE); doc.setLineWidth(0.35);
    doc.lines(pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]), pts[0][0], pts[0][1], [1, 1], 'FD', true);
    pts.forEach(p => doc.line(p[0], p[1], p[2], p[3]));
  } else if (glyph === 'letter') {
    // Monogram: eerste letter van de naam in wit
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(s * 2.2);
    doc.setTextColor(255, 255, 255);
    doc.text((bedrijf.naam || bedrijf.label || '?').charAt(0).toUpperCase(), x + s / 2, y + s * 0.72, { align: 'center' });
  } else {
    // Blad-silhouet voor olijfolie
    doc.setFillColor(255, 255, 255);
    doc.ellipse(x + s * 0.5, y + s * 0.5, s * 0.17, s * 0.31, 'F');
    doc.setDrawColor(...TAUPE); doc.setLineWidth(0.45);
    doc.line(x + s * 0.5, y + s * 0.24, x + s * 0.5, y + s * 0.74);
  }
}
