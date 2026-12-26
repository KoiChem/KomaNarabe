import {seed,summary,requirements,moveBlocks,resetPlan,canResetPlan,sortOfferRows,visualBlocks,duplicatePlan,
  removeExcess,addSuggestedPlans,createParallel,removeParallel,parallelGroups,parallelName,parallelWarnings,addTeacher,removeTeacher,renameTeacher,renamePlan,deletePlan} from './logic.mjs?v=prep1';
import {newDocument,fromStored,toBackup,loadBackup,activeWorkspace,selectedSet,changeWorkspace,
  createSet,renameSet,deleteSet,selectSet,suggestedName,restoreLegacy,emptyWorkspace,MAX_BACKUP_BYTES} from './workspace.mjs';
import {decodeCSV,parseCSV,parseTable,matchRows,previewReplacement,replaceOfferings,MAX_TABLE_BYTES} from './spreadsheet.mjs';

import {prepareProblem} from './solver.mjs';

const $=id=>document.getElementById(id);
const KEY='KomaNarabe_v1_workspace';
const SAMPLE=JSON.stringify(seed());
const MAX_UNDO=40;
let documentState=newDocument(),state=activeWorkspace(documentState),stored=null,savePaused=false,saveProblem='',selected=null,drag=null,migrated=false;
const histories=new Map();
let undoStack=[],redoStack=[],offerDraft=[],offerOriginal='',teacherDraft=[],renameId=null;
let noticeTimer=0,importSerial=0,importDraft=null,legacyDraft=null,workerCancel=null;
let offerSort=null,offerComposing=false;
const printChoices=new Map();
let printIds=new Set();
function syncSet(){
  state=activeWorkspace(documentState);
  const id=documentState.selectedSetId;
  if(!histories.has(id))histories.set(id,{undo:[],redo:[]});
  ({undo:undoStack,redo:redoStack}=histories.get(id));
  selected=null;
}

