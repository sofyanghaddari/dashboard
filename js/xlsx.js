// Mini-schrijver voor echte Excel-bestanden (.xlsx) zonder library: opmaak, formules,
// bevroren koppen, filters, printinstellingen en grafieken. Opent in Excel, Numbers,
// Google Sheets en de iPhone-voorvertoning.
//
//   const wb = new Workbook({ title, author });
//   const ws = wb.sheet('Kosten', { cols: [12, 30, 14], freeze: [5, 1], landscape: true });
//   ws.row([{ v: 'Datum', s: 'head' }, …], { h: 22 });
//   const blob = wb.blob();
//
// Cel: null | tekst | getal | { v, s, f }  (f = formule zonder "=", v = berekende waarde)
// Stijl `s`: woorden door spaties, bv. 'money bold top' — zie STYLE hieronder.

const esc = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function colName(i) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
  return s;
}
export const ref = (col, row) => colName(col) + (row + 1);

// yyyy-mm-dd → Excel-dagnummer (tijdzone-onafhankelijk)
export function dateSerial(d) {
  const [y, m, day] = String(d).slice(0, 10).split('-').map(Number);
  return y && m && day ? Math.round(Date.UTC(y, m - 1, day) / 86400000) + 25569 : null;
}

const INK = '1F2328', DIM = '6B7078', LINE = 'D9DCE1', HEAD = '1F2A37', GOLD = '8A6A1F', SOFT = 'F4F1EA', BAND = 'FAFAF8';
const MONEY = '#,##0.00;[Red]-#,##0.00;"–"';
const STYLE = {
  // lettertype
  bold: { font: { b: 1 } }, italic: { font: { i: 1 } }, dim: { font: { color: DIM } },
  gold: { font: { color: GOLD } }, red: { font: { color: 'B3261E' } }, green: { font: { color: '1E7B46' } },
  small: { font: { sz: 9 } }, big: { font: { sz: 15, b: 1 } },
  title: { font: { sz: 20, b: 1, color: INK } },
  h2: { font: { sz: 13, b: 1, color: GOLD }, align: { vertical: 'bottom' } },
  // getalnotaties
  money: { num: MONEY, align: { horizontal: 'right' } },
  euro: { num: '"€ "#,##0.00;[Red]"€ "-#,##0.00', align: { horizontal: 'right' } },
  euro0: { num: '"€ "#,##0;[Red]"€ "-#,##0', align: { horizontal: 'right' } },
  int: { num: '#,##0;[Red]-#,##0;"–"', align: { horizontal: 'right' } },
  dec1: { num: '#,##0.0;[Red]-#,##0.0;"–"', align: { horizontal: 'right' } },
  pct: { num: '0%', align: { horizontal: 'right' } }, pct1: { num: '0.0%', align: { horizontal: 'right' } },
  rate: { num: '0"%"', align: { horizontal: 'right' } },
  date: { num: 'dd-mm-yyyy', align: { horizontal: 'left' } },
  // vlakken en lijnen
  head: { font: { b: 1, color: 'FFFFFF' }, fill: HEAD, align: { vertical: 'center', wrapText: 1 } },
  sub: { font: { b: 1 }, fill: SOFT },
  band: { fill: BAND },
  card: { fill: SOFT }, warn: { fill: 'FCEBE9' }, okay: { fill: 'E8F4EC' }, hint: { fill: 'FDF5E0' },
  line: { border: { bottom: ['hair', LINE] } },
  top: { border: { top: ['thin', INK] } },
  total: { font: { b: 1 }, border: { top: ['thin', INK], bottom: ['double', INK] } },
  // uitlijning
  right: { align: { horizontal: 'right' } }, center: { align: { horizontal: 'center' } },
  wrap: { align: { wrapText: 1, vertical: 'top' } }, mid: { align: { vertical: 'center' } },
  indent: { align: { indent: 1, horizontal: 'left' } },
};

export class Workbook {
  constructor({ title = '', author = '' } = {}) {
    this.title = title; this.author = author;
    this.sheets = [];
    this.strings = new Map(); this.stringCount = 0;
    this.fonts = new Map(); this.fills = new Map(); this.borders = new Map(); this.nums = new Map(); this.xfs = new Map();
    this._id(this.fills, '<fill><patternFill patternType="none"/></fill>');
    this._id(this.fills, '<fill><patternFill patternType="gray125"/></fill>');
    this.style('');
  }
  _id(map, key) { if (!map.has(key)) map.set(key, map.size); return map.get(key); }

