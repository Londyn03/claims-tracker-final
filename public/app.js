// Claims Tracker frontend
let activeBucket = null;

function money(n) {
  return '$' + Number(n).toFixed(2);
}

// Escape user-entered text before putting it in the page
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
}

function bucketFor(age) {
  if (age <= 30) return '0-30';
  if (age <= 60) return '31-60';
  if (age <= 90) return '61-90';
  return '90+';
}

async function loadAging() {
  const res = await fetch('/api/claims/aging');
  const buckets = await res.json();
  const el = document.getElementById('aging');
  el.innerHTML = '';
  buckets.forEach((b) => {
    const card = document.createElement('div');
    card.className = 'bucket' + (activeBucket === b.bucket ? ' active' : '');
    card.innerHTML = `<div class="label">${b.bucket} days</div><div class="total">${money(b.total)}</div><div class="muted">${b.count} claim(s)</div>`;
    card.onclick = () => {
      activeBucket = activeBucket === b.bucket ? null : b.bucket;
      refresh();
    };
    el.appendChild(card);
  });
}

async function loadPayerReport() {
  const res = await fetch('/api/reports/payers');
  const rows = await res.json();
  document.getElementById('payer-body').innerHTML = rows
    .map((r) => `
      <tr>
        <td>${esc(r.payer)}</td>
        <td>${r.claims}</td>
        <td>${money(r.billed)}</td>
        <td>${money(r.paid)}</td>
        <td>${money(r.outstanding)}</td>
        <td>${r.denialRate}%</td>
      </tr>`)
    .join('');
}

async function loadPayerOptions() {
  const res = await fetch('/api/payers');
  const payers = await res.json();
  const sel = document.getElementById('payer-filter');
  const current = sel.value;
  sel.innerHTML = '<option value="">All payers</option>' +
    payers.map((p) => `<option ${p === current ? 'selected' : ''}>${esc(p)}</option>`).join('');
}

function filterQuery() {
  const params = new URLSearchParams();
  const search = document.getElementById('search').value.trim();
  const payer = document.getElementById('payer-filter').value;
  const status = document.getElementById('status-filter').value;
  if (search) params.set('search', search);
  if (payer) params.set('payer', payer);
  if (status) params.set('status', status);
  if (document.getElementById('overdue-filter').checked) params.set('overdue', 'true');
  return params.toString();
}

async function loadOverdueBanner() {
  const res = await fetch('/api/claims?overdue=true');
  const overdue = await res.json();
  const banner = document.getElementById('overdue-banner');
  banner.hidden = overdue.length === 0;
  banner.textContent = `${overdue.length} claim(s) have an overdue follow-up date.`;
}

async function loadClaims() {
  const res = await fetch('/api/claims?' + filterQuery());
  let claims = await res.json();
  if (activeBucket) {
    claims = claims.filter((c) => c.status !== 'Paid' && bucketFor(c.age) === activeBucket);
  }
  document.getElementById('filter-label').textContent = activeBucket
    ? `Showing unpaid claims ${activeBucket} days old (click the card again to clear)`
    : '';
  const body = document.getElementById('claims-body');
  body.innerHTML = '';
  document.getElementById('empty').hidden = claims.length > 0;

  claims.forEach((c) => {
    const tr = document.createElement('tr');
    if (c.followUpOverdue) tr.className = 'overdue';
    const lastDenial = c.denials.length ? c.denials[c.denials.length - 1] : null;
    tr.innerHTML = `
      <td>${esc(c.patientId)}</td>
      <td>${esc(c.payer)}</td>
      <td>${esc(c.dateOfService)}</td>
      <td>${esc(c.procedureCode)}</td>
      <td>${money(c.amount)}</td>
      <td>${c.age}d</td>
      <td>
        <select data-id="${c.id}">
          ${['Submitted', 'Pending', 'Paid', 'Denied', 'Appealed']
            .map((s) => `<option ${s === c.status ? 'selected' : ''}>${s}</option>`)
            .join('')}
        </select>
      </td>
      <td>
        <input type="date" class="small" data-follow="${c.id}" value="${esc(c.followUpDate || '')}" />
        ${c.followUpOverdue ? '<div class="overdue-tag">Overdue</div>' : ''}
      </td>
      <td>
        ${lastDenial ? `<div class="denial">${esc(lastDenial.code)}: ${esc(lastDenial.notes)}</div>
          <button class="small secondary" data-explain="${esc(lastDenial.code)}">Explain code</button>
          <div class="explain" hidden></div>` : ''}
        <button class="small" data-deny="${c.id}">Log denial</button>
      </td>`;
    body.appendChild(tr);
  });

  body.querySelectorAll('select[data-id]').forEach((sel) => {
    sel.onchange = async () => {
      await fetch(`/api/claims/${sel.dataset.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: sel.value })
      });
      refresh();
    };
  });

  body.querySelectorAll('[data-follow]').forEach((input) => {
    input.onchange = async () => {
      await fetch(`/api/claims/${input.dataset.follow}/follow-up`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followUpDate: input.value || null })
      });
      refresh();
    };
  });

  body.querySelectorAll('[data-explain]').forEach((btn) => {
    btn.onclick = async () => {
      const box = btn.nextElementSibling;
      if (!box.hidden) { box.hidden = true; return; }
      const res = await fetch(`/api/denial-codes/${encodeURIComponent(btn.dataset.explain)}`);
      const info = await res.json();
      box.innerHTML = res.ok
        ? `<strong>What it means:</strong> ${esc(info.meaning)}<br><strong>Next step:</strong> ${esc(info.nextStep)}`
        : esc(info.error);
      box.hidden = false;
    };
  });

  body.querySelectorAll('[data-deny]').forEach((btn) => {
    btn.onclick = async () => {
      const code = prompt('Denial code (e.g. CO-197):');
      if (!code) return;
      const notes = prompt('Notes (optional):') || '';
      await fetch(`/api/claims/${btn.dataset.deny}/denials`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, notes })
      });
      refresh();
    };
  });
}

document.getElementById('claim-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  const res = await fetch('/api/claims', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  const errorEl = document.getElementById('form-error');
  if (!res.ok) {
    errorEl.textContent = (await res.json()).error;
    return;
  }
  errorEl.textContent = '';
  e.target.reset();
  refresh();
});

// Filters
let searchTimer;
document.getElementById('search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadClaims, 250);
});
['payer-filter', 'status-filter', 'overdue-filter'].forEach((id) =>
  document.getElementById(id).addEventListener('change', loadClaims)
);
document.getElementById('clear-filters').addEventListener('click', () => {
  document.getElementById('search').value = '';
  document.getElementById('payer-filter').value = '';
  document.getElementById('status-filter').value = '';
  document.getElementById('overdue-filter').checked = false;
  activeBucket = null;
  refresh();
});

function refresh() {
  loadAging();
  loadPayerReport();
  loadPayerOptions();
  loadOverdueBanner();
  loadClaims();
}

refresh();
