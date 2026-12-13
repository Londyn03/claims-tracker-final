const request = require('supertest');
const { app, agingBucket, resetClaims, explainDenial } = require('../server');

beforeEach(() => resetClaims());

describe('agingBucket', () => {
  test('puts days into the right buckets (edges)', () => {
    expect(agingBucket(0)).toBe('0-30');
    expect(agingBucket(30)).toBe('0-30');
    expect(agingBucket(31)).toBe('31-60');
    expect(agingBucket(60)).toBe('31-60');
    expect(agingBucket(61)).toBe('61-90');
    expect(agingBucket(90)).toBe('61-90');
    expect(agingBucket(91)).toBe('90+');
  });
});

describe('Claims API', () => {
  test('GET /api/claims returns claims newest first with age', async () => {
    const res = await request(app).get('/api/claims');
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(5);
    expect(res.body[0]).toHaveProperty('age');
    expect(res.body[0].dateOfService >= res.body[1].dateOfService).toBe(true);
  });

  test('POST /api/claims adds a claim', async () => {
    const res = await request(app).post('/api/claims').send({
      patientId: 'P-2001', payer: 'Guardian', dateOfService: '2026-11-01', procedureCode: 'D1110', amount: 120
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('Submitted');
  });

  test('POST /api/claims rejects missing fields', async () => {
    const res = await request(app).post('/api/claims').send({ payer: 'Guardian' });
    expect(res.status).toBe(400);
  });

  test('PUT /api/claims/:id updates status', async () => {
    const res = await request(app).put('/api/claims/1').send({ status: 'Paid' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Paid');
  });

  test('PUT /api/claims/:id rejects invalid status', async () => {
    const res = await request(app).put('/api/claims/1').send({ status: 'Lost' });
    expect(res.status).toBe(400);
  });

  test('POST /api/claims/:id/denials logs a denial and sets status to Denied', async () => {
    const res = await request(app).post('/api/claims/2/denials').send({ code: 'CO-197', notes: 'Missing pre-auth' });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('Denied');
    expect(res.body.denials.length).toBe(1);
  });

  test('GET /api/claims/aging leaves out Paid claims', async () => {
    const res = await request(app).get('/api/claims/aging');
    expect(res.status).toBe(200);
    const count = res.body.reduce((sum, b) => sum + b.count, 0);
    expect(count).toBe(4);
  });
});

describe('Sprint 3: search and filters', () => {
  test('search by patient ID', async () => {
    const res = await request(app).get('/api/claims?search=P-1003');
    expect(res.body.length).toBe(1);
    expect(res.body[0].patientId).toBe('P-1003');
  });

  test('filter by payer is case-insensitive', async () => {
    const res = await request(app).get('/api/claims?payer=delta dental');
    expect(res.body.length).toBe(2);
  });

  test('filter by status', async () => {
    const res = await request(app).get('/api/claims?status=Denied');
    expect(res.body.every((c) => c.status === 'Denied')).toBe(true);
  });

  test('GET /api/payers returns unique payer names', async () => {
    const res = await request(app).get('/api/payers');
    expect(res.body).toEqual(['Aetna', 'Cigna', 'Delta Dental', 'MetLife']);
  });
});

describe('Sprint 3: follow-up dates', () => {
  test('seeded past follow-up shows as overdue', async () => {
    const res = await request(app).get('/api/claims?overdue=true');
    expect(res.body.map((c) => c.id)).toEqual([2]);
  });

  test('PUT /api/claims/:id/follow-up sets a date', async () => {
    const res = await request(app).put('/api/claims/1/follow-up').send({ followUpDate: '2020-01-01' });
    expect(res.status).toBe(200);
    expect(res.body.followUpOverdue).toBe(true);
  });

  test('paid claims are never overdue', async () => {
    await request(app).put('/api/claims/2').send({ status: 'Paid' });
    const res = await request(app).get('/api/claims?overdue=true');
    expect(res.body.length).toBe(0);
  });

  test('rejects a badly formatted date', async () => {
    const res = await request(app).put('/api/claims/1/follow-up').send({ followUpDate: '12/01/2026' });
    expect(res.status).toBe(400);
  });
});

describe('Sprint 3: payer report', () => {
  test('totals and denial rate by payer', async () => {
    const res = await request(app).get('/api/reports/payers');
    const metlife = res.body.find((r) => r.payer === 'MetLife');
    expect(metlife.claims).toBe(1);
    expect(metlife.denialRate).toBe(100);
    const delta = res.body.find((r) => r.payer === 'Delta Dental');
    expect(delta.paid).toBe(75);
    expect(delta.outstanding).toBe(125);
  });
});

describe('Sprint 3: denial code explainer', () => {
  test('explains CO-29 in plain language', async () => {
    const res = await request(app).get('/api/denial-codes/CO-29');
    expect(res.status).toBe(200);
    expect(res.body.code).toBe('CO-29');
    expect(res.body.meaning).toMatch(/time limit/i);
  });

  test('accepts code formats like "co197" and "97"', () => {
    expect(explainDenial('co197').code).toBe('CO-197');
    expect(explainDenial('97').code).toBe('97');
  });

  test('unknown code returns 404', async () => {
    const res = await request(app).get('/api/denial-codes/CO-9999');
    expect(res.status).toBe(404);
  });
});

describe('Health check', () => {
  test('GET /health returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

describe('Error handling', () => {
  test('PUT /api/claims/:id returns 404 for a claim that does not exist', async () => {
    const res = await request(app).put('/api/claims/999').send({ status: 'Paid' });
    expect(res.status).toBe(404);
  });

  test('POST /api/claims rejects a negative amount', async () => {
    const res = await request(app).post('/api/claims').send({
      patientId: 'P-2002', payer: 'Aetna', dateOfService: '2026-11-01', procedureCode: 'D0120', amount: -5
    });
    expect(res.status).toBe(400);
  });

  test('POST /api/claims/:id/denials requires a denial code', async () => {
    const res = await request(app).post('/api/claims/2/denials').send({ notes: 'no code' });
    expect(res.status).toBe(400);
  });
});