try {
  stored=localStorage.getItem(KEY);
  if(stored!==null) {
    try{const result=fromStored(stored);documentState=result.document;migrated=result.migrated;syncSet();}
    catch{savePaused=true;saveProblem='保存データを読み込めません。ファイル保存または初期化をしてください。';}
  }
}catch{savePaused=true;saveProblem='自動保存を利用できません。ファイルに保存してください。';}
syncSet();
function msg(message='',error=false){
  const el=$('message');el.textContent=message;el.classList.toggle('error',error);
  clearTimeout(noticeTimer);
  if(message&&!error)noticeTimer=setTimeout(()=>{if(!drag)el.textContent='';},3500);
}
function saveStatus(){
  const el=$('save-status');
  el.textContent=savePaused?saveProblem:stored===null?'変更すると自動保存':'✓ このブラウザに保存済';
  el.classList.toggle('problem',savePaused);
}
function persist(force=false,expected=stored){
  if(savePaused&&!force){saveStatus();return;}
  try{
    const current=localStorage.getItem(KEY);
    if(current!==(force?expected:stored)){
      savePaused=true;saveProblem='別のタブで保存内容が変わりました。ファイル保存か再読み込みをしてください。';
      saveStatus();return;
    }
    const raw=toBackup(documentState);
    localStorage.setItem(KEY,raw);stored=raw;savePaused=false;saveProblem='';
  }catch{
    savePaused=true;saveProblem='自動保存できません。ファイルに保存してください。';
  }
  saveStatus();
}
window.addEventListener('storage',e=>{
  if((e.key===KEY||e.key===null)&&e.newValue!==stored){
    savePaused=true;saveProblem='別のタブで保存内容が変わりました。ファイル保存か再読み込みをしてください。';saveStatus();
  }
});
function element(tag,cls='',label){
  const e=document.createElement(tag);if(cls)e.className=cls;if(label!==undefined)e.textContent=label;return e;
}
function button(label,fn,cls=''){
  const e=element('button',cls,label);e.type='button';e.addEventListener('click',fn);return e;
}
function change(next,label,focus=null){
  if(JSON.stringify(next)===JSON.stringify(state))return false;
  const updated=changeWorkspace(documentState,next);
  undoStack.push({state,label});if(undoStack.length>MAX_UNDO)undoStack.shift();
  redoStack.length=0;documentState=updated;state=activeWorkspace(documentState);selected=null;
  persist();render(focus);msg(label);return true;
}
function changeDocument(next,label){
  clearDrag();
  const switched=next.selectedSetId!==documentState.selectedSetId;
  documentState=next;syncSet();
  if(switched)$('boards-scroll').scrollLeft=0;
  persist();render();msg(label);
}
function perform(fn,label,focus=null){
  try{return change(fn(),label,focus);}catch(e){msg(e.message||'操作できませんでした。',true);return false;}
}
function undo(){
  if(!undoStack.length)return;
  const prev=undoStack.at(-1);
  try{const updated=changeWorkspace(documentState,prev.state);undoStack.pop();redoStack.push({state,label:prev.label});
  documentState=updated;state=activeWorkspace(documentState);selected=null;persist();render();msg(prev.label+'：元に戻しました');}
  catch(e){msg(e.message,true);return;}
  $('undo').disabled?$('redo').focus():$('undo').focus();
}
function redo(){
  if(!redoStack.length)return;
  const next=redoStack.at(-1);
  try{const updated=changeWorkspace(documentState,next.state);redoStack.pop();undoStack.push({state,label:next.label});
  documentState=updated;state=activeWorkspace(documentState);selected=null;persist();render();msg(next.label+'：やり直しました');}
  catch(e){msg(e.message,true);return;}
  $('redo').disabled?$('undo').focus():$('redo').focus();
}
$('undo').onclick=undo;$('redo').onclick=redo;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(drag){const focus={planId:drag.planId,blockId:drag.ids[0]};clearDrag();render(focus);return;}
    if(selected&&!document.querySelector('dialog[open]')){const f={planId:selected.planId,blockId:selected.anchor};selected=null;render(f);}
  }
  const target=e.target;
  if(!e.ctrlKey&&!e.metaKey)return;
  if(target instanceof HTMLElement&&(target.matches('input,textarea,select,[contenteditable]')||document.querySelector('dialog[open]')))return;
  const key=e.key.toLowerCase();
  if(key==='z'){e.preventDefault();e.shiftKey?redo():undo();}
  else if(key==='y'){e.preventDefault();redo();}
});
function findPlan(id){return state.plans.find(p=>p.id===id);}
function findOffering(id){return state.offerings.find(o=>o.id===id);}
function findBlock(planId,id){return findPlan(planId)?.blocks.find(b=>b.id===id);}
function ownerName(id){return id===null?'未割当':state.teachers.find(t=>t.id===id)?.name??'';}
function shortName(o){return o.grade+'年'+(o.label.trim()||o.name);}
function fullName(o){return o.grade+'年 '+o.name;}
function axisExtent(plans=state.plans){
  // Keep lanes usable when every block is in the tray, without a load limit.
  let max=Math.max(12,Math.ceil(requirements(state).periods/state.teachers.length));
  for(const p of plans){const totals=summary(state,p.id);max=Math.max(max,Math.ceil((totals.assignedPeriods+totals.trayPeriods)/state.teachers.length));for(const v of totals.loads.values())max=Math.max(max,v);}
  // Also fit a single wide unassigned block without clipping.
  for(const p of plans)for(const b of p.blocks)if(b.teacherId===null)max=Math.max(max,findOffering(b.offeringId).periods);
  return Math.ceil(max/2)*2;
}
let extent=axisExtent(),printExtent=extent;
function syncPrintChoices(){
  const setId=documentState.selectedSetId,ids=state.plans.map(p=>p.id);
  let choice=printChoices.get(setId);
  if(!choice){choice={known:new Set(ids),checked:new Set(ids)};printChoices.set(setId,choice);}
  else{
    const all=[...choice.known].every(id=>choice.checked.has(id));
    const next=new Set(ids.filter(id=>choice.checked.has(id)||(!choice.known.has(id)&&all)));
    choice.known=new Set(ids);choice.checked=next;
  }
  printIds=choice.checked;
  printExtent=axisExtent(state.plans.filter(p=>printIds.has(p.id)));
  $('plans').classList.toggle('print-dense',printExtent>36);
  const print=$('print');print.textContent='印刷・PDF（'+printIds.size+'案）';
  print.disabled=!printIds.size;print.title=printIds.size?'印刷先でPDF保存も選べます。':'印刷する案にチェックを付けてください。';
  $('print-empty').hidden=!!printIds.size;
}
function togglePrintPlan(id,checked){
  if(checked)printIds.add(id);else printIds.delete(id);
  render({printPlanId:id});
}
function resize(){
  if(drag)return;
  const scroll=$('boards-scroll'), plans=$('plans');
  const available=Math.max(0,scroll.clientWidth-6);
  const unit=Math.max(36,Math.min(80,Math.floor((available-176)/extent)));
  const width=extent*unit;
  plans.style.setProperty('--unit',unit+'px');
  plans.style.setProperty('--axis-width',width+'px');
  plans.style.width=Math.max(available,width+176)+'px';
}
new ResizeObserver(resize).observe($('boards-scroll'));
function markWarnings(stats){
  const list=element('div','warnings');
  for(const r of stats.rows){
    const o=findOffering(r.id),prefix=shortName(o);
    if(r.required===null){list.append(element('span','warn-chip',prefix+'：組数未定'+(r.inventory?'（ブロック'+r.inventory+'組）':'')));continue;}
    if(r.excess>0)list.append(element('span','warn-chip surplus',prefix+'：必要'+r.required+'組・余分'+r.excess+'組（'+r.excess*r.periods+'コマ）'));
  }
  for(const w of stats.parallelWarnings||[])list.append(element('span','warn-chip parallel-warning',w.message));
  return list.children.length?list:null;
}
function makeRuler(scale=extent,printOnly=false){
  const row=element('div','ruler-row '+(printOnly?'print-ruler':'screen-ruler'));
  row.append(element('span','ruler-label','週コマ数'));
  const ruler=element('div','ruler');
  const step=scale<=30?2:scale<=60?4:Math.max(5,Math.ceil(scale/15/5)*5);
  for(let i=0;i<=scale;i+=step){
    const t=element('span','tick',String(i));t.style.left=i/scale*100+'%';ruler.append(t);
  }
  if(scale%step){const t=element('span','tick',String(scale));t.style.left='100%';ruler.append(t);}
  row.append(ruler);return row;
}
function makeBlock(p,b,stats){
  const o=findOffering(b.offeringId),r=stats.rows.find(r=>r.id===o.id);
  const active=selected?.planId===p.id&&selected.ids.has(b.id);
  const conflict=stats.parallelConflictIds?.has(b.id);
  const isExtra=r.excess>0;
  const e=button('',evt=>selectBlock(p.id,b.id,evt),'block grade-'+o.grade+(isExtra?' excess':'')+(active?' selected':'')+(b.parallelId?' parallel-marked':'')+(conflict?' parallel-conflict':''));
  e.draggable=true;e.dataset.blockId=b.id;e.dataset.planId=p.id;
  e.style.setProperty('--periods',o.periods);e.style.setProperty('--share',Math.min(100,o.periods/printExtent*100)+'%');
  const desc=fullName(o)+' '+o.periods+'コマ'+(isExtra?'（余分な組がある科目）':'')+(b.parallelId?'（'+parallelName(b.parallelId)+'・別々の先生'+(conflict?'・条件違反':'')+'）':'');
  e.title=desc+'｜'+ownerName(b.teacherId);
  e.setAttribute('aria-label',p.name+' '+ownerName(b.teacherId)+' '+desc);
  e.setAttribute('aria-pressed',active?'true':'false');
  // An actual fixed number of periods determines the size, not the text.
  if(b.parallelId){
    const mark=element('span','parallel-badge',parallelName(b.parallelId));mark.setAttribute('aria-hidden','true');e.append(mark);e.dataset.parallelId=b.parallelId;
  }
  e.append(element('span','block-label',shortName(o)));
  e.addEventListener('dragstart',evt=>{
    if(selected?.planId!==p.id||!selected.ids.has(b.id))selected={planId:p.id,ids:new Set([b.id]),anchor:b.id};
    const ids=visualBlocks(state,p.id).filter(x=>selected.ids.has(x.id)).map(x=>x.id);
    drag={planId:p.id,ids};
    if(evt.dataTransfer){evt.dataTransfer.effectAllowed='move';evt.dataTransfer.setData('text/plain',b.id);}
    $('plans').querySelectorAll('.block').forEach(tile=>{
      const on=tile.dataset.planId===p.id&&selected.ids.has(tile.dataset.blockId);
      tile.classList.toggle('selected',on);tile.setAttribute('aria-pressed',String(on));tile.classList.toggle('dragging',on);
    });
    msg(ids.length+'組・'+groupPeriods(p.id,ids)+'コマを移動中');
  });
  e.addEventListener('dragend',()=>{if(drag){clearDrag();render({planId:p.id,blockId:b.id});}else resize();});
  return e;
}
function makeZone(p,id,stats,isTray=false){
  const zone=element('div','drop-zone');zone.dataset.planId=p.id;zone.dataset.owner=id??'';
  zone.setAttribute('aria-label',p.name+' '+ownerName(id)+'のブロック');
  const blocks=p.blocks.filter(b=>b.teacherId===id);
  for(const b of blocks)zone.append(makeBlock(p,b,stats));
  if(isTray&&!blocks.length)zone.append(element('span','empty-tray','なし'));
  zone.addEventListener('dragover',evt=>{
    if(!drag||drag.planId!==p.id)return;
    evt.preventDefault();if(evt.dataTransfer)evt.dataTransfer.dropEffect='move';
    clearMarkers();
    const before=getBefore(zone,evt.clientX,evt.clientY);
    zone.classList.add('active');
    if(before)before.classList.add('insertion-before');else zone.classList.add('insertion-end');
    const sums=summary(state,p.id),deltas=new Map();
    for(const blockId of drag.ids){
      const b=findBlock(p.id,blockId);if(!b||b.teacherId===id)continue;
      const k=findOffering(b.offeringId).periods;
      deltas.set(b.teacherId,(deltas.get(b.teacherId)||0)-k);deltas.set(id,(deltas.get(id)||0)+k);
    }
    const info=[...deltas].filter(([,v])=>v).map(([owner,v])=>{
      const n=owner===null?sums.trayPeriods:sums.loads.get(owner);
      return ownerName(owner)+' '+n+'→'+(n+v);
    });
    $('message').textContent=drag.ids.length+'組・'+groupPeriods(p.id,drag.ids)+'コマ　'+info.join('　');
  });
  zone.addEventListener('dragleave',evt=>{
    if(!zone.contains(evt.relatedTarget)){zone.classList.remove('active','insertion-end');zone.querySelectorAll('.insertion-before').forEach(el=>el.classList.remove('insertion-before'));}
  });
  zone.addEventListener('drop',evt=>{
    if(!drag||drag.planId!==p.id)return;
    evt.preventDefault();
    const before=getBefore(zone,evt.clientX,evt.clientY)?.dataset.blockId??null;
    const current=drag;clearDrag();
    move(p.id,current.ids,id,before);
  });
  return zone;
}
function getBefore(zone,x,y){
  const tiles=[...zone.querySelectorAll(':scope > .block')].filter(e=>!drag?.ids.includes(e.dataset.blockId));
  for(const e of tiles){
    const r=e.getBoundingClientRect();
    if(y<r.top || (y<=r.bottom && x<r.left+r.width/2))return e;
  }
  return null;
}
function clearMarkers(){
  document.querySelectorAll('.drop-zone.active,.drop-zone.insertion-end,.block.insertion-before').forEach(e=>e.classList.remove('active','insertion-end','insertion-before'));
}
function clearDrag(){
  if(!drag)return;
  drag=null;clearMarkers();document.querySelectorAll('.block.dragging').forEach(e=>e.classList.remove('dragging'));
  msg('');
}
function groupPeriods(planId,ids){return ids.reduce((n,id)=>{const b=findBlock(planId,id);return n+(b?findOffering(b.offeringId).periods:0);},0);}
function move(planId,ids,owner,before=null){
  if(!ids.length)return;
  const label=ids.length+'組・'+groupPeriods(planId,ids)+'コマを'+ownerName(owner)+'へ移動';
  if(perform(()=>moveBlocks(state,planId,ids,owner,before),label,{planId,blockId:ids[0]}))return;
  render({planId,blockId:ids[0]});
}
function selectBlock(planId,blockId,evt){
  const same=selected?.planId===planId;
  const toggle=evt.ctrlKey||evt.metaKey;
  const shift=evt.shiftKey;
  let ids=same?new Set(selected.ids):new Set(),anchor=same?selected.anchor:blockId;
  if(shift&&same&&anchor){
    const order=visualBlocks(state,planId).map(b=>b.id),a=order.indexOf(anchor),b=order.indexOf(blockId);
    if(a>=0&&b>=0){if(!toggle)ids.clear();for(const id of order.slice(Math.min(a,b),Math.max(a,b)+1))ids.add(id);}
    else{ids=new Set([blockId]);anchor=blockId;}
  }else if(toggle&&same){
    if(ids.has(blockId)){ids.delete(blockId);if(anchor===blockId)anchor=[...ids].at(-1)??null;}
    else{ids.add(blockId);anchor=blockId;}
  }else{ids=new Set([blockId]);anchor=blockId;}
  selected=ids.size?{planId,ids,anchor}:null;
  render(evt.detail===0&&!shift&&!toggle&&selected?{selectionPlan:planId}:{planId,blockId});
}
function canAssign(p,ids,stats){
  const incoming=new Map();
  for(const id of ids){const b=findBlock(p.id,id);if(b?.teacherId===null)incoming.set(b.offeringId,(incoming.get(b.offeringId)||0)+1);}
  for(const [id,count] of incoming){const r=stats.rows.find(x=>x.id===id);if(r.required!==null&&r.assigned+count>r.required)return false;}
  return true;
}
function makeSelection(p,stats){
  if(selected?.planId!==p.id)return null;
  const ids=visualBlocks(state,p.id).filter(b=>selected.ids.has(b.id)).map(b=>b.id);
  if(!ids.length)return null;
  const group=ids.map(id=>findBlock(p.id,id)),single=group.length===1?group[0]:null;
  const strip=element('div','selection-strip');strip.dataset.selectionPlan=p.id;
  strip.append(element('p','',single?shortName(findOffering(single.offeringId))+' '+groupPeriods(p.id,ids)+'コマ →':ids.length+'組・'+groupPeriods(p.id,ids)+'コマを選択 →'));
  const allowed=canAssign(p,ids,stats);
  for(const t of state.teachers){
    const item=button(t.name+'へ',()=>move(p.id,ids,t.id));
    item.disabled=group.every(b=>b.teacherId===t.id)||!allowed;
    if(!allowed)item.title='必要な組数を超えるため移動できません。';
    strip.append(item);
  }
  const tray=button('未割当へ',()=>move(p.id,ids,null));tray.disabled=group.every(b=>b.teacherId===null);strip.append(tray);
  if(single){
    const r=stats.rows.find(r=>r.id===single.offeringId),o=findOffering(single.offeringId);
    if(r.excess>0&&!single.parallelId)strip.append(button('余分な組を削除',()=>{
      perform(()=>removeExcess(state,p.id,single.id),shortName(o)+'の余分なブロックを削除');focusPlanTool(p.id,0);
    },'danger'));
  }
  if(ids.length>=2){
    const action=button('同時授業に設定',()=>{
      if(perform(()=>createParallel(state,p.id,ids),'選択した'+ids.length+'組を同時授業に設定（全案共通）'))$('parallel-open').focus();
    },'parallel-action');
    action.disabled=group.some(b=>b.parallelId);
    action.title=action.disabled?'すでに指定した組は先に同時授業の設定を解除してください。':'同じ目印の組は別々の先生が担当。教科セット内の全案に適用します。';
    strip.append(action);
  }
  if(single?.parallelId)strip.append(button(parallelName(single.parallelId)+'を解除',()=>releaseParallel(single.parallelId)));
  strip.append(button('選択解除',()=>{selected=null;render({planId:p.id,blockId:ids[0]});}));
  return strip;
}
function focusPlanTool(id,index){
  $('plans').querySelector('[data-plan-card="'+id+'"] .plan-tools')?.children[index]?.focus();
}
function preparationLabel(value,aggregate=false){
  const e=element('span','preparation-count',(aggregate?'延べ必準備数':'必準備数')+' '+value);
  e.title=aggregate?'各先生の必準備数の合計':'同じ科目の複数組を1回として加算した週あたりの準備コマ数（'+value+'コマ）';
  return e;
}
function createPlan(p){
  const stats=summary(state,p.id),card=element('section','plan-card');
  stats.parallelWarnings=parallelWarnings(state,p.id);
  stats.parallelConflictIds=new Set(stats.parallelWarnings.flatMap(w=>w.blockIds));card.dataset.planCard=p.id;card.classList.toggle('print-included',printIds.has(p.id));
  card.setAttribute('aria-label',p.name);
  const header=element('div','plan-header'),title=element('div','plan-title'),tools=element('div','plan-tools');
  const choice=element('label','print-choice');
  const check=element('input');check.type='checkbox';check.dataset.printPlan=p.id;check.checked=printIds.has(p.id);
  check.setAttribute('aria-label',p.name+'を印刷対象にする');check.addEventListener('change',()=>togglePrintPlan(p.id,check.checked));
  choice.append(check,element('span','','印刷対象'));
  title.append(choice,element('h2','',p.name),element('span','assigned-total','担当 '+stats.assignedPeriods+'コマ'+(stats.trayPeriods?'　未割当 '+stats.trayPeriods+'コマ':'')),element('span','print-plan-set',selectedSet(documentState).name));
  const dup=button('複製',()=>{
    const i=state.plans.findIndex(x=>x.id===p.id);
    if(perform(()=>duplicatePlan(state,p.id),'案を複製しました'))focusPlanTool(state.plans[i+1].id,1);
  });
  const rename=button('名前変更',()=>openName(p.id));
  const del=button('削除',()=>{
    const i=state.plans.findIndex(x=>x.id===p.id);
    if(confirm('「'+p.name+'」を削除しますか？　ほかの案はそのままです。') && perform(()=>deletePlan(state,p.id),'案を削除しました'))
      focusPlanTool(state.plans[Math.min(i,state.plans.length-1)].id,0);
  },'danger');del.disabled=state.plans.length===1;
  const reset=button('全て未割当に',()=>{
    if(perform(()=>resetPlan(state,p.id),'「'+p.name+'」を未割当に戻し、学年・科目名順に整列しました'))focusPlanTool(p.id,0);
  },'reset-plan');reset.disabled=!canResetPlan(state,p.id);reset.title='全て未割当に戻し、学年・科目名順に整列';
  const proposal=button('均等案を提案',()=>openProposal(p.id),'proposal-open');
  tools.append(dup,rename,reset,del,proposal);header.append(title,tools);card.append(header);
  const warnings=markWarnings(stats);if(warnings)card.append(warnings);
  card.append(makeRuler(),makeRuler(printExtent,true));
  for(const t of state.teachers){
    const lane=element('div','lane'),label=element('div','teacher-label');
    const name=element('span','teacher-name',t.name);name.title=t.name;
    const total=element('span','teacher-total',String(stats.loads.get(t.id))),main=element('div','teacher-main'),metrics=element('div','teacher-metrics');
    total.append(element('small','','コマ'));main.append(name,total);
    metrics.append(element('span','kind-count',stats.kinds.get(t.id)+'種類'),preparationLabel(stats.preparations.get(t.id)));
    label.append(main,metrics);lane.append(label,makeZone(p,t.id,stats));card.append(lane);
  }
  const tray=element('div','tray');
  tray.append(element('span','tray-label','未割当'),makeZone(p,null,stats,true));card.append(tray);
  const selection=makeSelection(p,stats);if(selection)card.append(selection);
  return card;
}
function render(focus=null){
  if(proposalJob&&$('proposal-dialog').open&&!proposalFresh(proposalJob)){
    stopProposalWorker(proposalJob);proposalJob.result=null;
    $('proposal-results').replaceChildren();$('proposal-cancel').hidden=true;
    $('proposal-status').textContent='案の内容が変わりました。閉じてから再度提案してください。';updateProposalAdd();
  }
  const r=requirements(state),rp=$('required-periods');
  rp.replaceChildren(document.createTextNode(String(r.periods)),element('small','',' コマ'));
  $('requirements-label').textContent=r.unknown?'判明している授業':'必要な授業';
  $('required-groups').textContent=r.groups+'組'+(r.unknown?'・'+r.unknown+'科目未定':'');
  $('sample-badge').hidden=JSON.stringify(state)!==SAMPLE;
  $('parallel-open').textContent='同時授業'+(parallelGroups(state).length?'（'+parallelGroups(state).length+'）':'');
  if($('parallel-dialog').open)renderParallelList();
  const setSelect=$('set-select');
  setSelect.replaceChildren(...documentState.sets.map(s=>{const opt=element('option','',s.name);opt.value=s.id;return opt;}));
  setSelect.value=documentState.selectedSetId;
  $('print-set-name').textContent=selectedSet(documentState).name;
  $('undo').disabled=!undoStack.length;$('redo').disabled=!redoStack.length;
  $('undo').title=undoStack.length?undoStack.at(-1).label:'';
  $('redo').title=redoStack.length?redoStack.at(-1).label:'';
  extent=axisExtent();syncPrintChoices();
  const left=$('boards-scroll').scrollLeft;
  $('plans').replaceChildren(...state.plans.map(createPlan));
  resize();$('boards-scroll').scrollLeft=left;
  saveStatus();
  if(focus?.printPlanId){$('plans').querySelector('[data-print-plan="'+focus.printPlanId+'"]')?.focus({preventScroll:true});}
  else if(focus?.selectionPlan){
    $('plans').querySelector('[data-selection-plan="'+focus.selectionPlan+'"] button:not(:disabled)')?.focus();
  }else if(focus?.blockId&&focus.planId){
    $('plans').querySelector('[data-plan-id="'+focus.planId+'"][data-block-id="'+focus.blockId+'"]')?.focus({preventScroll:true});
  }
}

