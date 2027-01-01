const fetch = require('./local-api-fetch.cjs');
// Creates a new synthetic demo account. Never modifies existing accounts.
require('dotenv').config();
const { Pool } = require('pg');
const { randomBytes } = require('node:crypto');
const base = 'http://localhost:3000/api';
const entries = [
  [28,'A deadline-heavy Monday','The release deadline is making me anxious. I worked past ten and slept badly, replaying tomorrow’s meeting.'],
  [27,'A walk before work','A brisk morning walk calmed my nerves before the team meeting. I felt more focused when I opened my laptop.'],
  [26,'Learning in small steps','I spent twenty minutes practicing SQL. Breaking the lesson into small exercises made me feel more confident.'],
  [25,'Dinner with family','Dinner with my sister was a welcome break. We talked about our week and I felt connected and grateful.'],
  [24,'An interrupted night','I kept checking work messages after bed. My sleep was interrupted and I felt drained the next morning.'],
  [23,'A screen-free evening','I closed my laptop at seven and read a novel. I fell asleep easily and had more energy the next day.'],
  [22,'A difficult conversation','I was tense about giving feedback. Writing down my main points helped me communicate clearly and the conversation went well.'],
  [21,'A weekend run','A gentle run in the park improved my mood. Exercise seems to clear my head after a stressful week.'],
  [20,'Practicing a new skill','I practiced a coding exercise for half an hour. Small daily goals felt more motivating than trying to learn everything at once.'],
  [19,'Skipping lunch again','Back-to-back meetings left me overwhelmed. I skipped lunch and struggled to concentrate by midafternoon.'],
  [18,'A useful lunch break','I ate away from my desk and walked around the block. My stress eased and my focus returned in the afternoon.'],
  [17,'Catching up with a friend','I called an old friend after a lonely day. Sharing what was on my mind made me feel supported.'],
  [16,'Planning the week','I chose three priorities for the week instead of keeping a long list. Clear decisions helped me feel less scattered.'],
  [15,'Late report revisions','I stayed up revising a report because I worried about mistakes. I woke during the night thinking about work.'],
  [14,'A quieter morning','I left my phone outside the bedroom and slept through the night. I felt alert and ready to work.'],
  [13,'Stretching after work','A short stretching session helped release tension after a busy day. I want to make this a regular self-care habit.'],
  [12,'Feedback on a project','My teammate appreciated the notes I prepared. I felt more confident after the discussion and learned to ask clearer questions.'],
  [11,'A creative afternoon','I spent an hour sketching without judging the result. Creativity gave me a refreshing break from work.'],
  [10,'A deadline approaching','The upcoming deadline made me anxious again. I worked late, skipped my walk and felt tired the next morning.'],
  [9,'Taking a proper break','I went for a walk after lunch and returned calmer. Taking breaks helped me concentrate on the difficult task.'],
  [8,'A learning milestone','I finished a small SQL project after several short practice sessions. I felt proud of the progress and motivated to continue.'],
  [7,'An evening with family','I cooked with my sister and we talked about our plans. Spending time together helped me feel grounded.'],
  [6,'A new stopping time','I wrote tomorrow’s priorities down and stopped working at seven. Without unfinished tasks looping in my head, I slept well.'],
  [5,'Morning movement','I walked before work for thirty minutes. I felt calmer and had better energy through the morning.'],
  [4,'A busy workday','Several meetings left me stressed and distracted. A short walk between calls helped me reset.'],
  [3,'Reflecting on routines','Looking back, late work often hurt my sleep. Evening reading, regular walks and lunch breaks have helped my mood and focus.'],
  [2,'Preparing for tomorrow','I planned a short learning session and an evening stopping time. Having a manageable plan reduced my uncertainty.'],
  [0,'Today’s reflection','I feel grateful for the routines that are working. Walking at lunch improved my focus, and closing work early helped me sleep.'],
];
async function main() {
  const suffix = Date.now().toString(36);
  const email = `daybook-demo-${suffix}@example.com`;
  const password = process.env.DEMO_PASSWORD || randomBytes(8).toString('hex') + 'aA1!';
  const reg = await fetch(base+'/auth/register',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({username:'daybook_demo_'+suffix,email,password})});
  const body = await reg.json();
  if (!reg.ok) throw Error('Registration failed: '+JSON.stringify(body));
  const userId = body.data.id;
  const cookie = reg.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
  console.log('DEMO ACCOUNT',email,'PASSWORD',password,'USER ID',userId);
  const call = async (path, data) => {
    const res = await fetch(base+path,{method:data?'POST':'GET',headers:{'content-type':'application/json',cookie},
      ...(data?{body:JSON.stringify(data)}:{}), signal:AbortSignal.timeout(120000)});
    const json = await res.json();
    return {status:res.status,ok:res.ok,body:json};
  };
  const pool = new Pool({connectionString:process.env.DATABASE_URL});
  const ids = [];
  try {
    for (const [days,title,text] of entries) {
      const r = await call('/journal',{title,content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text}]}]}});
      if (!r.ok) throw Error('Journal failed: '+JSON.stringify(r.body));
      const id = r.body.data.id;
      const date = new Date(Date.now()-days*86400000);
      const updated = await pool.query('UPDATE "Journal" SET "createdAt"=$1, "updatedAt"=$1 WHERE id=$2 AND "userId"=$3', [date,id,userId]);
      if (updated.rowCount !== 1) throw Error('Scoped journal date update failed');
      ids.push(id);
      console.log('Created',id,title);
    }
  } finally { await pool.end(); }
  let cursor=0, success=0;
  const failures=[];
  async function worker() {
    while (cursor < ids.length) {
      const id=ids[cursor++];
      for (let attempt=1;attempt<=4;attempt++) {
        try {
          const r=await call('/analyse',{journalId:id});
          if (r.ok) {success++;console.log('Analyzed',id,success+'/'+ids.length);break;}
          if (![429,500,502,503,504].includes(r.status)) throw Error('HTTP '+r.status);
          if (attempt===4) failures.push(id);
        } catch(e) { if(attempt===4) failures.push(id); console.log('Analysis error',id,e.message); }
        await new Promise(r=>setTimeout(r,attempt*5000));
      }
    }
  }
  await Promise.all([worker(),worker()]);
  await new Promise(r=>setTimeout(r,15000));
  const insights=await call('/insights');
  console.log('RESULT',JSON.stringify({userId,journals:ids.length,analyzed:success,failed:failures,
    activeInsights:insights.body.meta?.total,titles:insights.body.data?.map(x=>x.title)}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