  style(names) {
    const o = { font: { sz: 10.5, color: INK }, fill: null, border: {}, num: null, align: {} };
    for (const n of String(names).split(' ').filter(Boolean)) {
      const s = STYLE[n]; if (!s) throw new Error('Onbekende stijl: ' + n);
      if (s.font) Object.assign(o.font, s.font);
      if (s.fill) o.fill = s.fill;
      if (s.border) Object.assign(o.border, s.border);
      if (s.num) o.num = s.num;
      if (s.align) Object.assign(o.align, s.align);
    }
    const f = o.font;
    const font = this._id(this.fonts, `<font>${f.b ? '<b/>' : ''}${f.i ? '<i/>' : ''}<sz val="${f.sz}"/><color rgb="FF${f.color}"/><name val="Calibri"/><family val="2"/></font>`);
    const fill = o.fill ? this._id(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${o.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (k) => o.border[k] ? `<${k} style="${o.border[k][0]}"><color rgb="FF${o.border[k][1]}"/></${k}>` : `<${k}/>`;
    const border = this._id(this.borders, `<border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border>`);
    const num = o.num ? 164 + this._id(this.nums, o.num) : 0;
    const align = Object.entries(o.align).map(([k, v]) => ` ${k}="${v}"`).join('');
    return this._id(this.xfs, `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"${num ? ' applyNumberFormat="1"' : ''} applyFont="1"${fill ? ' applyFill="1"' : ''} applyBorder="1"${align ? ` applyAlignment="1"><alignment${align}/></xf>` : '/>'}`);
  }
  string(s) {
    this.stringCount++;
    return this._id(this.strings, String(s).slice(0, 32000));
  }
  sheet(name, opts) { const s = new Sheet(this, name, opts); this.sheets.push(s); return s; }

  blob() {
    const files = {};
    const sheetXml = this.sheets.map((s, i) => s.xml(i));
    let chartNo = 0, drawNo = 0;
    const types = [];
    this.sheets.forEach((s, i) => {
      files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml[i];
      if (!s.charts.length) return;
      drawNo++;
      const rels = [], anchors = [];
      s.charts.forEach((c, j) => {
        chartNo++;
        files[`xl/charts/chart${chartNo}.xml`] = chartXml(c);
        types.push(`<Override PartName="/xl/charts/chart${chartNo}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
        rels.push(`<Relationship Id="rId${j + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${chartNo}.xml"/>`);
        anchors.push(anchorXml(c, j));
      });
      files[`xl/drawings/drawing${drawNo}.xml`] = `${XML}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchors.join('')}</xdr:wsDr>`;
      files[`xl/drawings/_rels/drawing${drawNo}.xml.rels`] = `${XML}<Relationships xmlns="${REL}">${rels.join('')}</Relationships>`;
      files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = `${XML}<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${drawNo}.xml"/></Relationships>`;
      types.push(`<Override PartName="/xl/drawings/drawing${drawNo}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    });
    const list = (map, tag) => `<${tag} count="${map.size}">${[...map.keys()].join('')}</${tag}>`;
    files['xl/styles.xml'] = `${XML}<styleSheet xmlns="${NS}">${this.nums.size ? `<numFmts count="${this.nums.size}">${[...this.nums].map(([f, i]) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>` : ''}${list(this.fonts, 'fonts')}${list(this.fills, 'fills')}${list(this.borders, 'borders')}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${list(this.xfs, 'cellXfs')}<cellStyles count="1"><cellStyle name="Standaard" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    files['xl/sharedStrings.xml'] = `${XML}<sst xmlns="${NS}" count="${this.stringCount}" uniqueCount="${this.strings.size}">${[...this.strings.keys()].map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`;
    const names = [];
    this.sheets.forEach((s, i) => {
      const q = `'${s.name.replace(/'/g, "''")}'`;
      if (s.filterRef) names.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${esc(q)}!${s.filterRef.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>`);
      if (s.opts.repeat != null) names.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${esc(q)}!$${s.opts.repeat + 1}:$${s.opts.repeat + 1}</definedName>`);
    });
    files['xl/workbook.xml'] = `${XML}<workbook xmlns="${NS}" xmlns:r="${RNS}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="17000" activeTab="0"/></bookViews><sheets>${this.sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${names.length ? `<definedNames>${names.join('')}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
    const n = this.sheets.length;
    files['xl/_rels/workbook.xml.rels'] = `${XML}<Relationships xmlns="${REL}">${this.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${RNS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 1}" Type="${RNS}/styles" Target="styles.xml"/><Relationship Id="rId${n + 2}" Type="${RNS}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
    const now = new Date().toISOString().slice(0, 19) + 'Z';
    files['docProps/core.xml'] = `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(this.title)}</dc:title><dc:creator>${esc(this.author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`;
    files['_rels/.rels'] = `${XML}<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${RNS}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
    const ordered = {
      '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${this.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${types.join('')}</Types>`,
      ...files,
    };
    return new Blob([zip(ordered)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

class Sheet {
  constructor(wb, name, opts = {}) {
    this.wb = wb;
    this.name = String(name).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    this.opts = opts;
    this.rows = []; this.merges = []; this.charts = []; this.filterRef = null;
  }
  get n() { return this.rows.length; }
  // Voegt een rij toe; geeft het rijnummer (0-based) terug
  row(cells = [], opts = {}) { this.rows.push({ cells, ...opts }); return this.rows.length - 1; }
  gap(h = 8) { return this.row([], { h }); }
  merge(r, c1, c2, r2 = r) { this.merges.push(`${ref(c1, r)}:${ref(c2, r2)}`); return this; }
  filter(r1, c1, r2, c2) { this.filterRef = `${ref(c1, r1)}:${ref(c2, r2)}`; return this; }
  chart(c) { this.charts.push({ ...c, sheet: this.name }); return this; }

  xml(index) {
    const o = this.opts, wb = this.wb;
    const body = this.rows.map((r, ri) => {
      const cells = r.cells.map((c, ci) => this.cell(c, ri, ci)).join('');
      if (!cells && !r.h) return '';
      return `<row r="${ri + 1}"${r.h ? ` ht="${r.h}" customHeight="1"` : ''}>${cells}</row>`;
    }).join('');
    const maxC = Math.max(1, ...this.rows.map(r => r.cells.length));
    const [fr, fc] = o.freeze || [0, 0];
    const pane = fr || fc ? `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${ref(fc, fr)}" activePane="${fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : '';
    const cols = (o.cols || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    return `${XML}<worksheet xmlns="${NS}" xmlns:r="${RNS}"><sheetPr>${o.tab ? `<tabColor rgb="FF${o.tab}"/>` : ''}<pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${ref(maxC - 1, Math.max(0, this.rows.length - 1))}"/><sheetViews><sheetView${index === 0 ? ' tabSelected="1"' : ''} showGridLines="0" workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="16" customHeight="1"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${body}</sheetData>${this.filterRef ? `<autoFilter ref="${this.filterRef}"/>` : ''}${this.merges.length ? `<mergeCells count="${this.merges.length}">${this.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<printOptions horizontalCentered="1"/><pageMargins left="0.45" right="0.45" top="0.55" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${o.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="${o.onePage ? 1 : 0}"/><headerFooter><oddFooter>&amp;L&amp;8${esc(wb.title).replace(/&(?!amp;|lt;|gt;|quot;)/g, '&amp;')}&amp;C&amp;8&amp;A&amp;R&amp;8Pagina &amp;P van &amp;N</oddFooter></headerFooter>${this.charts.length ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
  }

  cell(c, ri, ci) {
    if (c == null || c === '') return '';
    const o = typeof c === 'object' ? c : { v: c };
    const s = this.wb.style(o.s || '');
    const at = ref(ci, ri), sAttr = s ? ` s="${s}"` : '';
    let v = o.v;
    if (/\bdate\b/.test(o.s || '') && typeof v === 'string') v = dateSerial(v);
    if (o.f) return `<c r="${at}"${sAttr}><f>${esc(o.f)}</f>${v != null && isFinite(v) ? `<v>${v}</v>` : ''}</c>`;
    if (v == null || v === '') return s ? `<c r="${at}"${sAttr}/>` : '';
    if (typeof v === 'number') return isFinite(v) ? `<c r="${at}"${sAttr}><v>${v}</v></c>` : '';
    return `<c r="${at}"${sAttr} t="s"><v>${this.wb.string(v)}</v></c>`;
  }
}

// ─── GRAFIEK ─────────────────────────────────────────────────────────────────
// { title, stacked, at: [kol, rij, kol2, rij2], cats: 'Blad!$A$1:$A$12', series: [{ name, vals, color, cache }] , catCache }
function chartXml(c) {
  const cache = (arr, tag, num) => arr ? `<c:${tag}>${num ? '<c:formatCode>General</c:formatCode>' : ''}<c:ptCount val="${arr.length}"/>${arr.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join('')}</c:${tag}>` : '';
  const txt = (sz, color = '52565C', b = 0) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}" b="${b}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="nl-NL"/></a:p></c:txPr>`;
  const ser = c.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>${esc(s.nameRef)}</c:f>${cache([s.name], 'strCache')}</c:strRef></c:tx><c:spPr><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr><c:invertIfNegative val="0"/><c:cat><c:strRef><c:f>${esc(c.cats)}</c:f>${cache(c.catCache, 'strCache')}</c:strRef></c:cat><c:val><c:numRef><c:f>${esc(s.vals)}</c:f>${cache(s.cache, 'numCache', true)}</c:numRef></c:val></c:ser>`).join('');
  return `${XML}<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${RNS}"><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"/></a:pPr><a:r><a:rPr lang="nl-NL" sz="1200" b="1"><a:solidFill><a:srgbClr val="${INK}"/></a:solidFill></a:rPr><a:t>${esc(c.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="${c.stacked ? 'stacked' : 'clustered'}"/><c:varyColors val="0"/>${ser}<c:gapWidth val="${c.stacked ? 60 : 70}"/><c:overlap val="${c.stacked ? 100 : -5}"/><c:axId val="111"/><c:axId val="222"/></c:barChart><c:catAx><c:axId val="111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="C5C9CF"/></a:solidFill></a:ln></c:spPr>${txt(900)}<c:crossAx val="222"/><c:crosses val="autoZero"/></c:catAx><c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E6E8EB"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${txt(900)}<c:crossAx val="111"/><c:crosses val="autoZero"/></c:valAx></c:plotArea>${c.series.length > 1 ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${txt(900)}</c:legend>` : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="${LINE}"/></a:solidFill></a:ln></c:spPr></c:chartSpace>`;
}
function anchorXml(c, i) {
  const [c1, r1, c2, r2] = c.at;
  const pt = (tag, col, row) => `<xdr:${tag}><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${tag}>`;
  return `<xdr:twoCellAnchor>${pt('from', c1, r1)}${pt('to', c2, r2)}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Grafiek ${i + 1}" descr="${esc(c.title)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${RNS}" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
}

// ─── ZIP (zonder compressie) ─────────────────────────────────────────────────
let _crc = null;
function crc32(buf) {
  if (!_crc) {
    _crc = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; _crc[n] = c >>> 0; }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = _crc[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
export function zip(files) {
  const te = new TextEncoder(), parts = [], central = [];
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nm = te.encode(name), data = content instanceof Uint8Array ? content : te.encode(content), crc = crc32(data);
    const head = (sig, extra) => {
      const size = sig === 0x04034b50 ? 30 : 46, b = new Uint8Array(size + nm.length), v = new DataView(b.buffer);
      v.setUint32(0, sig, true);
      let p = 4;
      if (extra) { v.setUint16(p, 20, true); p += 2; }
      v.setUint16(p, 20, true); v.setUint16(p + 2, 0x0800, true); v.setUint16(p + 4, 0, true);
      v.setUint16(p + 6, time, true); v.setUint16(p + 8, date, true); v.setUint32(p + 10, crc, true);
      v.setUint32(p + 14, data.length, true); v.setUint32(p + 18, data.length, true); v.setUint16(p + 22, nm.length, true);
      if (extra) v.setUint32(42, offset, true);
      b.set(nm, size);
      return b;
    };
    const local = head(0x04034b50, false);
    central.push(head(0x02014b50, true));
    parts.push(local, data);
    offset += local.length + data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, central.length, true); v.setUint16(10, central.length, true);
  v.setUint32(12, cdSize, true); v.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}
