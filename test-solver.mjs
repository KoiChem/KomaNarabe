import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,resetPlan,moveBlock,editOffering,summary,toJSON,fromJSON,addSuggestedPlans,duplicatePlan} from './logic.mjs';
import {prepareProblem,solve} from './solver.mjs';
const cmp=(a,b)=>a.reduce((v,x,i)=>v||x-b[i],0);
const sig=m=>m.map(row=>row.join(',')).sort().join('|');
// Independent block-level oracle. The solver uses grouped distributions rather than individual blocks.
function oracle(p){
  const slots=p.offerings.flatMap((o,i)=>Array(o.groups).fill(i));
  const n=p.teacherIds.length,m=p.offerings.length,L=slots.length,byShape=new Map();
  let best=null;
  for(let v=0;v<n**L;v++){
    let x=v,M=Array.from({length:n},()=>Array(m).fill(0));
    for(const i of slots){M[x%n][i]++;x=Math.floor(x/n);}
    const loads=M.map(r=>r.reduce((a,c,i)=>a+c*p.offerings[i].periods,0));
    const kinds=M.map(r=>r.filter(c=>c>0).length).sort((a,b)=>b-a);
    const score=[Math.max(...loads)-Math.min(...loads),...kinds];
    if(best&&cmp(score,best)>0)continue;
    if(!best||cmp(score,best)<0){best=score;byShape.clear();}
    const moved=p.assigned-M.reduce((a,r,t)=>a+r.reduce((b,c,i)=>b+Math.min(c,p.current[t][i]),0),0);
    const shape=sig(M), tie=M.map(r=>r.join(',')).join('|');
    const prev=byShape.get(shape);
    if(!prev||moved<prev.moved||moved===prev.moved&&tie<prev.tie)byShape.set(shape,{shape,moved,tie,M});
  }
  const sorted=[...byShape.values()].sort((a,b)=>a.moved-b.moved||(a.shape<b.shape?-1:a.shape>b.shape?1:0));
  return {score:best,top:sorted.slice(0,5),count:sorted.length};
}
function fixture(n,rows,assign=false){
  const teachers=Array.from({length:n},(_,i)=>({id:'t'+i,name:'T'+i}));
  let blocks=[],offerings=rows.map(([periods,groups],i)=>({id:'o'+i,name:'科目'+i,label:'',grade:i%3+1,periods,groups}));
  for(const o of offerings)for(let g=0;g<(o.groups||0);g++)blocks.push({id:'b'+blocks.length,offeringId:o.id,teacherId:assign&&g%2===0?teachers[(blocks.length+1)%n].id:null});
  return {schemaVersion:1,teachers,offerings,plans:[{id:'p1',name:'案1',blocks}]};
}
function checkOracle(s){
  const p=prepareProblem(s,'p1'),want=oracle(p),r=solve(p);
  assert.equal(r.complete,true);
  assert.deepEqual(r.candidates[0].score,want.score);
  assert.deepEqual(r.candidates.map(c=>[sig(c.matrix),c.moved,c.matrix]),want.top.map(c=>[c.shape,c.moved,c.M]));
}
test('sample yields 5 distinct balanced optimums with nearest representative moving 3 assigned groups',()=>{
  const s=seed(),p=prepareProblem(s,'p1'),r=solve(p);
  assert.equal(r.complete,true);assert.equal(r.optimalCount,82);assert.equal(r.candidates.length,5);
  const first=r.candidates[0];
  assert.deepEqual(first.loads,[15,16,16]);assert.deepEqual(first.kinds,[3,4,3]);assert.equal(first.moved,3);
  assert.equal(new Set(r.candidates.map(c=>sig(c.matrix))).size,5);
  assert.ok(r.candidates.every(c=>c.score.join(',')===first.score.join(',')));
});
test('oracle comparison on small nondivisible and exact-balance/preparation-conflict cases',()=>{
  for(const [n,rows] of [[2,[[1,6],[1,4]]],[2,[[4,1],[2,2]]],[3,[[6,1],[4,2],[2,1]]],[3,[[2,3],[3,2],[2,1]]],[4,[[2,2],[1,1]]],[1,[[3,2],[4,1]]]])for(const a of [false,true])checkOracle(fixture(n,rows,a));
  const p=prepareProblem(fixture(2,[[1,6],[1,4]]),'p1');
  const c=solve(p).candidates[0];assert.deepEqual(c.loads,[5,5]);assert.deepEqual(c.kinds.slice().sort(),[1,2]);
});
test('50 deterministic small random fixtures match independent block-level ranking',()=>{
  let seed=129;const rnd=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  for(let z=0;z<50;z++){let n=2+rnd(3),rows=Array.from({length:1+rnd(4)},()=>[1+rnd(5),1+rnd(2)]);checkOracle(fixture(n,rows,!!rnd(2)));}
});
test('blank, zero-only and surplus are rejected; zero-group offering does not count',()=>{
  assert.throws(()=>prepareProblem(editOffering(seed(),'basic1',{groups:null}),'p1'),/未定/);
  assert.throws(()=>prepareProblem(editOffering(seed(),'basic1',{groups:3}),'p1'),/余分/);
  assert.throws(()=>prepareProblem(fixture(3,[[2,0]]),'p1'),/コマがありません/);
  assert.equal(prepareProblem(seed(),'p1').offerings.length,10);
});
test('all unassigned and partially assigned placements are unlocked and do not count as moved',()=>{
  const s=resetPlan(seed(),'p1'),p=prepareProblem(s,'p1'),r=solve(p);assert.equal(p.assigned,0);
  assert.equal(r.candidates[0].moved,0);assert.equal(r.optimalCount,82);
  const a=moveBlock(s,'p1',s.plans[0].blocks[0].id,'b'),q=prepareProblem(a,'p1');assert.equal(q.assigned,1);
  assert.equal(solve(q).candidates[0].moved,0);
});
test('bounded general search never claims optimal; returns validated complete assignment',()=>{
  const p=prepareProblem(fixture(3,[[1,6],[1,4]]),'p1'),r=solve(p,{maxNodes:1});
  assert.equal(r.complete,false);assert.ok(r.candidates.length>0);assert.equal(r.optimalCount,null);
  for(const c of r.candidates)assert.equal(c.loads.reduce((a,b)=>a+b,0),10);
});
test('add selected proposals atomically as independent plans, existing schema round-trip and other plans remain untouched',()=>{
  const s=duplicatePlan(seed(),'p1'),before=structuredClone(s),p=prepareProblem(s,'p1'),r=solve(p);
  const added=addSuggestedPlans(s,'p1',[r.candidates[0].matrix,r.candidates[2].matrix],p.offerings.map(o=>o.id));
  assert.deepEqual(s,before);assert.equal(added.plans.length,4);
  assert.deepEqual(added.plans.slice(0,2),before.plans);
  for(const plan of added.plans.slice(2)){const x=summary(added,plan.id);assert.equal(x.assignedPeriods,47);assert.equal(x.trayPeriods,0);assert.equal(x.excess,0);}
  assert.equal(new Set(added.plans.flatMap(p=>p.blocks.map(b=>b.id))).size,4*18);
  assert.deepEqual(fromJSON(toJSON(added)),added);
  let broken=structuredClone(r.candidates[0].matrix);broken[0][0]+=1;
  assert.throws(()=>addSuggestedPlans(s,'p1',[r.candidates[0].matrix,broken],p.offerings.map(o=>o.id)));
  assert.deepEqual(s,before);
});
test('a bounded run does not discard a better existing valid plan',()=>{
  const s=fixture(25,[...Array.from({length:23},()=>[15,1]),[8,1],[7,1],[6,1],[5,1],[4,1]]);
  s.plans[0].blocks.forEach((b,i)=>b.teacherId='t'+(i<23?i:i<25?23:24));
  const r=solve(prepareProblem(s,'p1'));
  assert.equal(r.candidates[0].score[0],0);
  assert.equal(r.candidates[0].moved,0);
});
test('movement breaks ties before extra dispersion preferences',()=>{
  const s=fixture(5,[[4,1],[10,1],[4,1],[6,1],[10,1],[4,1]]);
  s.plans[0].blocks.forEach((b,i)=>b.teacherId='t'+[0,1,2,0,3,4][i]);
  const p=prepareProblem(s,'p1'),r=solve(p),c=r.candidates[0];
  assert.equal(c.moved,0);assert.deepEqual(c.loads,[10,10,4,10,4]);
  checkOracle(s);
});
