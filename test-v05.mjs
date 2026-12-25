import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,resetPlan,canResetPlan,sortOfferRows,addOffering,editOffering,duplicatePlan,moveBlock,summary} from './logic.mjs';
import {newDocument,createSet,selectSet,changeWorkspace,toBackup,activeWorkspace} from './workspace.mjs';
import {replaceOfferings,matchRows,parseCSV,parseTable} from './spreadsheet.mjs';

const ids=rows=>rows.map(o=>o.id);
const order=(s,id='p1')=>s.plans.find(p=>p.id===id).blocks.map(b=>b.id);
const formal=(s,b)=>s.offerings.find(o=>o.id===b.offeringId);
const collator=new Intl.Collator('ja-JP',{numeric:true,sensitivity:'base'});
function assertSorted(s,planId='p1') {
  const blocks=s.plans.find(p=>p.id===planId).blocks;
  for(let i=1;i<blocks.length;i++){
    const a=formal(s,blocks[i-1]),b=formal(s,blocks[i]);
    assert.ok(a.grade<b.grade||(a.grade===b.grade&&collator.compare(a.name,b.name)<=0),a.name+' before '+b.name);
  }
}
test('reset sorts all blocks by numeric grade and formal subject name; other plan and inventory intact',()=>{
  let s=duplicatePlan(seed(),'p1');
  // Existing tray and an excess token must be included; aliases deliberately reverse names.
  let a=s.plans[0].blocks.find(b=>b.offeringId==='basic1');
  s=moveBlock(s,'p1',a.id,null);
  s=editOffering(s,'basic1',{groups:5,label:'Z'});
  s=editOffering(s,'basic1',{groups:4});
  s=editOffering(s,'science1',{label:'A'});
  const before=structuredClone(s);
  const n=resetPlan(s,'p1');
  assertSorted(n);assert.ok(n.plans[0].blocks.every(b=>b.teacherId===null));
  assert.deepEqual([...order(n)].sort(),[...order(s)].sort());
  assert.equal(summary(n,'p1').trayPeriods,49);
  assert.deepEqual(n.plans[1],s.plans[1]);
  assert.deepEqual(s,before);
});
test('reset natural numeric order and ties keep tray-first then visual order; manual tray reorder remains free',()=>{
  let s=seed();
  for(const name of ['科目10','科目2','科目2'])s=addOffering(s,{name,label:name==='科目10'?'A':'Z',grade:1,periods:1,groups:1});
  const group=s.plans[0].blocks.filter(b=>formal(s,b).name==='科目2');
  s=moveBlock(s,'p1',group[0].id,'a');
  const n=resetPlan(s,'p1'), names=n.plans[0].blocks.map(b=>formal(n,b).name);
  assert.ok(names.indexOf('科目2')<names.indexOf('科目10'));
  assert.deepEqual(n.plans[0].blocks.filter(b=>formal(n,b).name==='科目2').map(b=>b.id),[group[1].id,group[0].id]);
  assert.equal(canResetPlan(n,'p1'),false);
  assert.deepEqual(resetPlan(n,'p1'),n);
  const last=n.plans[0].blocks.at(-1).id,first=n.plans[0].blocks[0].id;
  const shuffled=moveBlock(n,'p1',last,null,first);
  assert.equal(shuffled.plans[0].blocks[0].id,last);
  assert.equal(canResetPlan(shuffled,'p1'),true);
  assertSorted(resetPlan(shuffled,'p1'));
});
test('empty plan has no reset action; reset does not alter any other teaching set',()=>{
  const d=newDocument(),s=activeWorkspace(d);
  const n=createSet(d,'別セット');
  const empty=activeWorkspace(n);
  assert.equal(canResetPlan(empty,'p1'),false);
  const changed=changeWorkspace(selectSet(n,n.sets[0].id),resetPlan(s,'p1'));
  assert.equal(changed.schemaVersion,2);
  const out=JSON.parse(toBackup(changed));
  assert.deepEqual(out.sets[0].workspace.offerings,s.offerings);assert.deepEqual(out.sets[1],n.sets[1]);
});
test('modal sort formal names both directions, grade both directions, stable ties, blank draft rows last',()=>{
  const rows=[
    {id:'a',name:'科目10',grade:'2',label:'A',periods:'4',groups:''},
    {id:'b',name:'科目2',grade:'3',label:'Z',periods:'2',groups:'0'},
    {id:'c',name:'科目2',grade:'1',label:'Z',periods:'2',groups:'3'},
    {id:'d',name:'科目2',grade:'1',label:'X',periods:'1',groups:'1'},
    {id:null,name:' ',grade:'1',label:'',periods:'',groups:''}
  ];
  assert.deepEqual(ids(sortOfferRows(rows,'name','asc')),['c','d','b','a',null]);
  assert.deepEqual(ids(sortOfferRows(rows,'name','desc')),['a','c','d','b',null]);
  assert.deepEqual(ids(sortOfferRows(rows,'grade','asc')),['c','d','a','b',null]);
  assert.deepEqual(ids(sortOfferRows(rows,'grade','desc')),['b','a','c','d',null]);
  const sorted=sortOfferRows(rows,'grade','asc');
  assert.equal(sorted[2],rows[0]);assert.equal(sorted[2].groups,'');
  assert.deepEqual(ids(rows),['a','b','c','d',null]);
});
test('applying sorted draft/import keeps identities and exact block order',()=>{
  const s=seed(),rows=sortOfferRows(s.offerings,'grade','desc');
  const n=replaceOfferings(s,rows);
  assert.deepEqual(ids(n.offerings),ids(rows));assert.deepEqual(n.plans,s.plans);
  const raw='科目名,学年,コマ/組,組数\n化学基礎,1,2,4\n化学,2,4,2\n';
  const imported=matchRows(s.offerings,parseTable(parseCSV(raw)).rows);
  assert.deepEqual(ids(sortOfferRows(imported,'grade','desc')),['chemistry2','basic1']);
});
