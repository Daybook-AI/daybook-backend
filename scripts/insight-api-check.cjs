const fetch = require('./local-api-fetch.cjs');
const assert = require('node:assert/strict');
const base = 'http://localhost:3000/api';
async function main() {
  const login = await fetch(base + '/auth/login', {method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify({email:process.env.INSIGHT_E2E_EMAIL,password:process.env.INSIGHT_E2E_PASSWORD})});
  assert.ok([200,201].includes(login.status));
  const cookie = login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
  async function get(path, expected = 200, authenticated = true) {
    const r = await fetch(base + path, {headers:authenticated ? {cookie} : {}});
    assert.equal(r.status, expected, path);
    console.log('PASS', r.status, path);
    return r.json();
  }
  await get('/insights', 401, false);
  const list = await get('/insights?page=1&limit=1');
  assert.ok(list.meta.total >= 2);
  assert.equal(list.data.length, 1);
  assert.equal(list.meta.hasNextPage, true);
  const second = await get('/insights?page=2&limit=1');
  assert.notEqual(second.data[0].id, list.data[0].id);
  const id = list.data[0].id;
  const category = list.data[0].category;
  const filtered = await get('/insights?category=' + category);
  assert.ok(filtered.data.every(x=>x.category === category));
  assert.equal((await get('/insights/' + id)).id, id);
  const evidence = await get('/insights/' + id + '/evidence?limit=1');
  assert.ok(evidence.meta.total > 0);
  if (evidence.meta.hasNextPage) {
    const next = await get('/insights/' + id + '/evidence?page=2&limit=1');
    assert.notEqual(next.data[0].evidenceId, evidence.data[0].evidenceId);
  }
  await get('/insights/history');
  const history = await get('/insights/history?status=ACTIVE&category=' + category);
  assert.ok(history.data.every(x=>x.status === 'ACTIVE' && x.category === category));
  for (const path of ['/insights?page=0','/insights?limit=51','/insights?category=invalid',
    '/insights/history?status=invalid','/insights/' + id + '/evidence?page=0','/insights/not-a-number'])
    await get(path, 400);
  await get('/insights/999999999', 404);
  await get('/insights/999999999/evidence', 404);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
