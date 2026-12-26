import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,summary,resetPlan,moveBlock,editOffering,createParallel,duplicatePlan,addSuggestedPlans,parallelWarnings,toJSON,fromJSON} from './logic.mjs';
import {prepareProblem,solve} from './solver.mjs';
const list=(map)=>[...map.values()];
const key=(m)=>m.map(r=>r.join(',')).sort().join('|');
const byTeacher=(s,id='p1')=>{const r=summary(s,id);return [list(r.loads),list(r.kinds),list(r.preparations)];};
function fixture(n,rows,owners=[]){
  const teachers=Array.from({length:n},(_,i)=>({id:'t'+i,name:'T'+i})),offerings=rows.map(([periods,groups],i)=>({id:'o'+i,name:'化学',label:'',grade:i%3+1,periods,groups}));
  let blocks=[];for(const o of offerings)for(let i=0;i<o.groups;i++){const t=owners[blocks.length];blocks.push({id:'b'+blocks.length,offeringId:o.id,teacherId:t===undefined||t===null?null:teachers[t].id});}
  return {schemaVersion:1,teachers,offerings,plans:[{id:'p1',name:'案1',blocks}]};
}
test('required preparation example: 4×3, 2×3, 3×2 groups gives 24 periods, 3 kinds, 9 preparation periods',()=>{
 const s=fixture(2,[[4,3],[2,3],[3,2]],Array(8).fill(0));
 assert.deepEqual(byTeacher(s),[[24,0],[3,0],[9,0]]);
 const n=moveBlock(s,'p1','b0','t1');assert.deepEqual(byTeacher(n),[[20,4],[3,1],[9,4]]);
 assert.deepEqual(byTeacher(resetPlan(s,'p1')),[[0,0],[0,0],[0,0]]);
 const changed=editOffering(s,'o1',{periods:5});assert.deepEqual(byTeacher(changed),[[33,0],[3,0],[12,0]]);
 assert.deepEqual(fromJSON(toJSON(changed)),changed);
 assert.deepEqual(byTeacher(duplicatePlan(s,'p1'),'p2'),byTeacher(s));
});
test('same offering is counted once across simultaneous memberships and ordinary groups; same name in another row is separate',()=>{
 let s=fixture(2,[[2,3],[4,2]],[0,0,0,0,0]);
 s=createParallel(s,'p1',['b0','b3']);s=createParallel(s,'p1',['b1','b4']);
 assert.deepEqual(byTeacher(s),[[14,0],[2,0],[6,0]]);
 const n=moveBlock(s,'p1','b3','t1');assert.deepEqual(byTeacher(n),[[10,4],[2,1],[6,4]]);
 assert.ok(parallelWarnings(n,'p1').length);
 const o=editOffering(fixture(2,[[4,2],[2,1]],[0,0,0]),'o0',{groups:null});
 assert.deepEqual(byTeacher(o),[[10,0],[2,0],[6,0]]);
 const excess=editOffering(fixture(2,[[4,2]],[0,0]),'o0',{groups:1});
 assert.deepEqual(byTeacher(excess),[[8,0],[1,0],[4,0]]);
});
test('old sample mode unchanged; preparation mode gives exactly four equally prepared shapes, not padded to five',()=>{
 const s=seed(),p=prepareProblem(s,'p1'),a=solve(p),b=solve(p,{mode:'prep'});
 assert.deepEqual(byTeacher(s),[[16,16,15],[4,5,4],[12,14,9]]);
 assert.equal(a.complete,true);assert.equal(a.optimalCount,82);assert.equal(a.candidates.length,5);
 assert.deepEqual(a.candidates[0].score,[1,4,3,3]);assert.deepEqual(a.candidates[0].preparations,[9,11,7]);assert.equal(a.candidates[0].moved,3);
 assert.deepEqual(solve(p,{mode:'types'}),a);
 assert.equal(b.complete,true);assert.equal(b.optimalCount,4);assert.equal(b.candidates.length,4);
 assert.deepEqual(b.candidates[0].score,[1,4,3,3,9,9,9]);assert.equal(b.candidates[0].moved,7);
 for(const c of b.candidates)assert.deepEqual(c.preparations,[9,9,9]);
 const next=addSuggestedPlans(s,'p1',b.candidates.map(c=>c.matrix),p.offerings.map(o=>o.id));
 assert.deepEqual(next.plans[0],s.plans[0]);for(let i=1;i<next.plans.length;i++)assert.deepEqual(byTeacher(next,next.plans[i].id)[2],b.candidates[i-1].preparations);
});
test('simultaneous group constraint is still hard in both modes and prep is counted per offering',()=>{
 let s=seed();s=createParallel(s,'p1',s.plans[0].blocks.filter(b=>b.offeringId==='chemistry2').map(b=>b.id));
 const p=prepareProblem(s,'p1'),old=solve(p),now=solve(p,{mode:'prep'});
 assert.equal(old.optimalCount,101);assert.equal(now.complete,true);assert.equal(now.optimalCount,12);
 assert.deepEqual(now.candidates[0].preparations.slice().sort((a,b)=>b-a),[11,10,10]);assert.equal(now.candidates[0].moved,7);
 for(const c of now.candidates){
   assert.deepEqual(c.preparations,c.matrix.map(row=>row.reduce((n,g,i)=>n+(g?p.offerings[i].periods:0),0)));
   const n=addSuggestedPlans(s,'p1',[c.matrix],p.offerings.map(o=>o.id),[c.bucketMatrix]);
   assert.equal(parallelWarnings(n,n.plans.at(-1).id).length,0);assert.deepEqual(byTeacher(n,n.plans.at(-1).id)[2],c.preparations);
 }
 const limited=solve(p,{mode:'prep',maxNodes:1});assert.equal(limited.complete,false);assert.ok(limited.candidates.length);
});
test('independent individual-block oracle for preparation tie-break, including anonymous concurrent groups',()=>{
 let rng=79,rand=n=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng%n;};
 const cmp=(a,b)=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i];return 0;};
 const lex=(a,b)=>a<b?-1:a>b?1:0;
 for(let run=0;run<60;run++){
  const n=2+rand(3),rows=Array.from({length:2+rand(2)},()=>[1+rand(5),1+rand(2)]),N=rows.reduce((a,r)=>a+r[1],0);
  let s=fixture(n,rows,Array.from({length:N},()=>{const t=rand(n+1);return t===n?null:t;}));
  if(run%2){const ids=s.plans[0].blocks.map(b=>b.id);s=createParallel(s,'p1',ids.slice(0,2));if(run%3===0&&ids.length>=4)s=createParallel(s,'p1',ids.slice(2,4));}
  const p=prepareProblem(s,'p1'),r=solve(p,{mode:'prep'}),pool=new Map();let best=null;
  for(let code=0;code<n**N;code++){
   const M=Array.from({length:n},()=>Array(rows.length).fill(0)),B=p.buckets?Array.from({length:n},()=>Array(p.buckets.length).fill(0)):null,seen=new Set();let x=code,moved=0,legal=true;
   for(const b of s.plans[0].blocks){
    const t=x%n;x=Math.floor(x/n);if(b.parallelId){const k=b.parallelId+':'+t;if(seen.has(k)){legal=false;break;}seen.add(k);}
    M[t][Number(b.offeringId.slice(1))]++;
    if(B)B[t][p.buckets.findIndex(k=>k.offeringId===b.offeringId&&k.parallelId===(b.parallelId||null))]++;
    if(b.teacherId!==null&&b.teacherId!==p.teacherIds[t])moved++;
   }
   if(!legal)continue;
   const L=M.map(row=>row.reduce((v,g,i)=>v+g*rows[i][0],0)),K=M.map(row=>row.filter(g=>g>0).length),P=M.map(row=>row.reduce((v,g,i)=>v+(g?rows[i][0]:0),0));
   const score=[Math.max(...L)-Math.min(...L),...K.slice().sort((a,b)=>b-a),...P.slice().sort((a,b)=>b-a)];
   if(best&&cmp(score,best)>0)continue;if(!best||cmp(score,best)<0){best=score;pool.clear();}
   const shape=key(M),tie=(B||M).map(row=>row.join(',')).join('|'),old=pool.get(shape);
   if(!old||moved<old.moved||moved===old.moved&&tie<old.tie)pool.set(shape,{shape,tie,moved,matrix:M,loads:L,kinds:K,preparations:P,score,...(B?{bucketMatrix:B}:{})});
  }
  const expected=[...pool.values()].sort((a,b)=>a.moved-b.moved||lex(a.shape,b.shape)).slice(0,5).map(({shape,tie,...c})=>c);
  assert.equal(r.complete,true,'run '+run);assert.equal(r.optimalCount,pool.size,'run '+run);assert.deepEqual(r.candidates,expected,'run '+run);
 }
});
