import {seed,summary,requirements,moveBlock,duplicatePlan,editOffering,addOffering,
  deleteOffering,removeExcess,addTeacher,removeTeacher,renameTeacher,renamePlan,
  deletePlan,toJSON,fromJSON} from './logic.mjs';

const $=id=>document.getElementById(id);
const KEY='KomaNarabe_v1_workspace';
const SAMPLE=JSON.stringify(seed());
const MAX_UNDO=40;
let state=seed(), stored=null, savePaused=false, saveProblem='', selected=null, drag=null;
let undoStack=[],redoStack=[],offerDraft=[],teacherDraft=[],renameId=null;
let noticeTimer=0;

try {
  stored=localStorage.getItem(KEY);
  if(stored!==null) {
    try{state=fromJSON(stored);}
    catch{savePaused=true;saveProblem='保存データを読み込めません。ファイル保存または初期化をしてください。';}
  }
}catch{savePaused=true;saveProblem='自動保存を利用できません。ファイルに保存してください。';}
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
    const raw=toJSON(state);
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
  undoStack.push({state,label});if(undoStack.length>MAX_UNDO)undoStack.shift();
  state=next;redoStack=[];selected=null;
  persist();render(focus);msg(label);
  return true;
}
function perform(fn,label,focus=null){
  try{return change(fn(),label,focus);}catch(e){msg(e.message||'操作できませんでした。',true);return false;}
}
function undo(){
  if(!undoStack.length)return;
  const prev=undoStack.pop();redoStack.push({state,label:prev.label});
  state=prev.state;selected=null;persist();render();msg(prev.label+'：元に戻しました');
  $('undo').disabled?$('redo').focus():$('undo').focus();
}
function redo(){
  if(!redoStack.length)return;
  const next=redoStack.pop();undoStack.push({state,label:next.label});state=next.state;selected=null;
  persist();render();msg(next.label+'：やり直しました');
  $('redo').disabled?$('undo').focus():$('redo').focus();
}
$('undo').onclick=undo;$('redo').onclick=redo;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(drag){clearDrag();return;}
    if(selected&&!document.querySelector('dialog[open]')){const f=selected;selected=null;render(f);}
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
function axisExtent(){
  let max=2;
  for(const p of state.plans)for(const v of summary(state,p.id).loads.values())max=Math.max(max,v);
  // Also fit a single wide unassigned block without clipping.
  for(const p of state.plans)for(const b of p.blocks)if(b.teacherId===null)max=Math.max(max,findOffering(b.offeringId).periods);
  return Math.ceil(max/2)*2;
}
let extent=axisExtent();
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
function markWarnings(p,stats){
  const list=element('div','warnings');
  for(const r of stats.rows){
    const o=findOffering(r.id),prefix=shortName(o);
    if(r.required===null){list.append(element('span','warn-chip',prefix+'：組数未定'+(r.inventory?'（ブロック'+r.inventory+'組）':'')));continue;}
    if(r.excess>0)list.append(element('span','warn-chip surplus',prefix+'：必要'+r.required+'組・余分'+r.excess+'組（'+r.excess*r.periods+'コマ）'));
    if(r.missing>0)list.append(element('span','warn-chip',prefix+'：あと'+r.missing+'組（'+r.missing*r.periods+'コマ）'));
  }
  return list.children.length?list:null;
}
function makeRuler(){
  const row=element('div','ruler-row');
  row.append(element('span','ruler-label','週コマ数'));
  const ruler=element('div','ruler');
  const step=extent<=30?2:extent<=60?4:Math.max(5,Math.ceil(extent/15/5)*5);
  for(let i=0;i<=extent;i+=step){
    const t=element('span','tick',String(i));t.style.left=i/extent*100+'%';ruler.append(t);
  }
  if(extent%step){const t=element('span','tick',String(extent));t.style.left='100%';ruler.append(t);}
  row.append(ruler);return row;
}
function makeBlock(p,b,stats){
  const o=findOffering(b.offeringId),r=stats.rows.find(r=>r.id===o.id);
  const active=selected?.planId===p.id&&selected?.blockId===b.id;
  const isExtra=r.excess>0;
  const e=button('',evt=>selectBlock(p.id,b.id,evt.detail===0),'block grade-'+o.grade+(isExtra?' excess':'')+(active?' selected':''));
  e.draggable=true;e.dataset.blockId=b.id;e.dataset.planId=p.id;
  e.style.setProperty('--periods',o.periods);e.style.setProperty('--share',Math.min(100,o.periods/extent*100)+'%');
  const desc=fullName(o)+' '+o.periods+'コマ'+(isExtra?'（余分な組がある科目）':'');
  e.title=desc+'｜'+ownerName(b.teacherId);
  e.setAttribute('aria-label',p.name+' '+ownerName(b.teacherId)+' '+desc);
  e.setAttribute('aria-pressed',active?'true':'false');
  // An actual fixed number of periods determines the size, not the text.
  e.append(element('span','block-label',shortName(o)));
  e.addEventListener('dragstart',evt=>{
    drag={planId:p.id,blockId:b.id,owner:b.teacherId,periods:o.periods};
    if(evt.dataTransfer){evt.dataTransfer.effectAllowed='move';evt.dataTransfer.setData('text/plain',b.id);}
    e.classList.add('dragging');msg(desc+'を移動中');
  });
  e.addEventListener('dragend',()=>{clearDrag();resize();});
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
    const from=drag.owner,to=id;
    if(from!==to){
      const sums=summary(state,p.id),fromN=from===null?sums.trayPeriods:sums.loads.get(from),toN=to===null?sums.trayPeriods:sums.loads.get(to);
      $('message').textContent=ownerName(from)+' '+fromN+'→'+(fromN-drag.periods)+'　'+ownerName(to)+' '+toN+'→'+(toN+drag.periods)+' コマ';
    }
  });
  zone.addEventListener('dragleave',evt=>{
    if(!zone.contains(evt.relatedTarget)){zone.classList.remove('active','insertion-end');zone.querySelectorAll('.insertion-before').forEach(el=>el.classList.remove('insertion-before'));}
  });
  zone.addEventListener('drop',evt=>{
    if(!drag||drag.planId!==p.id)return;
    evt.preventDefault();
    const before=getBefore(zone,evt.clientX,evt.clientY)?.dataset.blockId??null;
    const current=drag;clearDrag();
    move(p.id,current.blockId,id,before);
  });
  return zone;
}
function getBefore(zone,x,y){
  const tiles=[...zone.querySelectorAll(':scope > .block')].filter(e=>e.dataset.blockId!==drag?.blockId);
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
function move(planId,blockId,owner,before=null){
  const b=findBlock(planId,blockId);if(!b)return;
  const o=findOffering(b.offeringId);
  if(perform(()=>moveBlock(state,planId,blockId,owner,before),shortName(o)+'を'+ownerName(owner)+'へ移動',{planId,blockId}))return;
  resize();
}
function selectBlock(planId,blockId,keyboard=false){
  const focus={planId,blockId};
  if(selected?.planId===planId&&selected.blockId===blockId){selected=null;render(focus);return;}
  selected=focus;render(keyboard?{selectionPlan:planId}:focus);
}
function makeSelection(p,stats){
  if(selected?.planId!==p.id)return null;
  const b=findBlock(p.id,selected.blockId);if(!b)return null;
  const o=findOffering(b.offeringId),r=stats.rows.find(r=>r.id===o.id),strip=element('div','selection-strip');
  strip.dataset.selectionPlan=p.id;
  strip.append(element('p','',shortName(o)+' '+o.periods+'コマ →'));
  for(const t of state.teachers){
    const item=button(t.name+'へ',()=>move(p.id,b.id,t.id));
    item.disabled=b.teacherId===t.id || (b.teacherId===null&&r.required!==null&&r.assigned>=r.required);
    strip.append(item);
  }
  const tray=button('未割当へ',()=>move(p.id,b.id,null));tray.disabled=b.teacherId===null;strip.append(tray);
  if(r.excess>0)strip.append(button('余分な組を削除',()=>{
    perform(()=>removeExcess(state,p.id,b.id),shortName(o)+'の余分なブロックを削除');
    const head=$('plans').querySelector('[data-plan-card="'+p.id+'"] .plan-tools button');
    head?.focus();
  },'danger'));
  strip.append(button('選択解除',()=>{selected=null;render({planId:p.id,blockId:b.id});}));
  return strip;
}
function focusPlanTool(id,index){
  $('plans').querySelector('[data-plan-card="'+id+'"] .plan-tools')?.children[index]?.focus();
}
function createPlan(p){
  const stats=summary(state,p.id),card=element('section','plan-card');card.dataset.planCard=p.id;
  card.setAttribute('aria-label',p.name);
  const header=element('div','plan-header'),title=element('div','plan-title'),tools=element('div','plan-tools');
  title.append(element('h2','',p.name),element('span','assigned-total','担当 '+stats.assignedPeriods+'コマ'+(stats.trayPeriods?'　未割当 '+stats.trayPeriods+'コマ':'')));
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
  tools.append(dup,rename,del);header.append(title,tools);card.append(header);
  const warnings=markWarnings(p,stats);if(warnings)card.append(warnings);
  card.append(makeRuler());
  for(const t of state.teachers){
    const lane=element('div','lane'),label=element('div','teacher-label');
    const name=element('span','teacher-name',t.name);name.title=t.name;
    const total=element('span','teacher-total',String(stats.loads.get(t.id)));
    total.append(element('small','','コマ'));label.append(name,total);lane.append(label,makeZone(p,t.id,stats));card.append(lane);
  }
  const tray=element('div','tray');
  tray.append(element('span','tray-label','未割当'),makeZone(p,null,stats,true));card.append(tray);
  const selection=makeSelection(p,stats);if(selection)card.append(selection);
  return card;
}
function render(focus=null){
  const r=requirements(state),rp=$('required-periods');
  rp.replaceChildren(document.createTextNode(String(r.periods)),element('small','',' コマ'));
  $('requirements-label').textContent=r.unknown?'判明している授業':'必要な授業';
  $('required-groups').textContent=r.groups+'組'+(r.unknown?'・'+r.unknown+'科目未定':'');
  $('sample-badge').hidden=JSON.stringify(state)!==SAMPLE;
  $('undo').disabled=!undoStack.length;$('redo').disabled=!redoStack.length;
  $('undo').title=undoStack.length?undoStack.at(-1).label:'';
  $('redo').title=redoStack.length?redoStack.at(-1).label:'';
  extent=axisExtent();
  const left=$('boards-scroll').scrollLeft;
  $('plans').replaceChildren(...state.plans.map(createPlan));
  resize();$('boards-scroll').scrollLeft=left;
  saveStatus();
  if(focus?.selectionPlan){
    $('plans').querySelector('[data-selection-plan="'+focus.selectionPlan+'"] button:not(:disabled)')?.focus();
  }else if(focus?.blockId&&focus.planId){
    $('plans').querySelector('[data-plan-id="'+focus.planId+'"][data-block-id="'+focus.blockId+'"]')?.focus({preventScroll:true});
  }
}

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
function offerRows(focusIndex=-1){
  const body=$('offer-rows');body.replaceChildren();
  offerDraft.forEach((d,i)=>{
    const tr=element('tr');
    const input=(key,cls,attrs)=>{
      const td=element('td',cls),e=editorInput(d[key],attrs,value=>{d[key]=value;offerSum();});
      td.append(e);tr.append(td);return e;
    };
    input('name','name-col',{type:'text',maxlength:'80',required:'',placeholder:'科目名','aria-label':(i+1)+'行目 科目名'});
    input('label','label-col',{type:'text',maxlength:'30',placeholder:'略称','aria-label':(i+1)+'行目 略称'});
    const td=element('td','number-col'),sel=element('select');sel.setAttribute('aria-label',(i+1)+'行目 学年');
    for(let g=1;g<=3;g++){const opt=element('option','',g+'年');opt.value=String(g);sel.append(opt);}
    sel.value=d.grade;sel.addEventListener('change',()=>{d.grade=sel.value;offerSum();});td.append(sel);tr.append(td);
    input('periods','number-col',{type:'number',inputmode:'numeric',min:'1',max:'100',step:'1',required:'','aria-label':(i+1)+'行目 コマ/組'});
    input('groups','number-col',{type:'number',inputmode:'numeric',min:'0',max:'200',step:'1',placeholder:'未定','aria-label':(i+1)+'行目 組数'});
    tr.append(element('td','row-total'));
    const del=element('td');
    const remove=button('削除',()=>{offerDraft.splice(i,1);offerRows(Math.min(i,offerDraft.length-1));},'row-remove danger');
    remove.setAttribute('aria-label',(d.name||i+1+'行目')+'を削除');del.append(remove);tr.append(del);body.append(tr);
  });
  offerSum();if(focusIndex>=0)body.children[focusIndex]?.querySelector('input')?.focus();
}
$('edit-offerings').onclick=()=>{offerDraft=state.offerings.map(rawOffer);$('offer-error').textContent='';offerRows();$('offer-dialog').showModal();};
$('add-offering').onclick=()=>{offerDraft.push({id:null,name:'',label:'',grade:'1',periods:'',groups:''});offerRows(offerDraft.length-1);};
$('offer-form').addEventListener('submit',evt=>{
  evt.preventDefault();$('offer-error').textContent='';
  try{
    const parsed=offerDraft.map(d=>({id:d.id,...parseOffer(d)}));
    const removed=state.offerings.filter(o=>!parsed.some(p=>p.id===o.id));
    const num=state.plans.reduce((n,p)=>n+p.blocks.filter(b=>removed.some(o=>o.id===b.offeringId)).length,0);
    if(removed.length && !confirm(removed.map(o=>o.name).join('、')+'を科目表から削除します。すべての案で該当する'+num+'個のブロックも削除します。よろしいですか？'))return;
    let n=state;
    for(const o of removed)n=deleteOffering(n,o.id);
    for(const d of parsed){
      const {id,...data}=d;
      if(id!==null)n=editOffering(n,id,data);else n=addOffering(n,data);
    }
    $('offer-dialog').close();change(n,'科目表を変更しました');
  }catch(e){$('offer-error').textContent=e.message;}
});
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
    $('teacher-dialog').close();change(n,'先生の一覧を変更しました');
  }catch(e){$('teacher-error').textContent=e.message;}
});
function openName(id){renameId=id;$('plan-name').value=findPlan(id).name;$('name-error').textContent='';$('name-dialog').showModal();$('plan-name').select();}
$('name-form').addEventListener('submit',e=>{
  e.preventDefault();try{
    const n=renamePlan(state,renameId,$('plan-name').value);
    $('name-dialog').close();change(n,'案の名前を変更しました');focusPlanTool(renameId,1);
  }catch(err){$('name-error').textContent=err.message;}
});
document.querySelectorAll('[data-close]').forEach(e=>e.onclick=()=>$(e.dataset.close).close());