// Shared conditions are edited without changing any teacher or lane order.
function renderParallelList(){
  const list=$('parallel-list');list.replaceChildren();
  if(!parallelGroups(state).length){list.append(element('p','parallel-empty','同時授業の設定はありません。'));return;}
  for(const g of parallelGroups(state)){
    const row=element('div','parallel-list-row'),label=element('strong','parallel-badge',parallelName(g.id)),details=element('div','parallel-members');
    const total=g.members.reduce((n,m)=>n+m.count,0);
    details.append(element('strong','',total+'組'),element('p','',g.members.map(m=>fullName(findOffering(m.offeringId))+' ×'+m.count+'組').join(' ／ ')));
    if(total>state.teachers.length)details.append(element('p','parallel-impossible','先生が'+state.teachers.length+'人なので、別々の担当ができません。'));
    const del=button('解除',()=>releaseParallel(g.id),'danger');del.setAttribute('aria-label',parallelName(g.id)+'を解除');
    row.append(label,details,del);list.append(row);
  }
}
function releaseParallel(id){
  if(!confirm(parallelName(id)+'の設定を、この教科セットの全案から解除しますか？　担当の配置はそのままです。'))return;
  try{change(removeParallel(state,id),parallelName(id)+'を解除しました。');if($('parallel-dialog').open)$('parallel-dialog').querySelector('[data-close]').focus();else $('parallel-open').focus();}
  catch(e){if($('parallel-dialog').open)$('parallel-error').textContent=e.message;else msg(e.message,true);}
}
$('parallel-open').onclick=()=>{$('parallel-error').textContent='';renderParallelList();$('parallel-dialog').showModal();};

