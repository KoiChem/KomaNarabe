import test from 'node:test';
import assert from 'node:assert/strict';
import {
  seed, summary, requirements, moveBlock, duplicatePlan, editOffering,
  addOffering, deleteOffering, removeExcess, addTeacher, removeTeacher,
  renameTeacher, renamePlan, deletePlan, toJSON, fromJSON
} from './logic.mjs';

const totals = (s, p=0) => [...summary(s,s.plans[p].id).loads.values()];
const o = (s,id) => s.offerings.find(x=>x.id===id);
const b = (s,p,off,owner) => s.plans[p].blocks.find(x=>x.offeringId===off && x.teacherId===owner);
const planId = (s,p=0)=>s.plans[p].id;
const counts = (s, id, p=0)=>summary(s,planId(s,p)).rows.find(x=>x.id===id);

test('sample: 47 periods, 18 groups, 10 taught offerings, 16/16/15; no warnings',()=>{
  const s=seed();
  assert.deepEqual(totals(s),[16,16,15]);
  assert.deepEqual(requirements(s),{periods:47,groups:18,unknown:0});
  assert.equal(s.offerings.length,11);
  assert.equal(s.offerings.filter(x=>x.groups>0).length,10);
  assert.equal(s.plans[0].blocks.length,18);
  assert.ok(summary(s,planId(s)).rows.every(x=>x.assigned===x.required && x.excess===0));
  assert.equal(o(s,'inquiry1').groups,0);
  assert.equal(o(s,'inquiry1').periods,2);
  assert.equal(o(s,'inquiry1').label,'探求');
  assert.equal(o(s,'required3').label,'必修演');
});
test('a move of 2 periods changes only two recipients',()=>{
  const s=seed(); const p=planId(s);
  const n=moveBlock(s,p,b(s,0,'science2','a').id,'c');
  assert.deepEqual(totals(n),[14,16,17]);
  assert.deepEqual(totals(s),[16,16,15]);
  assert.equal(summary(n,p).assignedPeriods,47);
});
test('move to tray and back preserves count and load conservation',()=>{
  const s=seed(), p=planId(s), id=b(s,0,'science2','a').id;
  const n=moveBlock(s,p,id,null);
  assert.deepEqual(totals(n),[14,16,15]);
  assert.equal(summary(n,p).trayPeriods,2);
  assert.equal(summary(n,p).assignedPeriods+summary(n,p).trayPeriods,47);
  assert.equal(counts(n,'science2').missing,1);
  assert.deepEqual(totals(moveBlock(n,p,id,'a')),[16,16,15]);
});
test('duplicate independent, no cross-plan ownership or accidental identity',()=>{
  const s=duplicatePlan(seed(),'p1');
  assert.equal(s.plans.length,2);
  const id=b(s,1,'science2','a').id;
  assert.ok(!s.plans[0].blocks.some(x=>x.id===id));
  const n=moveBlock(s,planId(s,1),id,'c');
  assert.deepEqual(totals(n,0),[16,16,15]);
  assert.deepEqual(totals(n,1),[14,16,17]);
  assert.throws(()=>moveBlock(n,'p1',id,'b'));
});
test('group 4 to 5 adds one tray block to every plan; 5 to 4 preserves inventory',()=>{
  let s=duplicatePlan(seed(),'p1');
  s=editOffering(s,'basic1',{groups:5});
  assert.equal(requirements(s).periods,49);
  for(let p=0;p<2;p++){
    assert.equal(counts(s,'basic1',p).inventory,5);
    assert.equal(counts(s,'basic1',p).missing,1);
    assert.equal(summary(s,planId(s,p)).trayPeriods,2);
  }
  s=editOffering(s,'basic1',{groups:4});
  assert.equal(requirements(s).periods,47);
  for(let p=0;p<2;p++){
    assert.equal(counts(s,'basic1',p).excess,1);
    assert.equal(counts(s,'basic1',p).assignedExcess,0);
    assert.equal(s.plans[p].blocks.length,19);
  }
  assert.throws(()=>moveBlock(s,'p1',b(s,0,'basic1',null).id,'a'));
  assert.throws(()=>removeExcess(s,'p1',b(s,0,'chemistry2','a').id));
  const n=removeExcess(s,'p1',b(s,0,'basic1',null).id);
  assert.equal(counts(n,'basic1').excess,0);
  assert.equal(counts(n,'basic1',1).excess,1);
  assert.equal(n.plans[0].blocks.length,18);
});
test('raw Plan4-like dirty case: 49 after adding inquiry, then set count 0 and retire C',()=>{
  let s=editOffering(seed(),'inquiry1',{groups:1}), p=planId(s);
  s=moveBlock(s,p,b(s,0,'inquiry1',null).id,'c');
  assert.deepEqual(totals(s),[16,16,17]);
  s=editOffering(s,'inquiry1',{groups:0});
  assert.equal(requirements(s).periods,47);
  assert.equal(counts(s,'inquiry1').assignedExcess,1);
  assert.equal(summary(s,p).assignedPeriods,49);
  const id=b(s,0,'inquiry1','c').id;
  const tray=moveBlock(s,p,id,null);
  assert.equal(counts(tray,'inquiry1').excess,1);
  assert.equal(counts(tray,'inquiry1').assignedExcess,0);
  assert.throws(()=>moveBlock(tray,p,id,'c'));
  assert.deepEqual(totals(removeExcess(s,p,id)),[16,16,15]);
});
test('increasing requirement uses already present inventory; zero does not generate phantom block',()=>{
  let s=editOffering(seed(),'inquiry1',{groups:1});
  s=moveBlock(s,'p1',b(s,0,'inquiry1',null).id,'c');
  s=editOffering(s,'inquiry1',{groups:0});
  s=editOffering(s,'inquiry1',{groups:1});
  assert.equal(counts(s,'inquiry1').inventory,1);
  assert.equal(counts(s,'inquiry1').excess,0);
  assert.equal(summary(s,'p1').trayPeriods,0);
});
test('blank is unknown, not zero; existing inventory persists; unknown adds no new token',()=>{
  const s=editOffering(seed(),'basic1',{groups:null});
  assert.equal(o(s,'basic1').groups,null);
  assert.equal(counts(s,'basic1').inventory,4);
  assert.equal(counts(s,'basic1').required,null);
  assert.equal(counts(s,'basic1').excess,0);
  assert.deepEqual(requirements(s),{groups:14,periods:39,unknown:1});
  const z=editOffering(s,'basic1',{groups:0});
  assert.equal(counts(z,'basic1').excess,4);
  assert.equal(counts(z,'basic1').assignedExcess,4);
  const u=addOffering(s,{name:'未定講座',label:'',grade:1,periods:2,groups:null});
  assert.equal(u.plans[0].blocks.length,18);
});
test('edit periods uses shared source, counts independently across plans',()=>{
  const s=editOffering(duplicatePlan(seed(),'p1'),'basic1',{periods:3,label:'基礎'});
  assert.equal(requirements(s).periods,51);
  assert.deepEqual(totals(s,0),[16,16,19]);
  assert.deepEqual(totals(s,1),[16,16,19]);
  assert.equal(o(s,'basic1').label,'基礎');
});
test('add and delete offering apply across plans with no orphaned token',()=>{
  let s=addOffering(duplicatePlan(seed(),'p1'),{name:'新講座',label:'新',grade:2,periods:3,groups:2});
  const id=s.offerings.at(-1).id;
  assert.equal(requirements(s).periods,53);
  assert.equal(summary(s,'p1').trayPeriods,6);
  assert.equal(summary(s,planId(s,1)).trayPeriods,6);
  s=deleteOffering(s,id);
  assert.equal(requirements(s).periods,47);
  assert.ok(s.plans.every(p=>p.blocks.every(x=>x.offeringId!==id)));
});
test('teacher add and remove preserves every block; removal moves owned blocks to tray',()=>{
  let s=addTeacher(duplicatePlan(seed(),'p1'),'D');
  assert.deepEqual(totals(s),[16,16,15,0]);
  s=renameTeacher(s,'c','先生C');
  s=removeTeacher(s,'c');
  assert.deepEqual(totals(s),[16,16,0]);
  for(const p of s.plans){
    assert.equal(p.blocks.length,18);
    assert.equal(summary(s,p.id).trayPeriods,15);
  }
  assert.throws(()=>removeTeacher(removeTeacher(removeTeacher(s,'a'),'b'),s.teachers.at(-1).id));
});
test('plan rename and deletion, never delete last',()=>{
  let s=duplicatePlan(seed(),'p1');
  s=renamePlan(s,planId(s,1),'別案');
  assert.equal(s.plans[1].name,'別案');
  s=deletePlan(s,planId(s,1));
  assert.equal(s.plans.length,1);
  assert.throws(()=>deletePlan(s,'p1'));
});
test('same-lane order changes, invalid before target is rejected',()=>{
  const s=seed(), a=s.plans[0].blocks.filter(b=>b.teacherId==='a');
  let n=moveBlock(s,'p1',a.at(-1).id,'a',a[0].id);
  assert.equal(n.plans[0].blocks.filter(b=>b.teacherId==='a')[0].id,a.at(-1).id);
  assert.deepEqual(totals(n),totals(s));
  assert.throws(()=>moveBlock(n,'p1',a[0].id,'a',b(s,0,'basic1','c').id));
});
test('round-trip retains dirty, unknown, tray, order, labels and duplicate plans',()=>{
  let s=duplicatePlan(seed(),'p1');
  s=editOffering(s,'basic1',{groups:3});
  s=editOffering(s,'inquiry1',{groups:null});
  s=moveBlock(s,'p1',b(s,0,'basic1','c').id,null);
  assert.deepEqual(fromJSON(toJSON(s)),s);
});
test('invalid import: syntax, unsupported version, duplicate IDs, references and values',()=>{
  assert.throws(()=>fromJSON('not JSON'));
  const edits=[
    s=>s.schemaVersion=99,
    s=>s.offerings[0].groups=-1,
    s=>s.offerings[0].groups=2.5,
    s=>s.offerings[0].periods=0,
    s=>s.offerings[0].grade=4,
    s=>s.offerings[0].name=' ',
    s=>s.offerings.push({...s.offerings[0]}),
    s=>s.plans[0].blocks.push({...s.plans[0].blocks[0]}),
    s=>s.plans[0].blocks[0].teacherId='missing',
    s=>s.plans[0].blocks[0].offeringId='missing',
    s=>s.plans=[],
    s=>s.teachers=[],
    s=>s.plans[0].blocks.pop()
  ];
  for(const edit of edits){let s=seed();edit(s);assert.throws(()=>fromJSON(JSON.stringify(s)));}
});
test('raw Plan1: two definite excess groups are independently repairable',()=>{
  const s=seed();
  const layout={
    a:['basic1','basic1','basic1','basic1','basic1','science2','science3','exercise3'],
    b:['chemistry2','chemistry2','inquiry3','science1','science3','inquiry1'],
    c:['required3','required3','optional3','inquiry2','science2','science1']
  };
  let id=0;
  s.plans[0].blocks=Object.entries(layout).flatMap(([teacherId,ids])=>ids.map(offeringId=>({id:'raw'+(++id),teacherId,offeringId})));
  let n=fromJSON(JSON.stringify(s));
  assert.deepEqual(totals(n),[17,18,16]);
  assert.equal(summary(n,'p1').assignedPeriods,51);
  assert.equal(summary(n,'p1').excess,2);
  assert.equal(counts(n,'basic1').excess,1);
  assert.equal(counts(n,'inquiry1').excess,1);
  n=removeExcess(n,'p1',b(n,0,'basic1','a').id);
  assert.equal(summary(n,'p1').excess,1);
  n=removeExcess(n,'p1',b(n,0,'inquiry1','b').id);
  assert.deepEqual(totals(n),[15,16,16]);
  assert.equal(summary(n,'p1').excess,0);
  assert.equal(n.plans[0].blocks.length,18);
});
