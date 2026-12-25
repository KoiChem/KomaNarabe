import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {seed,summary,requirements,moveBlock,duplicatePlan,editOffering} from './logic.mjs';
import {moveBlocks,resetPlan,visualBlocks} from './logic.mjs';
import {newDocument,loadBackup,fromStored,toBackup,activeWorkspace,changeWorkspace,createSet,selectSet,renameSet,deleteSet,restoreLegacy,emptyWorkspace} from './workspace.mjs';
import {parseCSV,decodeCSV,parseTable,matchRows,replaceOfferings,previewReplacement,inspectXlsx,readWorkbook} from './spreadsheet.mjs';
const req=createRequire(import.meta.url),XLSX=req('./vendor/xlsx.mini.min.js');
const sample=seed(),p='p1';
const sum=(s,id=p)=>[...summary(s,id).loads.values()];
const tok=(s,off,owner,id=p)=>s.plans.find(q=>q.id===id).blocks.find(x=>x.offeringId===off&&x.teacherId===owner).id;
test('reset just one plan, preserve all inventory including surplus and preexisting tray',()=>{
 let s=duplicatePlan(sample,p), second=s.plans[1].id;
 s=editOffering(s,'basic1',{groups:5});s=editOffering(s,'basic1',{groups:4});
 const q=resetPlan(s,second);
 assert.deepEqual(sum(q),[16,16,15]);assert.deepEqual(sum(q,second),[0,0,0]);
 assert.equal(summary(q,second).trayPeriods,49);assert.equal(summary(q,second).excess,1);
 assert.deepEqual(q.plans[0],s.plans[0]); assert.deepEqual(requirements(q),requirements(s));
 assert.deepEqual(resetPlan(q,second),q);
});
test('batch across lanes visual order and target insertion',()=>{
 const ids=[tok(sample,'basic1','c'),tok(sample,'science2','a'),tok(sample,'optional3','b')];
 const target=tok(sample,'chemistry2','a');
 const n=moveBlocks(sample,p,ids,'a',target);
 assert.deepEqual(sum(n),[22,12,13]);
 assert.deepEqual(n.plans[0].blocks.filter(b=>b.teacherId==='a').slice(0,3).map(b=>b.id),[ids[1],ids[2],ids[0]]);
 assert.deepEqual(sum(sample),[16,16,15]);
 assert.throws(()=>moveBlocks(sample,p,[ids[0],'missing'],'a'));
 assert.throws(()=>moveBlocks(sample,p,[ids[0],ids[0]],'a'));
});
test('batch move prohibited as a whole if any tray token would exceed requirement',()=>{
 let s=editOffering(sample,'basic1',{groups:5});s=editOffering(s,'basic1',{groups:4});
 const extra=tok(s,'basic1',null), normal=tok(s,'science2','a');
 assert.throws(()=>moveBlocks(s,p,[normal,extra],'b'));
 assert.deepEqual(sum(s),[16,16,15]);
 assert.equal(summary(s,p).trayPeriods,2);
 let n=moveBlocks(s,p,[normal,tok(s,'basic1','c')],null);
 assert.deepEqual(sum(n),[14,16,13]);assert.equal(summary(n,p).trayPeriods,6);
 // Selected extra plus another basic token, 3 assigned, would increase to 5.
 assert.throws(()=>moveBlocks(n,p,n.plans[0].blocks.filter(b=>b.teacherId===null&&b.offeringId==='basic1').map(b=>b.id),'a'));
});
test('range order follows lanes then tray; global moves do not reorder unrelated lane',()=>{
 const n=moveBlock(sample,p,tok(sample,'chemistry2','a'),null);
 const order=visualBlocks(n,p);
 assert.equal(order.at(-1).teacherId,null);
 assert.deepEqual(order.filter(b=>b.teacherId==='b'),n.plans[0].blocks.filter(b=>b.teacherId==='b'));
});
test('v1 migration unchanged, v2 backup restores all and active set, independent IDs',()=>{
 const old=JSON.stringify(sample), migrated=fromStored(old);
 assert.equal(migrated.migrated,true);assert.deepEqual(activeWorkspace(migrated.document),sample);
 let d=createSet(migrated.document,'新年度',emptyWorkspace());
 assert.equal(d.sets.length,2);assert.deepEqual(sum(activeWorkspace(d)),[0,0,0]);
 const newId=d.selectedSetId,oldId=d.sets[0].id;
 d=selectSet(d,oldId);d=changeWorkspace(d,resetPlan(activeWorkspace(d),p));
 assert.equal(d.sets[1].workspace.offerings.length,0);assert.equal(d.selectedSetId,oldId);
 d=renameSet(d,newId,'別学年');d=selectSet(d,newId);
 assert.deepEqual(loadBackup(toBackup(d)).document,d);
 assert.equal(loadBackup(old).kind,'legacy');
 assert.throws(()=>deleteSet(deleteSet(d,newId),oldId));
});
test('legacy import adds or replaces selected only; invalid envelope all rejected',()=>{
 let d=createSet(newDocument(),'新規',emptyWorkspace()),orig=d.sets[0].workspace;
 d=restoreLegacy(d,sample,'new','旧版');
 assert.deepEqual(d.sets[0].workspace,orig);assert.equal(d.sets.length,3);
 d=restoreLegacy(d,emptyWorkspace(),'replace');assert.equal(d.sets.length,3);assert.equal(activeWorkspace(d).offerings.length,0);
 for(const corrupt of [
   x=>x.selectedSetId='missing',x=>x.sets[1].id=x.sets[0].id,
   x=>x.sets[0].workspace.plans[0].blocks[0].teacherId='ghost',x=>x.sets=[]
 ]){const x=JSON.parse(toBackup(d));corrupt(x);assert.throws(()=>loadBackup(JSON.stringify(x)));}
});
test('CSV quoted strings, BOM, CRLF, leading zeros and numeric/fullwidth grade',()=>{
 const csv='\uFEFF科目名,学年,コマ/組,組数,略称\r\n"理科,演習",１年,2,04,"理科""例"\r\n探究,2,3,0,探求\r\n化学,３,2,,\r\n';
 const rows=parseTable(parseCSV(decodeCSV(new TextEncoder().encode(csv)))).rows;
 assert.deepEqual(rows.map(x=>[x.name,x.grade,x.periods,x.groups,x.label]),[['理科,演習',1,2,4,'理科"例'],['探究',2,3,0,'探求'],['化学',3,2,null,'']]);
 assert.throws(()=>parseCSV('a,"unclosed'));
 assert.throws(()=>parseTable(parseCSV('科目名,学年,コマ/組,組数\n化学,4,2,3')));
});
test('column orientation original sheet and lower plan graphic ignored; unknown not zero',()=>{
 const rows=parseTable([['','化学基礎','創造理数探究基礎', ''],['学年',1,'１年',''],['コマ',2,2,''],['組',4,'',''],['総コマ',8,0,8],[''],['案1','foo']]).rows;
 assert.deepEqual(rows.map(x=>x.groups),[4,null]); assert.deepEqual(rows.map(x=>x.grade),[1,1]); assert.equal(rows[0].label,null);
});
test('import matching retains stable IDs and allocation; change and addition only new tokens; removals preview',()=>{
 const rows=[{name:'化学基礎',grade:1,periods:2,groups:5,label:null},{name:'化学',grade:2,periods:4,groups:2,label:null},{name:'新科目',grade:3,periods:1,groups:2,label:'新'}];
 const matched=matchRows(sample.offerings,rows);
 assert.equal(matched[0].id,'basic1');assert.equal(matched[0].label,'化基礎');
 const preview=previewReplacement(sample,matched);assert.equal(preview.retained,2);assert.equal(preview.added,1);assert.equal(preview.removed.length,9);
 const n=replaceOfferings(sample,matched);
 assert.equal(n.plans[0].id,p);assert.deepEqual(n.teachers,sample.teachers);
 assert.equal(n.plans[0].blocks.filter(b=>b.offeringId==='basic1'&&b.teacherId==='c').length,4);
 assert.equal(n.plans[0].blocks.filter(b=>b.offeringId==='basic1'&&b.teacherId===null).length,1);
 assert.equal(summary(n,p).trayPeriods,4);
 const draft=matchRows([],[rows[0]]);assert.equal(draft[0].id,null);
 assert.throws(()=>matchRows(sample.offerings,[rows[0],rows[0]]));
});
test('real XLSX template roundtrip; example numeric grade, zero and blank; hidden/formula',async()=>{
 const bytes=new Uint8Array(fs.readFileSync('templates/KomaNarabe-input.xlsx'));
 await inspectXlsx(bytes);
 const info=await readWorkbook(XLSX,bytes);assert.ok(info.some(s=>s.name==='入力用'&&s.error));const example=info.find(s=>s.name==='記入例');
 assert.ok(example);assert.deepEqual(example.rows.map(x=>x.groups),[4,0,null]);
 const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['科目名','学年','コマ/組','組数'],['化学',1,2,4]]),'裏');
 const good=XLSX.utils.aoa_to_sheet([['科目名','学年','コマ/組','組数'],['化学',1,2,4]]);
 good.B2={t:'n',v:1,f:'1+0'};
 XLSX.utils.book_append_sheet(w,good,'数式');w.Workbook={Sheets:[{Hidden:1},{Hidden:0}]};
 const generated=new Uint8Array(XLSX.write(w,{bookType:'xlsx',type:'array'}));
 const sheets=await readWorkbook(XLSX,generated);
 assert.equal(sheets.length,1);assert.equal(sheets[0].name,'数式');assert.match(sheets[0].error,/数式/);
 await assert.rejects(()=>inspectXlsx(new Uint8Array([0,1,2,3])));
});
test('legacy duplicate offering names remain distinct; ambiguous sheet reconciliation is rejected',()=>{
  const s=seed();
  s.offerings.push({...s.offerings[0],id:'another-basic',groups:0});
  const migrated=fromStored(JSON.stringify(s));
  assert.deepEqual(activeWorkspace(migrated.document),s);
  assert.throws(()=>matchRows(s.offerings,[{name:'化学基礎',grade:1,periods:2,groups:4,label:null}]),/同名/);
});
test('CP932 CSV and genuine template filled in input sheet',async()=>{
  const rows=parseTable(parseCSV(decodeCSV(Uint8Array.from(Buffer.from('89c896da96bc2c8a77944e2c8352837d2f91672c916790940d0a89bb8a772c312c322c34','hex'))))).rows;
  // Verified Windows Japanese encoded header and a numeric grade.
  assert.equal(rows[0].grade,1);assert.equal(rows[0].groups,4);
  const w=XLSX.read(new Uint8Array(fs.readFileSync('templates/KomaNarabe-input.xlsx')),{type:'array'});
  XLSX.utils.sheet_add_aoa(w.Sheets['入力用'],[['化学基礎',1,2,4,'化基礎'],['創造理数探究基礎','１年',2,0,'探求'],['理数探究','2年',3,null,'探求']],{origin:'A2'});
  const raw=new Uint8Array(XLSX.write(w,{bookType:'xlsx',type:'array',compression:true}));
  const input=(await readWorkbook(XLSX,raw)).find(s=>s.name==='入力用');
  assert.deepEqual(input.rows.map(r=>[r.grade,r.groups]),[[1,4],[1,0],[2,null]]);
});