// Proposal results are transient. A changed workspace or closed modal invalidates the job.
let proposalJob=null;
function stopProposalWorker(job){
  if(job?.worker){job.worker.terminate();job.worker=null;}
}
function proposalFresh(job){
  return proposalJob===job&&$('proposal-dialog').open&&state===job.source&&documentState.selectedSetId===job.setId;
}
function selectionCount(){
  return $('proposal-results').querySelectorAll('input:checked').length;
}
function updateProposalAdd(){
  const n=selectionCount();
  $('proposal-add').disabled=!n;
  $('proposal-add').textContent=n?'選んだ'+n+'案を追加':'選んだ案を追加';
}
function renderProposals(job,result){
  if(!proposalFresh(job))return;
  job.result=result;stopProposalWorker(job);
  $('proposal-cancel').hidden=true;
  const list=$('proposal-results');list.replaceChildren();
  const s=job.source,offers=job.problem.offerings.map(o=>s.offerings.find(x=>x.id===o.id));
  const scale=Math.max(1,...result.candidates.flatMap(c=>c.loads));
  $('proposal-status').textContent=!result.candidates.length
    ?result.complete?'同時授業の条件を満たす組み合わせはありません。':'有効な候補が見つかりませんでした。探索未完了のため、条件が不可能かどうかは未確定です。'
    :result.complete?'最良の候補 '+result.candidates.length+'案'+(result.optimalCount>result.candidates.length?'（同じ条件で '+result.optimalCount+'通り）':'')+'。必要な案を選んでください。'
    :'探索を終了しました。見つかった候補 '+result.candidates.length+'案です。最良とは限りません。';
  result.candidates.forEach((candidate,i)=>{
    const card=element('section','proposal-card'),head=element('div','proposal-card-head');
    const check=element('input');check.type='checkbox';check.value=String(i);
    const label=element('label','proposal-choice');
    label.append(check,element('strong','','候補 '+(i+1)));head.append(label);
    check.addEventListener('change',()=>{card.classList.toggle('proposal-chosen',check.checked);updateProposalAdd();});
    head.append(element('span','proposal-metric','コマ差 '+candidate.score[0]),element('span','proposal-metric','延べ '+candidate.kinds.reduce((n,x)=>n+x,0)+'種類'));
    const totalPrep=preparationLabel(candidate.preparations.reduce((n,x)=>n+x,0),true);totalPrep.classList.add('proposal-metric');head.append(totalPrep);
    if(job.problem.assigned)head.append(element('span','proposal-move','今の担当から '+candidate.moved+'組変更'));
    card.append(head);
    candidate.matrix.forEach((row,t)=>{
      const lane=element('div','proposal-lane'),teacher=element('div','proposal-teacher');
      const name=element('span','proposal-name',s.teachers[t].name);name.title=s.teachers[t].name;
      const main=element('div','proposal-teacher-main'),metrics=element('div','proposal-teacher-metrics');
      main.append(name,element('strong','',candidate.loads[t]+'コマ'));
      metrics.append(element('small','kind-count',candidate.kinds[t]+'種類'),preparationLabel(candidate.preparations[t]));
      teacher.append(main,metrics);
      const track=element('div','proposal-track');
      const ordered=sortOfferRows(offers);
      for(const o of ordered){
        const pieces=candidate.bucketMatrix?job.problem.buckets.flatMap((b,j)=>b.offeringId===o.id&&candidate.bucketMatrix[t][j]?[{groups:candidate.bucketMatrix[t][j],parallelId:b.parallelId}]:[]):[{groups:row[offers.indexOf(o)],parallelId:null}];
        for(const {groups,parallelId} of pieces){
          if(!groups)continue;
          // This is a read-only comparison bar; equal periods use equal widths across the candidates.
          const bar=element('span','proposal-unit grade-'+o.grade+(parallelId?' proposal-marked':''),shortName(o)+(groups>1?' ×'+groups:''));
          bar.style.flexBasis=(groups*o.periods/scale*100)+'%';
          if(parallelId){bar.prepend(element('span','proposal-badge',parallelName(parallelId)));bar.dataset.parallelId=parallelId;}
          bar.title=fullName(o)+' '+groups+'組・'+groups*o.periods+'コマ'+(parallelId?'（'+parallelName(parallelId)+'）':'');
          bar.setAttribute('aria-label',bar.title);track.append(bar);
        }
      }
      lane.append(teacher,track);card.append(lane);
    });
    list.append(card);
  });
  updateProposalAdd();
}
function openProposal(planId){
  $('proposal-dialog').showModal();
  startProposal(planId,'types');
}
function startProposal(planId,mode){
  stopProposalWorker(proposalJob);
  const source=state,job={source,planId,mode,setId:documentState.selectedSetId,worker:null,result:null};
  proposalJob=job;
  $('proposal-source').textContent='「'+findPlan(planId).name+'」の全コマから探します。元の案は変えません。';
  $('proposal-mode-types').setAttribute('aria-pressed',String(mode==='types'));
  $('proposal-mode-prep').setAttribute('aria-pressed',String(mode==='prep'));
  $('proposal-policy').textContent=(parallelGroups(state).length?'同時授業は必ず別担当　｜　':'')+'① コマ数の差を最小に　② 担当する科目の種類を少なく'+(mode==='prep'?'　③ 必準備数の偏りも小さく':'');
  $('proposal-status').textContent='計算の準備中…';$('proposal-error').textContent='';
  $('proposal-results').replaceChildren();$('proposal-results').scrollTop=0;$('proposal-cancel').hidden=true;updateProposalAdd();
  try{
    job.problem=prepareProblem(source,planId);
    const worker=new Worker('./solver-worker.mjs?v=prep1',{type:'module'});job.worker=worker;
    $('proposal-cancel').hidden=false;$('proposal-status').textContent='科目ごとの組み合わせを計算中…';
    worker.onmessage=({data})=>{
      if(!proposalFresh(job)||job.worker!==worker)return;
      if(data.type==='progress')$('proposal-status').textContent=data.progress.stage+'中…（'+data.progress.nodes.toLocaleString('ja-JP')+'件確認）';
      else if(data.type==='result')renderProposals(job,data.result);
      else if(data.type==='error')proposalFailure(job,data.message);
    };
    worker.onerror=()=>{if(job.worker===worker)proposalFailure(job,'候補を計算できませんでした。ページを再読み込みしてお試しください。');};
    worker.postMessage({problem:job.problem,mode});
  }catch(e){proposalFailure(job,e.message||'候補を計算できませんでした。');}
}
function switchProposalMode(mode){
  const job=proposalJob;if(!job||job.mode===mode)return;
  if(!proposalFresh(job)){$('proposal-error').textContent='案の内容が変わりました。閉じてから再度提案してください。';return;}
  startProposal(job.planId,mode);
}
$('proposal-mode-types').onclick=()=>switchProposalMode('types');
$('proposal-mode-prep').onclick=()=>switchProposalMode('prep');
function proposalFailure(job,message){
  if(!proposalFresh(job))return;
  stopProposalWorker(job);$('proposal-cancel').hidden=true;$('proposal-status').textContent='';
  $('proposal-error').textContent=message;updateProposalAdd();
}
$('proposal-cancel').onclick=()=>{
  if(!proposalJob)return;
  stopProposalWorker(proposalJob);$('proposal-cancel').hidden=true;
  $('proposal-status').textContent='計算を中止しました。元の案はそのままです。';updateProposalAdd();
  $('proposal-dialog').querySelector('[data-close]').focus();
};
$('proposal-dialog').addEventListener('close',()=>{
  if($('proposal-dialog').open)return;
  const job=proposalJob;stopProposalWorker(job);proposalJob=null;
  if(job?.source===state)$('plans').querySelector('[data-plan-card="'+job.planId+'"] .proposal-open')?.focus();
});
$('proposal-add').onclick=()=>{
  const job=proposalJob;
  if(!proposalFresh(job)||!job.result){$('proposal-error').textContent='案の内容が変わりました。閉じてから再度提案してください。';return;}
  const chosen=[...$('proposal-results').querySelectorAll('input:checked')].map(e=>job.result.candidates[Number(e.value)]);
  if(!chosen.length)return;
  try{
    const n=addSuggestedPlans(state,job.planId,chosen.map(c=>c.matrix),job.problem.offerings.map(o=>o.id),job.problem.buckets?chosen.map(c=>c.bucketMatrix):null);
    const first=n.plans[state.plans.length].id;
    if(change(n,'提案から '+chosen.length+'案を追加しました')){
      $('proposal-dialog').close();$('plans').querySelector('[data-plan-card="'+first+'"] .proposal-open')?.focus();
    }
  }catch(e){$('proposal-error').textContent=e.message||'案を追加できませんでした。';}
};

