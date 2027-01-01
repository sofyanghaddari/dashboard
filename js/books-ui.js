// Gedeelde bouwstenen voor Boekhouding, Inkomen en Stats: staafgrafiek, verdeling, lijstregel
import { fmtMoney, fmtNum, escapeHTML } from './utils.js';
import { MONTHS_SHORT, CHART_ORDER, chartKey, chartLabel } from './ledger.js';

export const eur = (v) => fmtMoney(v, true);
export const money = (v, cls = '') => `<span class="blurred-amount ${cls}">${fmtMoney(v, true)}</span>`;
export const whole = (v) => '€ ' + fmtNum(v, 0);
export const nlDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
export const nlDateLong = (d) => new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
export const chVar = (id) => `var(--ch-${chartKey(id)})`;

// Maandreeksen per bron → vaste kleurvolgorde
export function stackSeries(byChannel, pick = (a) => a) {
  const o = {};
  for (const [ch, arr] of Object.entries(byChannel)) { const k = chartKey(ch); o[k] ||= pick(arr).map(() => 0); pick(arr).forEach((v, i) => { o[k][i] += v; }); }
  return CHART_ORDER.filter(k => o[k]?.some(v => v > 0)).map(k => ({ key: k, label: chartLabel(k), color: `var(--ch-${k})`, values: o[k] }));
}

// Gestapeld (mode 'stack') of naast elkaar ('pair'). Kolommen zijn knoppen: data-col=index
export function barChart(series, { mode = 'stack', labels = MONTHS_SHORT, selected = null, unit = 'maand' } = {}) {
  const n = labels.length, tot = labels.map((_, i) => series.reduce((s, x) => s + Math.max(0, x.values[i] || 0), 0));
  const max = Math.max(1, ...(mode === 'stack' ? tot : series.flatMap(s => s.values)));
  const seg = (s, i, base) => { const v = Math.max(0, s.values[i] || 0); return v ? `<i style="--c:${s.color};height:${(v / base * 100).toFixed(2)}%"></i>` : ''; };
  return `
    <div class="bx-chart${selected != null ? ' has-sel' : ''}">
      <span class="max blurred-amount">${whole(max)}</span>
      ${labels.map((l, i) => {
        const title = series.filter(s => s.values[i]).map(s => `${s.label} ${eur(s.values[i])}`).join(' · ');
        const bars = mode === 'stack'
          ? `<div class="stack" style="height:${(tot[i] / max * 100).toFixed(2)}%">${series.map(s => seg(s, i, tot[i])).join('')}</div>`
          : series.map(s => `<div class="stack" style="height:${((s.values[i] || 0) / max > .004 ? s.values[i] / max * 100 : 0).toFixed(2)}%"><i style="--c:${s.color};height:100%"></i></div>`).join('');
        return `<button type="button" class="col${i === selected ? ' sel' : ''}" data-col="${i}" title="${escapeHTML(title)}" aria-label="${unit} ${l}: ${escapeHTML(title || 'niets')}"><span class="bars">${bars}</span><small>${n > 12 && (i + 1) % 5 && i ? '' : l}</small></button>`;
      }).join('')}
    </div>
    ${series.length > 1 ? `<div class="bx-legend">${series.map(s => `<span><i class="ch-dot" style="--c:${s.color}"></i>${escapeHTML(s.label)}</span>`).join('')}</div>` : ''}`;
}

// [{ id, label, value, color, sub }] → regels met balk en aandeel
export function splitList(rows, { total = rows.reduce((s, r) => s + r.value, 0), tap = false } = {}) {
  const max = Math.max(1, ...rows.map(r => r.value)), tag = tap ? 'button type="button"' : 'div';
  return `<div class="bx-split">${rows.map(r => `
    <${tag} class="r" data-id="${escapeHTML(r.id)}">
      <div class="t">${r.color ? `<i class="ch-dot" style="--c:${r.color}"></i>` : ''}<span>${escapeHTML(r.label)}</span><b class="blurred-amount">${eur(r.value)}</b><em>${total > 0 ? Math.round(r.value / total * 100) + '%' : ''}</em></div>
      <div class="b"><i style="width:${Math.max(0, r.value / max * 100).toFixed(1)}%;--c:${r.color || 'var(--ch-cost)'}"></i></div>
    </${tap ? 'button' : 'div'}>`).join('')}</div>`;
}
