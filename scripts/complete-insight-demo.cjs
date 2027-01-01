// Curated fixtures for a specifically named synthetic demo account.
require('dotenv').config({ quiet: true });
const { Pool } = require('pg');
const { createHash } = require('node:crypto');
const email = process.env.DEMO_EMAIL;
if (!/^daybook-demo-[a-z0-9]+@example\.com$/.test(email || '')) throw Error('Set DEMO_EMAIL to the synthetic demo email.');
const groups = [
  [['A deadline-heavy Monday','An interrupted night','Late report revisions','A deadline approaching','A busy workday','Skipping lunch again'], ['work','stress_management','sleep'], ['anxiety','frustration']],
  [['A walk before work','A weekend run','A useful lunch break','Stretching after work','Taking a proper break','Morning movement'], ['exercise','self_care','habits'], ['calmness','contentment']],
  [['A screen-free evening','A quieter morning','A new stopping time','Reflecting on routines','Today’s reflection'], ['sleep','habits','self_care'], ['contentment','calmness']],
  [['Learning in small steps','Practicing a new skill','A learning milestone','Preparing for tomorrow','Planning the week'], ['learning','productivity','future_planning'], ['confidence','determination']],
  [['Dinner with family','Catching up with a friend','An evening with family'], ['family','social_connection'], ['gratitude','happiness']],
  [['A difficult conversation','Feedback on a project','A creative afternoon'], ['communication','self_confidence','creativity'], ['reflection','confidence']],
];
const insights = [
  ['sleep','Late work disrupts sleep','Late revisions and checking work messages are followed by interrupted sleep and low energy. A clear stopping time and screen-free evenings appear helpful.',['A deadline-heavy Monday','An interrupted night','Late report revisions','A screen-free evening','A new stopping time'],'ACTIVE'],
  ['exercise','Walking helps restore focus','Morning walks and short breaks repeatedly ease tension and improve concentration after busy meetings.',['A walk before work','A useful lunch break','Taking a proper break','Morning movement','A busy workday'],'ACTIVE'],
  ['learning','Small learning goals build confidence','Short SQL and coding practice sessions make progress feel manageable and increase confidence.',['Learning in small steps','Practicing a new skill','A learning milestone'],'ACTIVE'],
  ['family','Connection with family improves mood','Shared meals and conversations with family provide a sense of gratitude and connection.',['Dinner with family','An evening with family'],'ACTIVE'],
  ['communication','Preparing notes helped difficult conversations','Writing down key points helped make feedback conversations clearer and more confident.',['A difficult conversation','Feedback on a project'],'RESOLVED'],
  ['productivity','A shorter priority list reduced overwhelm','Choosing a few priorities helped make the week feel manageable. The planning routine has been established.',['Planning the week','Preparing for tomorrow'],'RESOLVED'],
];
function extract(node) {
  if (!node || typeof node !== 'object') return '';
  return [node.text || '', ...(node.content || []).map(extract)].filter(Boolean).join(' ');
}
async function main() {
  const pool = new Pool({connectionString:process.env.DATABASE_URL});
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const user = (await db.query('SELECT id,username FROM "User" WHERE email=$1',[email])).rows[0];
    if (!user || !user.username.startsWith('daybook_demo_')) throw Error('Demo account verification failed');
    const journals = (await db.query('SELECT id,title,content,"createdAt" FROM "Journal" WHERE "userId"=$1 AND NOT "isDeleted"',[user.id])).rows;
    if (journals.length !== 28) throw Error('Expected exactly 28 demo journals');
    let created = 0;
    for (const j of journals) {
      const group = groups.find(([titles])=>titles.includes(j.title));
      if (!group) throw Error('Unexpected journal title: '+j.title);
      const text = extract(j.content).trim();
      const hash = createHash('sha256').update(JSON.stringify(text)).digest('hex');
      const r = await db.query(`INSERT INTO "EntryAnalysis" ("journalId",summary,themes,"emotionalTone",reflection,"suggestedActions","contentHash","aiModel","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,$6,$7,'demo-fixture',$8,$8)
        ON CONFLICT ("journalId","contentHash") DO NOTHING`,
        [j.id,text,group[1],group[2], 'Reflect on the pattern described in this entry.',
          ['Notice what helps sustain this routine.'],hash,j.createdAt]);
      created += r.rowCount;
    }
    let max = (await db.query('SELECT max(a.id) AS id FROM "EntryAnalysis" a JOIN "Journal" j ON j.id=a."journalId" WHERE j."userId"=$1',[user.id])).rows[0].id;
    for (const [category,title,content,titles,status] of insights) {
      const key = 'demo:'+category+':'+title;
      const existing = (await db.query('SELECT id FROM "Insight" WHERE "userId"=$1 AND "logicalKey"=$2',[user.id,key])).rows[0];
      if (existing) continue;
      const first = new Date(Date.now()-12*86400000);
      const resolved = status === 'RESOLVED' ? new Date(Date.now()-86400000) : null;
      const insight = (await db.query(`INSERT INTO "Insight" ("userId","logicalKey",category,title,content,status,confidence,"startCheckpoint","endCheckpoint","firstObservedAt","lastObservedAt","resolvedAt","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,$6,0.8,0,$7,$8,$9,$10,$8,$8) RETURNING id`,
        [user.id,key,category,title,content,status,resolved?max:null,first,new Date(),resolved])).rows[0];
      for (const jt of titles) {
        const journal = journals.find(j=>j.title===jt);
        if (!journal) throw Error('Missing evidence '+jt);
        await db.query('INSERT INTO "InsightEvidence" ("insightId","journalId") VALUES ($1,$2) ON CONFLICT DO NOTHING',[insight.id,journal.id]);
      }
    }
    await db.query('COMMIT');
    console.log('Demo fixtures complete', {userId:user.id,journals:journals.length,curatedAnalysesAdded:created,curatedInsights:insights.length});
  } catch(e) {await db.query('ROLLBACK');throw e;}
  finally {db.release();await pool.end();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