$('save-file').onclick=()=>{
  try{
    const blob=new Blob([toJSON(state)],{type:'application/json'}),url=URL.createObjectURL(blob),a=element('a');
    const d=new Date(),stamp=d.getFullYear()+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0')+'_'+String(d.getHours()).padStart(2,'0')+String(d.getMinutes()).padStart(2,'0')+String(d.getSeconds()).padStart(2,'0');
    a.href=url;a.download='KomaNarabe_'+stamp+'.json';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);msg('ファイルの保存を開始しました');
  }catch(e){msg(e.message,true);}
};
$('open-file').onclick=()=>$('file-input').click();
$('file-input').addEventListener('change',async()=>{
  const file=$('file-input').files[0];$('file-input').value='';if(!file)return;
  try{
    if(file.size>4_000_000)throw new Error('ファイルが大きすぎます。');
    const next=fromJSON(await file.text()),r=requirements(next);
    // Import is a document replacement, not an ordinary board edit.
    // If saved content changed, ask about that actual replacement too.
    let expected=null, available=true;
    try{expected=localStorage.getItem(KEY);}catch{available=false;}
    const conflict=available&&expected!==stored;
    const prompt='読み込むデータ：'+next.plans.length+'案・'+r.periods+'コマ'+(r.unknown?'（未定あり）':'')+'。今のデータと置き換えますか？　必要なら先に現在のデータをファイルに保存してください。'+(conflict?' 別のタブで更新された保存データも置き換えます。':'');
    if(!confirm(prompt))return;
    state=next;undoStack=[];redoStack=[];selected=null;
    if(available)persist(true,expected);
    else{savePaused=true;saveProblem='自動保存を利用できません。ファイルに保存してください。';}
    render();msg('ファイルを読み込みました');
  }catch(e){msg('読み込めませんでした。'+(e.message||''),true);}
});
$('reset').onclick=()=>{
  if(!confirm('このアプリの保存データを消し、お試しデータに戻しますか？　この操作は元に戻せません。'))return;
  try{
    localStorage.removeItem(KEY);stored=null;savePaused=false;saveProblem='';
  }catch{msg('保存データを消せませんでした。ブラウザの設定を確認してください。',true);return;}
  state=seed();selected=null;undoStack=[];redoStack=[];document.querySelector('.more-menu').open=false;render();msg('お試しデータに戻しました');
};
$('print').onclick=()=>window.print();
render();
