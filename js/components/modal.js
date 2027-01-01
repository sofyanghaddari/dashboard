const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// Animated dismiss — adds .closing class so CSS handles the fade+slide.
function dismissBackdrop(backdrop, cleanup) {
  if (reduced()) {
    backdrop.remove();
    cleanup?.();
    return;
  }
  backdrop.classList.add('closing');
  setTimeout(() => { backdrop.remove(); cleanup?.(); }, 210);
}

export function openModal(title, bodyHTML, onSubmit) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title-label">
      <button type="button" class="modal-close" id="modal-cancel" aria-label="Sluiten">×</button>
      <h2 id="modal-title-label"></h2>
      <form id="modal-form">${bodyHTML}
        <div class="row" style="margin-top:16px">
          <button type="submit" class="btn block">Opslaan</button>
        </div>
      </form>
    </div>`;
  backdrop.querySelector('#modal-title-label').textContent = title;
  document.body.appendChild(backdrop);

  const escHandler = (e) => { if (e.key === 'Escape') close(); };
  const close = () => dismissBackdrop(backdrop, () => document.removeEventListener('keydown', escHandler));

  backdrop.querySelector('#modal-cancel').onclick = close;
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', escHandler);

  // Focus trap
  const modal = backdrop.querySelector('.modal');
  modal.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const items = [...modal.querySelectorAll(FOCUSABLE)];
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first) { e.preventDefault(); last.focus(); }
    } else {
      if (document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  setTimeout(() => { const f = modal.querySelector(FOCUSABLE); if (f) f.focus(); }, 50);

  backdrop.querySelector('#modal-form').onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    try {
      await onSubmit(data);
      close();
    } catch (err) {
      let errEl = e.target.querySelector('.modal-form-err');
      if (!errEl) {
        errEl = document.createElement('p');
        errEl.className = 'modal-form-err';
        errEl.style.cssText = 'color:var(--danger);margin:8px 0 0;font-size:.88rem';
        e.target.querySelector('.row').before(errEl);
      }
      errEl.textContent = err.message || 'Er is iets misgegaan';
    }
  };
  return close;
}

// Vrij in te delen venster (geen vast formulier). `guard` mag sluiten tegenhouden:
// geeft hij (async) false terug, dan blijft het venster open.
export function openSheet({ title, sub = '', html, foot = '', cls = '', guard = null, onClose = null }) {
  const back = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal bx-sheet ${cls}" role="dialog" aria-modal="true" aria-label="${escapeHTML(title)}" tabindex="-1">
      <button type="button" class="modal-close" aria-label="Sluiten">×</button>
      <h2 class="bx-sheet-title">${escapeHTML(title)}</h2>
      ${sub ? `<p class="bx-sheet-sub">${sub}</p>` : ''}
      <div class="bx-sheet-body">${html}</div>
      ${foot ? `<div class="bx-sheet-foot">${foot}</div>` : ''}
    </div>`;
  document.body.appendChild(backdrop);
  const root = backdrop.querySelector('.modal');
  const close = () => dismissBackdrop(backdrop, () => { document.removeEventListener('keydown', onKey); back?.focus?.({ preventScroll: true }); onClose?.(); });
  const tryClose = async () => { if (!guard || await guard() !== false) close(); };
  // Alleen het bovenste venster reageert op Escape
  const onKey = (e) => { if (e.key === 'Escape' && [...document.querySelectorAll('.modal-backdrop')].pop() === backdrop) tryClose(); };
  document.addEventListener('keydown', onKey);
  root.querySelector('.modal-close').onclick = tryClose;
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) tryClose(); });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const items = [...root.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  root.focus({ preventScroll: true });
  return { root, close, tryClose, $: (q) => root.querySelector(q), $$: (q) => [...root.querySelectorAll(q)] };
}

export function confirmModal(message, { title = 'Bevestigen', confirmLabel = 'Doorgaan', danger = false } = {}) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="cm-title" style="max-width:360px">
        <h2 id="cm-title" style="margin-bottom:10px">${escapeHTML(title)}</h2>
        <p style="color:var(--text-dim);font-size:.92rem;line-height:1.5;margin-bottom:20px">${escapeHTML(message)}</p>
        <div style="display:flex;gap:10px">
          <button class="btn secondary block" id="cm-cancel">Annuleren</button>
          <button class="btn block ${danger ? 'danger' : ''}" id="cm-ok">${escapeHTML(confirmLabel)}</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const finish = (result) => { dismissBackdrop(backdrop); resolve(result); };
    backdrop.querySelector('#cm-cancel').onclick = () => finish(false);
    backdrop.querySelector('#cm-ok').onclick     = () => finish(true);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) finish(false); });
    const esc = (e) => { if (e.key === 'Escape') { document.removeEventListener('keydown', esc); finish(false); } };
    document.addEventListener('keydown', esc);
    setTimeout(() => backdrop.querySelector('#cm-cancel').focus(), 50);
  });
}

function escapeHTML(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