// Compact shared-table editor. Changes are staged until the Save button.
function rawOffer(o){return {...o,periods:String(o.periods),groups:o.groups===null?'':String(o.groups),grade:String(o.grade)};}
function editorInput(value,attrs,onInput){
  const e=element('input');for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);
  e.value=value;e.addEventListener('input',()=>onInput(e.value));return e;
}
function rawNumber(s){return /^\d+$/.test(s)?Number(s):NaN;}
function parseOffer(d){
  const periods=rawNumber(d.periods),groups=d.groups===''?null:rawNumber(d.groups),grade=rawNumber(d.grade);
  if(!d.name.trim())throw new Error('科目名を入力してください。');
  if(!Number.isInteger(periods)||periods<1||periods>100)throw new Error('コマ/組は1〜100の整数で入力してください。');
  if(groups!==null&&(!Number.isInteger(groups)||groups<0||groups>200))throw new Error('組数は0〜200の整数、または空欄にしてください。');
  return {name:d.name.trim(),label:d.label.trim(),grade,periods,groups};
}
function offerSum(){
  let n=0,unk=0,invalid=false;
  offerDraft.forEach((d,i)=>{
    const row=$('offer-rows').children[i];if(!row)return;
    const p=rawNumber(d.periods),g=d.groups===''?null:rawNumber(d.groups);
    const valid=Number.isInteger(p)&&p>=1&&p<=100&&(g===null||(Number.isInteger(g)&&g>=0&&g<=200));
    row.classList.toggle('zero-row',g===0);row.classList.toggle('unknown-row',g===null);
    const out=row.querySelector('.row-total');
    if(!valid){invalid=true;out.textContent='—';}
    else if(g===null){unk++;out.textContent='未定';}
    else if(g===0){out.textContent='0 担当なし';}
    else{out.textContent=p*g;n+=p*g;}
  });
  $('edit-total').textContent=invalid?'—':String(n);
  $('edit-unknown').textContent=unk?'（'+unk+'科目未定）':'';
}
function updateOfferSort(){
  for(const key of ['name','grade']){
    const active=offerSort?.key===key,dir=active?offerSort.direction:null;
    const heading=$('sort-'+key),title=key==='name'?'科目名':'学年';
    $('sort-'+key+'-col').setAttribute('aria-sort',dir==='asc'?'ascending':dir==='desc'?'descending':'none');
    heading.querySelector('span').textContent=dir==='asc'?'▲':dir==='desc'?'▼':'↕';
    heading.setAttribute('aria-label',title+'で'+(dir==='asc'?'降順':'昇順')+'に並べ替え');
    heading.classList.toggle('sort-active',active);
  }
}
function clearOfferSort(){offerSort=null;updateOfferSort();}
function sortDraft(key){
  if(offerComposing||[...$('offer-rows').querySelectorAll('input[type=number]')].some(e=>e.validity.badInput)){
    $('offer-error').textContent='入力途中の文字や数値を確定してから並べ替えてください。';return;
  }
  // Read actual input values, including the final value after IME composition.
  const fields=['name','label','grade','periods','groups'];
  [...$('offer-rows').children].forEach((tr,i)=>{
    tr.querySelectorAll('input,select').forEach((input,j)=>{offerDraft[i][fields[j]]=input.value;});
  });
  const direction=offerSort?.key===key&&offerSort.direction==='asc'?'desc':'asc';
  offerDraft=sortOfferRows(offerDraft,key,direction);
  offerSort={key,direction};$('offer-error').textContent='';offerRows();updateOfferSort();
}
$('sort-name').onclick=()=>sortDraft('name');
$('sort-grade').onclick=()=>sortDraft('grade');
$('offer-rows').addEventListener('compositionstart',()=>{offerComposing=true;});
$('offer-rows').addEventListener('compositionend',()=>{offerComposing=false;});
function offerRows(focusIndex=-1){
  const body=$('offer-rows');body.replaceChildren();
  offerDraft.forEach((d,i)=>{
    const tr=element('tr');
    const input=(key,cls,attrs)=>{
      const td=element('td',cls),e=editorInput(d[key],attrs,value=>{d[key]=value;if(key==='name'&&offerSort)clearOfferSort();offerSum();});
      td.append(e);tr.append(td);return e;
    };
    input('name','name-col',{type:'text',maxlength:'80',required:'',placeholder:'科目名','aria-label':(i+1)+'行目 科目名'});
    input('label','label-col',{type:'text',maxlength:'30',placeholder:'略称','aria-label':(i+1)+'行目 略称'});
    const td=element('td','number-col'),sel=element('select');sel.setAttribute('aria-label',(i+1)+'行目 学年');
    for(let g=1;g<=3;g++){const opt=element('option','',g+'年');opt.value=String(g);sel.append(opt);}
    sel.value=d.grade;sel.addEventListener('change',()=>{d.grade=sel.value;if(offerSort)clearOfferSort();offerSum();});td.append(sel);tr.append(td);
    input('periods','number-col',{type:'number',inputmode:'numeric',min:'1',max:'100',step:'1',required:'','aria-label':(i+1)+'行目 コマ/組'});
    input('groups','number-col',{type:'number',inputmode:'numeric',min:'0',max:'200',step:'1',placeholder:'未定','aria-label':(i+1)+'行目 組数'});
    tr.append(element('td','row-total'));
    const del=element('td');
    const remove=button('削除',()=>{offerDraft.splice(i,1);clearOfferSort();offerRows(Math.min(i,offerDraft.length-1));},'row-remove danger');
    remove.setAttribute('aria-label',(d.name||i+1+'行目')+'を削除');del.append(remove);tr.append(del);body.append(tr);
  });
  offerSum();if(focusIndex>=0)body.children[focusIndex]?.querySelector('input')?.focus();
}
$('edit-offerings').onclick=()=>{
  offerDraft=state.offerings.map(rawOffer);offerOriginal=JSON.stringify(offerDraft);offerComposing=false;clearOfferSort();
  $('offer-error').textContent='';$('sheet-busy').textContent='';offerRows();$('offer-dialog').showModal();
};
$('add-offering').onclick=()=>{offerDraft.push({id:null,name:'',label:'',grade:'1',periods:'',groups:''});clearOfferSort();offerRows(offerDraft.length-1);};
$('blank-offerings').onclick=()=>{
  cancelSheetWork();offerDraft=[];clearOfferSort();offerRows();$('offer-error').textContent='表を空にしました。反映するまで現在の配置は変わりません。';
};
$('offer-form').addEventListener('submit',evt=>{
  evt.preventDefault();$('offer-error').textContent='';
  try{
    const parsed=offerDraft.map(d=>({id:d.id,...parseOffer(d)}));
    const preview=previewReplacement(state,parsed);
    if(preview.removed.length && !confirm(preview.removed.map(o=>o.name).join('、')+'を科目表から削除します。選択中の教科セットの全案で該当する'+preview.removedBlocks+'個のブロックも削除します。よろしいですか？'))return;
    const n=replaceOfferings(state,parsed);
    change(n,'科目表を変更しました');$('offer-dialog').close();
  }catch(e){$('offer-error').textContent=e.message;}
});
function cancelSheetWork(){
  importSerial++;if(workerCancel)workerCancel();workerCancel=null;
  $('open-sheet').disabled=false;$('sheet-busy').textContent='';
}
$('offer-dialog').addEventListener('close',()=>{cancelSheetWork();importDraft=null;});
$('blank-offerings').addEventListener('click',()=>{$('offer-error').classList.remove('error');});
$('open-sheet').onclick=()=>$('sheet-input').click();
function excelWorker(bytes){
  return new Promise((resolve,reject)=>{
    const worker=new Worker('./xlsx-worker.js');
    let done=false;
    const finish=(error,value)=>{
      if(done)return;done=true;clearTimeout(timer);worker.terminate();workerCancel=null;
      error?reject(new Error(error)):resolve(value);
    };
    const timer=setTimeout(()=>finish('Excelの読み込みに時間がかかりすぎました。科目表だけのファイルをお試しください。'),10000);
    workerCancel=()=>finish('読み込みをキャンセルしました。');
    worker.onmessage=e=>e.data.error?finish(e.data.error):finish(null,e.data.sheets);
    worker.onerror=()=>finish('Excelを読み込めませんでした。');
    worker.postMessage(bytes,[bytes]);
  });
}
$('sheet-input').addEventListener('change',async()=>{
  const file=$('sheet-input').files[0];$('sheet-input').value='';if(!file)return;
  cancelSheetWork();const serial=importSerial, setId=documentState.selectedSetId;
  $('open-sheet').disabled=true;$('sheet-busy').textContent='読み込み中…';$('offer-error').textContent='';
  try{
    if(file.size>MAX_TABLE_BYTES)throw new Error('ファイルが大きすぎます（4MB以内）。');
    const bytes=await file.arrayBuffer();
    if(serial!==importSerial||setId!==documentState.selectedSetId||!$('offer-dialog').open)return;
    let sheets;
    if(/\.csv$/i.test(file.name))sheets=[{name:'CSV',...parseTable(parseCSV(decodeCSV(new Uint8Array(bytes))))}];
    else if(/\.xlsx$/i.test(file.name))sheets=await excelWorker(bytes);
    else throw new Error('CSVまたは .xlsx ファイルを選んでください。');
    if(serial!==importSerial||setId!==documentState.selectedSetId||!$('offer-dialog').open)return;
    importDraft={setId,sheets};
    $('sheet-filename').textContent=file.name;
    const opts=sheets.map((sheet,i)=>{const o=element('option','',sheet.name+(sheet.error?'（取込不可）':''));o.value=String(i);return o;});
    $('sheet-select').replaceChildren(...opts);
    const entry=sheets.findIndex(s=>s.name==='入力用');$('sheet-select').value=String(entry>=0?entry:0);
    $('import-set-name').value=suggestedName(documentState,file.name.replace(/\.[^.]+$/,''));
    updateSheetPreview();$('sheet-dialog').showModal();
  }catch(e){if(serial===importSerial)$('offer-error').textContent=e.message;}
  finally{if(serial===importSerial){$('open-sheet').disabled=false;$('sheet-busy').textContent='';}}
});
function chosenSheet(){return importDraft?.sheets[Number($('sheet-select').value)];}
function updateSheetPreview(){
  const sheet=chosenSheet(),table=$('sheet-preview');
  table.replaceChildren();$('sheet-current-name').textContent='現在の「'+selectedSet(documentState).name+'」';
  $('sheet-create').disabled=true;$('sheet-replace').disabled=true;
  if(!sheet||sheet.error){$('sheet-summary').textContent='読み込めません';$('sheet-warning').textContent=sheet?.error??'シートを選んでください。';$('sheet-delta').textContent='科目表を確認してください。';return;}
  const rows=sheet.rows;for(const r of rows){const tr=element('tr');for(const v of [r.name,r.grade+'年',r.periods,r.groups===null?'未定':r.groups===0?'0（担当なし）':r.groups,r.label??''])tr.append(element('td','',String(v)));table.append(tr);}
  const groups=rows.reduce((n,r)=>n+(r.groups??0),0),periods=rows.reduce((n,r)=>n+r.periods*(r.groups??0),0),unknown=rows.filter(r=>r.groups===null).length;
  $('sheet-summary').textContent=rows.length+'科目・'+groups+'組・'+periods+'コマ'+(unknown?'（未定'+unknown+'科目）':'');
  $('sheet-create').disabled=false;
  let warning=(sheet.warnings||[]).join('\n');
  try{
    const matches=matchRows(state.offerings,rows),prev=previewReplacement(state,matches);
    $('sheet-delta').textContent='配置維持 '+prev.retained+'科目・追加 '+prev.added+'科目・削除 '+prev.removed.length+'科目'+(prev.removedBlocks?'（'+prev.removedBlocks+'ブロック）':'');
    $('sheet-replace').disabled=false;
  }catch(e){$('sheet-delta').textContent=e.message;}
  $('sheet-warning').textContent=warning;
}
$('sheet-select').onchange=updateSheetPreview;
function checkImportedTarget(){
  if(!importDraft||importDraft.setId!==documentState.selectedSetId||!$('offer-dialog').open)throw new Error('読み込み先が変わりました。もう一度読み込んでください。');
  const s=chosenSheet();if(!s||s.error)throw new Error('有効な科目表を選んでください。');return s.rows;
}
$('sheet-create').onclick=()=>{
  try{
    const rows=checkImportedTarget();
    if(JSON.stringify(offerDraft)!==offerOriginal&&!confirm('現在の科目表の編集中の変更は反映せず、新しい教科セットを作りますか？'))return;
    const nextWorkspace=replaceOfferings(emptyWorkspace(),matchRows([],rows));
    const next=createSet(documentState,$('import-set-name').value,nextWorkspace);
    $('sheet-dialog').close();$('offer-dialog').close();changeDocument(next,'新しい教科セットを作りました');
  }catch(e){$('sheet-warning').textContent=e.message;}
};
$('sheet-replace').onclick=()=>{
  try{
    const rows=checkImportedTarget();
    if(JSON.stringify(offerDraft)!==offerOriginal&&!confirm('編集中の科目表を読み込んだ内容で置き換えますか？　まだ配置には反映しません。'))return;
    offerDraft=matchRows(state.offerings,rows).map(rawOffer);clearOfferSort();
    $('sheet-dialog').close();offerRows();$('offer-error').textContent='読み込んだ表を確認し、「変更を反映」で配置に反映します。';
  }catch(e){$('sheet-warning').textContent=e.message;}
};
function teacherRows(focusIndex=-1){
  const target=$('teacher-rows');target.replaceChildren();
  teacherDraft.forEach((d,i)=>{
    const row=element('div','teacher-edit-row');
    row.append(editorInput(d.name,{type:'text',maxlength:'80',required:'','aria-label':(i+1)+'人目の先生'},v=>d.name=v));
    const del=button('削除',()=>{teacherDraft.splice(i,1);teacherRows(Math.min(i,teacherDraft.length-1));},'danger');
    del.disabled=teacherDraft.length===1;del.setAttribute('aria-label',(d.name||i+1+'人目')+'を削除');row.append(del);target.append(row);
  });
  if(focusIndex>=0)target.children[focusIndex]?.querySelector('input')?.focus();
}
$('edit-teachers').onclick=()=>{teacherDraft=state.teachers.map(t=>({...t}));$('teacher-error').textContent='';teacherRows();$('teacher-dialog').showModal();};
$('add-teacher').onclick=()=>{teacherDraft.push({id:null,name:''});teacherRows(teacherDraft.length-1);};
$('teacher-form').addEventListener('submit',evt=>{
  evt.preventDefault();$('teacher-error').textContent='';
  try{
    if(!teacherDraft.length||teacherDraft.some(t=>!t.name.trim()))throw new Error('先生の名前を入力してください。');
    const removed=state.teachers.filter(t=>!teacherDraft.some(d=>d.id===t.id));
    const num=state.plans.reduce((n,p)=>n+p.blocks.filter(b=>removed.some(t=>t.id===b.teacherId)).length,0);
    if(removed.length && !confirm(removed.map(t=>t.name).join('、')+'を削除します。各案の該当ブロック'+num+'個を未割当に戻します。よろしいですか？'))return;
    let n=state;
    for(const d of teacherDraft){if(d.id===null)n=addTeacher(n,d.name);else n=renameTeacher(n,d.id,d.name);}
    for(const t of removed)n=removeTeacher(n,t.id);
    change(n,'先生の一覧を変更しました');$('teacher-dialog').close();
  }catch(e){$('teacher-error').textContent=e.message;}
});
function openName(id){renameId=id;$('plan-name').value=findPlan(id).name;$('name-error').textContent='';$('name-dialog').showModal();$('plan-name').select();}
$('name-form').addEventListener('submit',e=>{
  e.preventDefault();try{
    const n=renamePlan(state,renameId,$('plan-name').value);
    change(n,'案の名前を変更しました');$('name-dialog').close();focusPlanTool(renameId,1);
  }catch(err){$('name-error').textContent=err.message;}
});
document.querySelectorAll('[data-close]').forEach(e=>e.onclick=()=>$(e.dataset.close).close());

