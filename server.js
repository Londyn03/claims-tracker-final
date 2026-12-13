// Claims Tracker API (MVP)
// Uses an in-memory store with fictional demo data. No real patient information (PHI).
const express = require('express');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const STATUSES = ['Submitted', 'Pending', 'Paid', 'Denied', 'Appealed'];

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

function seedClaims() {
  return [
    { id: 1, patientId: 'P-1001', payer: 'Delta Dental', dateOfService: daysAgo(12), procedureCode: 'D1110', amount: 125.0, status: 'Submitted', denials: [] },
    { id: 2, patientId: 'P-1002', payer: 'Cigna', dateOfService: daysAgo(45), procedureCode: 'D2740', amount: 1150.0, status: 'Pending', denials: [], followUpDate: daysAgo(3) },
    { id: 3, patientId: 'P-1003', payer: 'MetLife', dateOfService: daysAgo(72), procedureCode: 'D0210', amount: 160.0, status: 'Denied', denials: [{ code: 'CO-29', notes: 'Timely filing limit expired', date: daysAgo(20) }], followUpDate: daysAgo(-5) },
    { id: 4, patientId: 'P-1004', payer: 'Aetna', dateOfService: daysAgo(110), procedureCode: 'D4341', amount: 640.0, status: 'Appealed', denials: [] },
    { id: 5, patientId: 'P-1005', payer: 'Delta Dental', dateOfService: daysAgo(30), procedureCode: 'D0120', amount: 75.0, status: 'Paid', denials: [] }
  ].map((c) => ({ followUpDate: null, ...c, lastUpdated: daysAgo(0) }));
}

let claims = seedClaims();
let nextId = claims.length + 1;

function ageInDays(dateOfService) {
  const ms = Date.now() - new Date(dateOfService).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
}

