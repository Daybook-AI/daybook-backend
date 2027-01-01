const fetch = require('./local-api-fetch.cjs');
// Run against a local development API only. Creates persistent synthetic accounts and journals.
const base = 'http://localhost:3000/api';
const password = process.env.INSIGHT_E2E_PASSWORD || require('node:crypto').randomBytes(24).toString('base64url') + 'aA1!';
if (process.env.INSIGHT_E2E_EMAIL && !process.env.INSIGHT_E2E_PASSWORD) {
  throw Error('Set INSIGHT_E2E_PASSWORD when resuming an existing account.');
}
const stamp = Date.now();
const entries = [
  ['Monday planning', 'I felt anxious about the project deadline. I stayed up late reviewing tasks and slept poorly.'],
  ['Morning walk', 'A morning walk helped me feel calmer after a stressful meeting. I want to walk before work again.'],
  ['Late review', 'I worked late on the report and felt drained. My sleep was interrupted by thoughts about unfinished tasks.'],
  ['Lunch break', 'Taking a proper lunch break away from my desk improved my focus and mood this afternoon.'],
  ['Team feedback', 'I felt tense before giving feedback to the team. Preparing notes made the conversation easier.'],
  ['Evening routine', 'I stopped working early and read before bed. I slept better and felt more energetic today.'],
  ['Busy afternoon', 'Back-to-back meetings left me overwhelmed. I skipped my walk and struggled to concentrate.'],
  ['Exercise break', 'A short walk after lunch reduced my stress. I noticed more energy during the afternoon work session.'],
  ['Deadline pressure', 'The deadline is approaching and I worry about making mistakes. Setting a stopping time helped protect my sleep.'],
  ['Weekly reflection', 'I notice that late work affects my sleep and mood. Walking and regular breaks seem to improve my focus.'],
];
async function main() {
  const register = async suffix => {
    const email = `insight-e2e-${stamp}-${suffix}@example.com`;
    const res = await fetch(base + '/auth/register', {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({username: `insight_${suffix}_${stamp}`, email, password}),
    });
    const body = await res.json();
    if (!res.ok) throw Error(`register ${res.status}: ${JSON.stringify(body)}`);
    return {email, cookie: res.headers.getSetCookie().map(c => c.split(';')[0]).join('; '), id: body.data.id};
  };
  const account = process.env.INSIGHT_E2E_EMAIL ? await (async () => {
    const email = process.env.INSIGHT_E2E_EMAIL;
    const res = await fetch(base + '/auth/login', {method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify({email,password})});
    const body = await res.json();
    if (!res.ok) throw Error(`login ${res.status}: ${JSON.stringify(body)}`);
    return {email, cookie:res.headers.getSetCookie().map(c=>c.split(';')[0]).join('; '), id:body.data.id};
  })() : await register('primary');
  console.log('Test account', account.email, 'id', account.id);
  const call = async (path, method = 'GET', data, cookie = account.cookie) => {
    const res = await fetch(base + path, {method, headers: {'content-type':'application/json', cookie},
      ...(data === undefined ? {} : {body: JSON.stringify(data)}), signal: AbortSignal.timeout(120000)});
    const body = await res.json();
    return {status: res.status, body};
  };
  const ids = process.env.INSIGHT_E2E_IDS ? process.env.INSIGHT_E2E_IDS.split(',').map(Number) : [];
  if (!ids.length) for (const [title, text] of entries) {
    const r = await call('/journal', 'POST', {title, content: {type:'doc', content:[
      {type:'paragraph', content:[{type:'text', text}]}
    ]}});
    if (r.status !== 201) throw Error(`journal ${r.status}: ${JSON.stringify(r.body)}`);
    ids.push(r.body.data.id);
  }
  console.log('Journal IDs', ids.join(','));
  for (const id of ids) {
    for (let attempt = 1; attempt <= 4; attempt++) {
      let r;
      try { r = await call('/analyse', 'POST', {journalId:id}); }
      catch (e) { console.log('Analysis request error', id, e.message); }
      console.log('Analysis', id, r?.status ?? 'network error', 'attempt', attempt);
      if (r && [200,201].includes(r.status)) break;
      if (attempt === 4 || (r && ![429,500,502,503,504].includes(r.status)))
        throw Error(JSON.stringify(r?.body ?? 'request failed'));
      await new Promise(r=>setTimeout(r, 5000 * attempt));
    }
  }
  let active;
  for (let i = 0; i < 40; i++) {
    active = await call('/insights');
    if (active.status !== 200 || active.body.data?.length) break;
    await new Promise(r => setTimeout(r, 3000));
  }
  console.log('Active', active.status, JSON.stringify(active.body));
  const check = async (path, cookie) => {
    const r = await call(path, 'GET', undefined, cookie);
    console.log('GET', path, r.status, JSON.stringify(r.body));
  };
  await check('/insights?page=1&limit=1');
  await check('/insights/history');
  await check('/insights?page=0');
  await check('/insights/999999999');
  const first = active.body.data?.[0];
  if (first) {
    await check(`/insights?category=${first.category}`);
    await check(`/insights/${first.id}`);
    await check(`/insights/${first.id}/evidence?page=1&limit=2`);
    const other = await register('other');
    await check(`/insights/${first.id}`, other.cookie);
    await check(`/insights/${first.id}/evidence`, other.cookie);
  }
}
main().catch(e => {console.error(e.message); process.exitCode = 1;});