$('set-select').onchange=()=>{
  try{changeDocument(selectSet(documentState,$('set-select').value),'教科セットを切り替えました');}
  catch(e){msg(e.message,true);render();}
};
$('manage-sets').onclick=()=>{
  const current=selectedSet(documentState);
  $('set-info').textContent=documentState.sets.length+'セット／選択中 '+current.name+'（'+current.workspace.plans.length+'案）';
  $('set-name').value=current.name;$('new-set-name').value=suggestedName(documentState,'教科セット');
  $('delete-set').disabled=documentState.sets.length===1;$('set-error').textContent='';$('set-dialog').showModal();
};
$('rename-set').onclick=()=>{
  try{const next=renameSet(documentState,documentState.selectedSetId,$('set-name').value);
    $('set-dialog').close();changeDocument(next,'セットの名前を変更しました');}
  catch(e){$('set-error').textContent=e.message;}
};
$('add-set').onclick=()=>{
  try{const next=createSet(documentState,$('new-set-name').value,emptyWorkspace());$('set-dialog').close();changeDocument(next,'新しい教科セットを作りました');}
  catch(e){$('set-error').textContent=e.message;}
};
$('delete-set').onclick=()=>{
  try{
    const current=selectedSet(documentState);
    if(!confirm('「'+current.name+'」（'+current.workspace.plans.length+'案）を教科セットごと削除しますか？　この操作は元に戻せません。必要なら先に全体をファイルに保存してください。'))return;
    const next=deleteSet(documentState,current.id);histories.delete(current.id);printChoices.delete(current.id);
    $('set-dialog').close();changeDocument(next,'教科セットを削除しました');
  }catch(e){$('set-error').textContent=e.message;}
};

