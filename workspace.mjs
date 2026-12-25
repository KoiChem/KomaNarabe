// Document envelope. Individual sets keep the validated v1 workspace format.
import {seed,fromJSON,toJSON} from './logic.mjs';
export const MAX_BACKUP_BYTES=20_000_000;
const copy=x=>JSON.parse(JSON.stringify(x));
const fail=m=>{throw new Error(m);};
const validName=n=>typeof n==='string'&&n.trim().length>0&&n.length<=80;
const idOK=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(id);
const size=s=>new TextEncoder().encode(s).length;
function validWorkspace(w){return fromJSON(toJSON(w));}
function checked(doc){
  if(!doc||doc.schemaVersion!==2||!Array.isArray(doc.sets)||doc.sets.length===0||doc.sets.length>100)fail('教科セットの形式が正しくありません。');
  const ids=new Set();
  const sets=doc.sets.map(s=>{
    if(!s||!idOK(s.id)||ids.has(s.id)||!validName(s.name))fail('教科セットの名前・IDが正しくありません。');
    ids.add(s.id);return {id:s.id,name:s.name,workspace:validWorkspace(s.workspace)};
  });
  if(!ids.has(doc.selectedSetId))fail('選択中のセットが正しくありません。');
  const result={schemaVersion:2,selectedSetId:doc.selectedSetId,sets};
  if(size(JSON.stringify(result,null,2))>MAX_BACKUP_BYTES)fail('全体データが大きすぎます。');
  return result;
}
export function emptyWorkspace(){
  const s=seed();s.offerings=[];s.plans[0].blocks=[];return s;
}
function wrap(workspace,name){return checked({schemaVersion:2,selectedSetId:'s1',sets:[{id:'s1',name,workspace}]});}
export function newDocument(){return wrap(seed(),'お試しセット');}
export function activeWorkspace(doc){return doc.sets.find(s=>s.id===doc.selectedSetId)?.workspace||fail('セットが見つかりません。');}
export function selectedSet(doc){return doc.sets.find(s=>s.id===doc.selectedSetId);}
export function toBackup(doc){return JSON.stringify(checked(doc),null,2);}
export function loadBackup(raw){
  if(typeof raw!=='string'||size(raw)>MAX_BACKUP_BYTES)fail('ファイルが大きすぎます。');
  let v;try{v=JSON.parse(raw);}catch{fail('データを読み込めません。');}
  if(v?.schemaVersion===1)return {kind:'legacy',workspace:validWorkspace(v)};
  return {kind:'all',document:checked(v)};
}
export function fromStored(raw){
  const parsed=loadBackup(raw);
  return parsed.kind==='legacy'?{migrated:true,document:wrap(parsed.workspace,'既存の教科セット')}:{migrated:false,document:parsed.document};
}
function changed(d,fn){let n=copy(d);fn(n);return checked(n);}
export function changeWorkspace(d,w,id=d.selectedSetId){
  return changed(d,n=>{
    const s=n.sets.find(s=>s.id===id);if(!s)fail('セットが見つかりません。');s.workspace=validWorkspace(w);
  });
}
export function selectSet(d,id){return changed(d,n=>{if(!n.sets.some(s=>s.id===id))fail('セットが見つかりません。');n.selectedSetId=id;});}
export function suggestedName(d,name){
  let base=String(name??'').trim().slice(0,72)||'教科セット',candidate=base,i=2;
  while(d.sets.some(s=>s.name===candidate))candidate=base+'（'+i+++'）';
  return candidate;
}
export function createSet(d,name,workspace=emptyWorkspace()){
  return changed(d,n=>{
    if(!validName(name))fail('教科セット名を入力してください。');
    if(n.sets.some(s=>s.name===name.trim()))fail('同じ名前の教科セットがあります。');
    let i=1;while(n.sets.some(s=>s.id==='s'+i))i++;
    const id='s'+i;n.sets.push({id,name:name.trim(),workspace:validWorkspace(workspace)});n.selectedSetId=id;
  });
}
export function renameSet(d,id,name){
  return changed(d,n=>{
    const s=n.sets.find(s=>s.id===id);
    if(!s||!validName(name))fail('教科セット名を入力してください。');
    if(n.sets.some(s=>s.id!==id&&s.name===name.trim()))fail('同じ名前の教科セットがあります。');
    s.name=name.trim();
  });
}
export function deleteSet(d,id){
  return changed(d,n=>{
    const i=n.sets.findIndex(s=>s.id===id);
    if(i<0||n.sets.length===1)fail('最後の教科セットは削除できません。');
    n.sets.splice(i,1);if(n.selectedSetId===id)n.selectedSetId=n.sets[Math.min(i,n.sets.length-1)].id;
  });
}
export function restoreLegacy(d,w,mode,name){
  if(mode==='new')return createSet(d,name,w);
  if(mode==='replace')return changeWorkspace(d,w);
  fail('読み込み先を選択してください。');
}
