import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,duplicatePlan,resetPlan,moveBlock,editOffering,deleteOffering,removeExcess,removeTeacher,toJSON,fromJSON,summary,addSuggestedPlans,createParallel,removeParallel,parallelWarnings,assignmentBuckets} from './logic.mjs';
import {newDocument,changeWorkspace,toBackup,loadBackup,createSet,activeWorkspace,selectSet} from './workspace.mjs';
import {replaceOfferings} from './spreadsheet.mjs';
import {prepareProblem,solve} from './solver.mjs';
const blocks=(s,id='p1')=>s.plans.find(p=>p.id===id).blocks;
const choose=(s,o,n,id='p1')=>blocks(s,id).filter(b=>b.offeringId===o).slice(0,n).map(b=>b.id);
const tagged=(s,id='p1')=>blocks(s,id).filter(b=>b.parallelId);
const original=(s,id)=>blocks(s,id).map(({id,teacherId,offeringId})=>({id,teacherId,offeringId}));
const valid=(s,id)=>parallelWarnings(s,id).length===0;
test('mixed and partial selection tags exactly selected blocks and all plans without moving existing blocks',()=>{
 let s=duplicatePlan(seed(),'p1'),before=structuredClone(s);
 const ids=[...choose(s,'basic1',2),...choose(s,'exercise3',1)];
 const n=createParallel(s,'p1',ids);assert.equal(n.schemaVersion,2);
 assert.deepEqual(n.parallelGroups,[{id:'g1',members:[{offeringId:'basic1',count:2},{offeringId:'exercise3',count:1}]}]);
 assert.deepEqual(tagged(n).map(b=>b.id).sort(),ids.slice().sort());
 for(const p of s.plans)assert.deepEqual(original(n,p.id),original(before,p.id));
 assert.equal(tagged(n,'p2').length,3);assert.deepEqual(s,before);
 assert.throws(()=>createParallel(n,'p1',[ids[0],choose(n,'optional3',1)[0]]),/同時授業/);
 assert.throws(()=>createParallel(s,'p1',choose(s,'basic1',4)),/先生/);
 assert.throws(()=>createParallel(s,'p1',choose(s,'basic1',1)),/2組/);
 const more=createParallel(n,'p1',[choose(n,'chemistry2',1)[0],choose(n,'required3',1)[0]]);
 assert.deepEqual(tagged(more).filter(b=>b.parallelId==='g1'),tagged(n));
 const removed=removeParallel(more,'g1');assert.deepEqual(removed.parallelGroups.map(g=>g.id),['g2']);assert.equal(tagged(removed).length,2);
});
test('another plan tags a satisfiable witness without moving teachers; duplicate and reset retain tags',()=>{
 let s=duplicatePlan(seed(),'p1'),p2=blocks(s,'p2').filter(b=>b.offeringId==='basic1');
 s=moveBlock(s,'p2',p2[0].id,'a');
 const n=createParallel(s,'p1',choose(s,'basic1',2));
 assert.equal(valid(n,'p1'),false);assert.equal(valid(n,'p2'),true);assert.deepEqual(original(n,'p2'),original(s,'p2'));
 const d=duplicatePlan(n,'p1'),copy=d.plans[1].id;
 assert.deepEqual(tagged(d,copy).map(b=>[b.offeringId,b.parallelId,b.teacherId]),tagged(n).map(b=>[b.offeringId,b.parallelId,b.teacherId]));
 const r=resetPlan(d,copy);assert.equal(tagged(r,copy).length,2);assert.equal(valid(r,copy),true);
 const marked=tagged(r,copy);let m=moveBlock(r,copy,marked[0].id,'a');m=moveBlock(m,copy,marked[1].id,'a');
 assert.equal(valid(m,copy),false);assert.equal(marked.length,2);
});
test('lossy changes blocked, whole project backup round-trips, old v1/v2 backups stay identical',()=>{
 const s=createParallel(seed(),'p1',choose(seed(),'basic1',2));
 assert.throws(()=>editOffering(s,'basic1',{groups:1}),/同時授業/);
 assert.throws(()=>editOffering(s,'basic1',{groups:null}),/同時授業/);
 assert.throws(()=>deleteOffering(s,'basic1'),/同時授業/);
 assert.throws(()=>removeExcess(editOffering(s,'basic1',{groups:3}),'p1',tagged(s)[0].id),/同時授業/);
 assert.equal(tagged(editOffering(s,'basic1',{groups:2})).length,2);
 assert.deepEqual(fromJSON(toJSON(s)),s);assert.deepEqual(fromJSON(toJSON(seed())),seed());
 let d=changeWorkspace(newDocument(),s),source=d.selectedSetId;
 d=createSet(d,'別セット');assert.equal(activeWorkspace(d).parallelGroups,undefined);
 const raw=toBackup(d);assert.deepEqual(loadBackup(raw).document,d);
 assert.deepEqual(activeWorkspace(selectSet(d,source)),s);
 const retained=replaceOfferings(s,s.offerings.map(o=>({...o,name:o.id==='basic1'?'基礎化学':o.name})));
 assert.deepEqual(tagged(retained),tagged(s));assert.deepEqual(retained.parallelGroups,s.parallelGroups);
 assert.throws(()=>replaceOfferings(s,s.offerings.filter(o=>o.id!=='basic1')),/同時授業/);
 for(const invalid of [w=>w.plans[0].blocks[0].parallelId='g999',w=>delete tagged(w)[0].parallelId,w=>w.parallelGroups[0].members[0].count=3,w=>w.schemaVersion=1]){
  const x=structuredClone(s);invalid(x);assert.throws(()=>fromJSON(JSON.stringify(x)),/同時授業/);
 }
});
test('hard constrained sample exact scores; proposed matrices include tags, no source overwrite',()=>{
 for(const [ids,score,count] of [[choose(seed(),'chemistry2',2),[1,4,4,3],101],[[choose(seed(),'optional3',1)[0],choose(seed(),'exercise3',1)[0]],[1,4,3,3],64]]){
  const s=createParallel(seed(),'p1',ids),before=structuredClone(s),p=prepareProblem(s,'p1'),r=solve(p);
  assert.equal(r.complete,true);assert.deepEqual(r.candidates[0].score,score);assert.equal(r.optimalCount,count);
  const n=addSuggestedPlans(s,'p1',r.candidates.map(c=>c.matrix),p.offerings.map(o=>o.id),r.candidates.map(c=>c.bucketMatrix));
  assert.deepEqual(s,before);assert.deepEqual(n.plans[0],s.plans[0]);
  for(const plan of n.plans.slice(1)){assert.equal(valid(n,plan.id),true);assert.equal(summary(n,plan.id).assignedPeriods,47);assert.equal(tagged(n,plan.id).length,ids.length);}
  const reset=resetPlan(s,'p1'),rp=prepareProblem(reset,'p1'),rr=solve(rp);assert.equal(rr.candidates[0].moved,0);
  assert.throws(()=>addSuggestedPlans(s,'p1',[r.candidates[0].matrix],p.offerings.map(o=>o.id)),/同時授業/);
 }
});
test('teacher removal may make a condition impossible but never silently removes it',()=>{
 let s=createParallel(seed(),'p1',[...choose(seed(),'required3',2),...choose(seed(),'exercise3',1)]);
 s=removeTeacher(s,'c');assert.equal(tagged(s).length,3);
 assert.match(parallelWarnings(s,'p1')[0].message,/先生/);
 assert.throws(()=>prepareProblem(s,'p1'),/同時授業.*3組.*先生.*2人/);
});
test('independent individual-block oracle: partial groups, mixed subjects, multiple simultaneous sets',()=>{
 let rng=7,rand=n=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng%n;};
 const compare=(a,b)=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i];return 0;};
 const lexical=(a,b)=>a<b?-1:a>b?1:0;
 for(let run=0;run<54;run++){
   const n=2+rand(3),N=3+rand(5),m=2+rand(Math.min(N-1,4));
   const teachers=Array.from({length:n},(_,i)=>({id:'t'+i,name:'T'+i})),offerings=Array.from({length:m},(_,i)=>({id:'o'+i,name:'科目'+i,label:'',grade:i%3+1,periods:1+rand(5),groups:0}));
   const b=Array.from({length:N},(_,i)=>{const o=offerings[i<m?i:rand(m)];o.groups++;return{id:'b'+i,offeringId:o.id,teacherId:rand(n+1)<n?teachers[rand(n)].id:null};});
   let s={schemaVersion:1,teachers,offerings,plans:[{id:'p1',name:'案1',blocks:b}]};
   const shuffled=b.map(x=>x.id);for(let i=shuffled.length-1;i>0;i--){const j=rand(i+1);[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}
   const k=2+rand(Math.min(n,N)-1);s=createParallel(s,'p1',shuffled.slice(0,k));
   if(N-k>=2&&rand(2))s=createParallel(s,'p1',shuffled.slice(k,k+2));
   const p=prepareProblem(s,'p1'),actual=solve(p),pool=new Map(),slots=blocks(s);let best=null;
   for(let code=0;code<n**N;code++){
     const owners=[],used=new Set(),counts=Array.from({length:n},()=>Array(m).fill(0)),bc=Array.from({length:n},()=>Array(p.buckets.length).fill(0));let x=code,legal=true,moved=0;
     for(const slot of slots){
       const t=x%n;x=Math.floor(x/n);
       if(slot.parallelId){const key=slot.parallelId+':'+t;if(used.has(key)){legal=false;break;}used.add(key);}
       const i=offerings.findIndex(o=>o.id===slot.offeringId),j=p.buckets.findIndex(o=>o.offeringId===slot.offeringId&&o.parallelId===(slot.parallelId||null));
       counts[t][i]++;bc[t][j]++;if(slot.teacherId!==null&&slot.teacherId!==teachers[t].id)moved++;
     }
     if(!legal)continue;
     const loads=counts.map(r=>r.reduce((a,g,i)=>a+g*offerings[i].periods,0)),kinds=counts.map(r=>r.filter(g=>g).length);
     const score=[Math.max(...loads)-Math.min(...loads),...kinds.slice().sort((a,b)=>b-a)];if(best&&compare(score,best)>0)continue;
     if(!best||compare(score,best)<0){best=score;pool.clear();}
     const shape=counts.map(r=>r.join(',')).sort().join('|'),tie=bc.map(r=>r.join(',')).join('|'),old=pool.get(shape);
     if(!old||moved<old.moved||moved===old.moved&&tie<old.tie)pool.set(shape,{shape,tie,score,moved,matrix:counts,bucketMatrix:bc,loads,kinds,preparations:counts.map(row=>row.reduce((n,g,i)=>n+(g?offerings[i].periods:0),0))});
   }
   const top=[...pool.values()].sort((a,b)=>a.moved-b.moved||lexical(a.shape,b.shape)).slice(0,5).map(({shape,tie,...c})=>c);
   assert.equal(actual.complete,true,'run '+run);
   assert.equal(actual.optimalCount,pool.size,'run '+run);
   assert.deepEqual(actual.candidates,top,'run '+run);
 }
});
test('bounded concurrent search always returns valid complete assignment or clear impossibility',()=>{
 let s=createParallel(seed(),'p1',[...choose(seed(),'basic1',2),choose(seed(),'exercise3',1)[0]]);
 s=createParallel(s,'p1',choose(s,'chemistry2',2));
 const p=prepareProblem(s,'p1'),r=solve(p,{maxNodes:1});
 assert.equal(r.complete,false);assert.ok(r.candidates.length);
 for(const c of r.candidates){
   const n=addSuggestedPlans(s,'p1',[c.matrix],p.offerings.map(o=>o.id),[c.bucketMatrix]);
   assert.equal(valid(n,n.plans.at(-1).id),true);
   assert.equal(summary(n,n.plans.at(-1).id).assignedPeriods,47);
 }
 const broken=structuredClone(r.candidates[0].bucketMatrix),j=p.buckets.findIndex(o=>o.parallelId==='g1');
 const k=p.buckets.findIndex((o,i)=>o.parallelId==='g1'&&i!==j);
 broken[0][j]=1;broken[0][k]=1;
 assert.throws(()=>addSuggestedPlans(s,'p1',[r.candidates[0].matrix],p.offerings.map(o=>o.id),[broken]),/同時授業/);
 const impossible=structuredClone(p);impossible.teacherIds=impossible.teacherIds.slice(0,2);
 const none=solve(impossible);assert.equal(none.complete,true);assert.equal(none.candidates.length,0);assert.equal(none.reason,'impossible');
});