function agingBucket(days) {
  if (days <= 30) return '0-30';
  if (days <= 60) return '31-60';
  if (days <= 90) return '61-90';
  return '90+';
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function isFollowUpOverdue(c) {
  return Boolean(c.followUpDate) && c.status !== 'Paid' && c.followUpDate < today();
}

function withAge(c) {
  return { ...c, age: ageInDays(c.dateOfService), followUpOverdue: isFollowUpOverdue(c) };
}

// Common claim adjustment reason codes (CARC) with plain-language explanations
const DENIAL_CODES = {
  '4': { meaning: 'The procedure code is inconsistent with the modifier, or a required modifier is missing.', nextStep: 'Check the modifier on the claim, correct it, and resubmit.' },
  '16': { meaning: 'The claim is missing information or has a billing error.', nextStep: 'Read the remark codes on the EOB to see what is missing, fix it, and resubmit.' },
  '18': { meaning: 'Exact duplicate claim or service.', nextStep: 'Check whether the original claim was already paid or is still processing before resubmitting.' },
  '22': { meaning: 'This care may be covered by another payer (coordination of benefits).', nextStep: 'Verify primary and secondary insurance with the patient and bill the primary payer first.' },
  '27': { meaning: 'Services were provided after the patient\'s coverage ended.', nextStep: 'Verify eligibility for the date of service and bill the patient or the correct plan.' },
  '29': { meaning: 'The time limit for filing the claim has expired (timely filing).', nextStep: 'Look for proof of timely filing (clearinghouse reports). If you have it, appeal with that proof.' },
  '45': { meaning: 'The charge exceeds the fee schedule or contracted amount.', nextStep: 'Usually a contractual write-off. Confirm the allowed amount matches your contract.' },
  '50': { meaning: 'The payer considers the service not medically necessary.', nextStep: 'Appeal with clinical notes, x-rays, or a letter of medical necessity.' },
  '96': { meaning: 'Non-covered charge under the patient\'s plan.', nextStep: 'Check the plan\'s exclusions. The balance may be the patient\'s responsibility if they signed a waiver.' },
  '97': { meaning: 'This service is bundled into another service that was already paid.', nextStep: 'Review the codes billed together. Appeal only if the service was separate and distinct.' },
  '119': { meaning: 'The patient has reached their benefit maximum for this period.', nextStep: 'Confirm the remaining benefits and bill the patient or secondary insurance.' },
  '197': { meaning: 'Prior authorization or pre-certification was missing.', nextStep: 'Check whether an authorization was obtained. If yes, appeal with the auth number; if not, ask about a retro-authorization.' },
  '1': { meaning: 'Deductible amount, owed by the patient.', nextStep: 'Bill the patient for the deductible amount.' },
  '2': { meaning: 'Coinsurance amount, owed by the patient.', nextStep: 'Bill the patient for the coinsurance amount.' },
  '3': { meaning: 'Copay amount, owed by the patient.', nextStep: 'Collect the copay from the patient.' }
};

// Accepts "CO-29", "co29", "PR 1" or "29"
function explainDenial(rawCode) {
  const match = String(rawCode || '').trim().toUpperCase().match(/^(?:([A-Z]{2})[\s-]*)?(\d+)$/);
  if (!match) return null;
  const info = DENIAL_CODES[String(Number(match[2]))];
  if (!info) return null;
  const group = match[1] || '';
  return { code: group ? `${group}-${Number(match[2])}` : String(Number(match[2])), ...info };
}

// GET /health - used by the deploy pipeline to confirm the app is up
app.get('/health', (req, res) => {
  res.json({ status: 'ok', claims: claims.length });
});

// GET /api/claims - list claims, newest date of service first
// Optional filters: ?search= (patient ID or procedure code), ?payer=, ?status=, ?overdue=true
app.get('/api/claims', (req, res) => {
  const search = String(req.query.search || '').trim().toLowerCase();
  const payer = String(req.query.payer || '').trim().toLowerCase();
  const status = String(req.query.status || '').trim();
  const overdueOnly = req.query.overdue === 'true';

  const result = claims
    .filter((c) => !search || c.patientId.toLowerCase().includes(search) || c.procedureCode.toLowerCase().includes(search))
    .filter((c) => !payer || c.payer.toLowerCase() === payer)
    .filter((c) => !status || c.status === status)
    .filter((c) => !overdueOnly || isFollowUpOverdue(c))
    .sort((a, b) => b.dateOfService.localeCompare(a.dateOfService));
  res.json(result.map(withAge));
});

// GET /api/payers - list of payer names for the filter dropdown
app.get('/api/payers', (req, res) => {
  res.json([...new Set(claims.map((c) => c.payer))].sort());
});

// GET /api/reports/payers - totals and denial rate by payer
app.get('/api/reports/payers', (req, res) => {
  const byPayer = {};
  claims.forEach((c) => {
    const r = (byPayer[c.payer] ||= { payer: c.payer, claims: 0, billed: 0, paid: 0, outstanding: 0, denied: 0 });
    r.claims += 1;
    r.billed += c.amount;
    if (c.status === 'Paid') r.paid += c.amount;
    else r.outstanding += c.amount;
    if (c.denials.length > 0 || c.status === 'Denied') r.denied += 1;
  });
  const report = Object.values(byPayer)
    .map((r) => ({
      ...r,
      billed: Number(r.billed.toFixed(2)),
      paid: Number(r.paid.toFixed(2)),
      outstanding: Number(r.outstanding.toFixed(2)),
      denialRate: Math.round((r.denied / r.claims) * 100)
    }))
    .sort((a, b) => b.outstanding - a.outstanding);
  res.json(report);
});

// GET /api/denial-codes/:code - plain-language explanation of a denial code
app.get('/api/denial-codes/:code', (req, res) => {
  const info = explainDenial(req.params.code);
  if (!info) return res.status(404).json({ error: 'No explanation available for this code yet' });
  res.json(info);
});

// PUT /api/claims/:id/follow-up - set or clear a follow-up date
app.put('/api/claims/:id/follow-up', (req, res) => {
  const claim = claims.find((c) => c.id === Number(req.params.id));
  if (!claim) return res.status(404).json({ error: 'Claim not found' });
  const { followUpDate } = req.body || {};
  if (followUpDate && !/^\d{4}-\d{2}-\d{2}$/.test(followUpDate)) {
    return res.status(400).json({ error: 'Follow-up date must be YYYY-MM-DD' });
  }
  claim.followUpDate = followUpDate || null;
  claim.lastUpdated = today();
  res.json(withAge(claim));
});

// POST /api/claims - add a claim
app.post('/api/claims', (req, res) => {
  const { patientId, payer, dateOfService, procedureCode, amount } = req.body || {};
  const missing = ['patientId', 'payer', 'dateOfService', 'procedureCode', 'amount'].filter(
    (f) => req.body?.[f] === undefined || req.body?.[f] === ''
  );
  if (missing.length) {
    return res.status(400).json({ error: `Missing required fields: ${missing.join(', ')}` });
  }
  if (Number.isNaN(Number(amount)) || Number(amount) < 0) {
    return res.status(400).json({ error: 'Amount must be a positive number' });
  }
  const claim = {
    id: nextId++,
    patientId,
    payer,
    dateOfService,
    procedureCode,
    amount: Number(amount),
    status: 'Submitted',
    denials: [],
    followUpDate: null,
    lastUpdated: new Date().toISOString().slice(0, 10)
  };
  claims.push(claim);
  res.status(201).json(withAge(claim));
});

// PUT /api/claims/:id - update status
app.put('/api/claims/:id', (req, res) => {
  const claim = claims.find((c) => c.id === Number(req.params.id));
  if (!claim) return res.status(404).json({ error: 'Claim not found' });
  const { status } = req.body || {};
  if (!STATUSES.includes(status)) {
    return res.status(400).json({ error: `Status must be one of: ${STATUSES.join(', ')}` });
  }
  claim.status = status;
  claim.lastUpdated = new Date().toISOString().slice(0, 10);
  res.json(withAge(claim));
});

// POST /api/claims/:id/denials - log a denial code and notes
app.post('/api/claims/:id/denials', (req, res) => {
  const claim = claims.find((c) => c.id === Number(req.params.id));
  if (!claim) return res.status(404).json({ error: 'Claim not found' });
  const { code, notes } = req.body || {};
  if (!code) return res.status(400).json({ error: 'Denial code is required' });
  const denial = { code, notes: notes || '', date: new Date().toISOString().slice(0, 10) };
  claim.denials.push(denial);
  claim.status = 'Denied';
  claim.lastUpdated = denial.date;
  res.status(201).json(withAge(claim));
});

// GET /api/claims/aging - unpaid claims grouped into aging buckets
app.get('/api/claims/aging', (req, res) => {
  const buckets = { '0-30': [], '31-60': [], '61-90': [], '90+': [] };
  claims
    .filter((c) => c.status !== 'Paid')
    .forEach((c) => buckets[agingBucket(ageInDays(c.dateOfService))].push(withAge(c)));
  const summary = Object.entries(buckets).map(([bucket, items]) => ({
    bucket,
    count: items.length,
    total: Number(items.reduce((sum, c) => sum + c.amount, 0).toFixed(2)),
    claims: items
  }));
  res.json(summary);
});

// Test helper: reset demo data
function resetClaims() {
  claims = seedClaims();
  nextId = claims.length + 1;
}

const PORT = process.env.PORT || 8080;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Claims Tracker running on port ${PORT}`));
}

module.exports = { app, agingBucket, ageInDays, resetClaims, explainDenial };