$('save-file').onclick=()=>{
  try{
    const blob=new Blob([toBackup(documentState)],{type:'application/json'}),url=URL.createObjectURL(blob),a=element('a');
    const d=new Date(),stamp=d.getFullYear()+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0')+'_'+String(d.getHours()).padStart(2,'0')+String(d.getMinutes()).padStart(2,'0')+String(d.getSeconds()).padStart(2,'0');
    a.href=url;a.download='KomaNarabe_全体_'+stamp+'.json';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);msg('全教科セットのファイル保存を開始しました');
  }catch(e){msg(e.message,true);}
};
$('open-file').onclick=()=>$('file-input').click();
$('file-input').addEventListener('change',async()=>{
  const file=$('file-input').files[0];$('file-input').value='';if(!file)return;
  try{
    if(file.size>MAX_BACKUP_BYTES)throw new Error('ファイルが大きすぎます。');
    const next=loadBackup(await file.text());
    if(next.kind==='legacy'){
      legacyDraft={workspace:next.workspace,target:documentState.selectedSetId};
      $('legacy-name').value=suggestedName(documentState,file.name.replace(/\.json$/i,''));
      $('legacy-target').textContent='置き換え先：「'+selectedSet(documentState).name+'」の科目・先生・案をすべて復元します。';
      $('legacy-error').textContent='';$('legacy-dialog').showModal();return;
    }
    let expected=null,available=true;
    try{expected=localStorage.getItem(KEY);}catch{available=false;}
    const conflict=available&&expected!==stored;
    const prompt='現在の'+documentState.sets.length+'セットを、ファイル内の'+next.document.sets.length+'セットで全て置き換えますか？　必要なら先に現在の全体データを保存してください。'+(conflict?' 別のタブで更新された保存データも置き換えます。':'');
    if(!confirm(prompt))return;
    documentState=next.document;histories.clear();printChoices.clear();syncSet();clearDrag();
    if(available)persist(true,expected);else{savePaused=true;saveProblem='自動保存を利用できません。全体をファイルに保存してください。';}
    render();msg('全体データを読み込みました');
  }catch(e){msg('読み込めませんでした。'+(e.message||''),true);}
});
$('legacy-new').onclick=()=>{
  try{if(!legacyDraft||legacyDraft.target!==documentState.selectedSetId)throw new Error('読み込み先を選び直してください。');
    const next=restoreLegacy(documentState,legacyDraft.workspace,'new',$('legacy-name').value);$('legacy-dialog').close();changeDocument(next,'旧版データを新しいセットとして追加しました');}
  catch(e){$('legacy-error').textContent=e.message;}
};
$('legacy-replace').onclick=()=>{
  try{if(!legacyDraft||legacyDraft.target!==documentState.selectedSetId)throw new Error('読み込み先を選び直してください。');
    if(!confirm('「'+selectedSet(documentState).name+'」の先生・科目・案をすべて旧版データで置き換えますか？　必要なら先に全体を保存してください。'))return;
    const next=restoreLegacy(documentState,legacyDraft.workspace,'replace');histories.delete(documentState.selectedSetId);printChoices.delete(documentState.selectedSetId);$('legacy-dialog').close();changeDocument(next,'旧版データでセットを置き換えました');}
  catch(e){$('legacy-error').textContent=e.message;}
};
$('legacy-dialog').addEventListener('close',()=>{legacyDraft=null;});
$('reset').onclick=()=>{
  if(!confirm('このアプリの全'+documentState.sets.length+'教科セットの保存データを消し、お試しデータに戻しますか？　この操作は元に戻せません。'))return;
  try{localStorage.removeItem(KEY);stored=null;savePaused=false;saveProblem='';}
  catch{msg('保存データを消せませんでした。ブラウザの設定を確認してください。',true);return;}
  documentState=newDocument();histories.clear();printChoices.clear();syncSet();document.querySelector('.more-menu').open=false;render();msg('お試しデータに戻しました');
};
function applyPrintOrientation(){
  const orientation=$('print-orientation').value==='portrait'?'portrait':'landscape';
  document.documentElement.dataset.printOrientation=orientation;
  $('print-page-size').textContent='@page { size: A4 '+orientation+'; margin: 12mm; }';
}
$('print-orientation').addEventListener('change',applyPrintOrientation);
applyPrintOrientation();
$('print').onclick=()=>{if(printIds.size){applyPrintOrientation();window.print();}};
// Migrate only after full validation; a failed setItem leaves the v1 bytes intact.
if(migrated)persist();
render();
