// Assignment and calculation. No DOM or storage dependencies.
const MAX_ITEMS = 200; // Guard against accidentally huge tables/files.
const MAX_BLOCKS = 5000;
const clone = value => JSON.parse(JSON.stringify(value));
const fail = message => { throw new Error(message); };
const ok = (condition,message) => { if(!condition) fail(message); };
const number = (n,min,max) => Number.isSafeInteger(n) && n>=min && n<=max;
const text = (t,max=80) => typeof t==='string' && !!t.trim() && t.length<=max;
const idOK = id => typeof id==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
const unique = xs => new Set(xs).size===xs.length;
function nextId(prefix,items){
  const used=new Set(items.map(x=>x.id)); let n=1;
  while(used.has(prefix+n)) n++;
  return prefix+n;
}
function offeringOK(o){
  return o && idOK(o.id) && text(o.name) && typeof o.label==='string' && o.label.length<=30 &&
    number(o.grade,1,3) && number(o.periods,1,100) &&
    (o.groups===null || number(o.groups,0,MAX_ITEMS));
}
function validate(s){
  ok(s && s.schemaVersion===1,'この形式のデータは読み込めません。');
  ok(Array.isArray(s.teachers) && s.teachers.length>=1 && s.teachers.length<=MAX_ITEMS,'先生の一覧が正しくありません。');
  ok(s.teachers.every(t=>t && idOK(t.id) && text(t.name)) && unique(s.teachers.map(t=>t.id)),'先生の情報が正しくありません。');
  ok(Array.isArray(s.offerings) && s.offerings.length<=MAX_ITEMS && s.offerings.every(offeringOK) && unique(s.offerings.map(o=>o.id)),'科目の情報が正しくありません。');
  ok(Array.isArray(s.plans) && s.plans.length>=1 && s.plans.length<=MAX_ITEMS && unique(s.plans.map(p=>p?.id)),'案の一覧が正しくありません。');
  const teachers=new Set(s.teachers.map(t=>t.id)), offerings=new Map(s.offerings.map(o=>[o.id,o]));
  let blockCount=0;
  for(const p of s.plans){
    ok(p && idOK(p.id) && text(p.name) && Array.isArray(p.blocks) && p.blocks.length<=MAX_BLOCKS,'案の情報が正しくありません。');
    blockCount+=p.blocks.length;
    ok(blockCount<=MAX_BLOCKS*3,'データの件数が多すぎます。');
    ok(p.blocks.every(b=>b && idOK(b.id) && offerings.has(b.offeringId) &&
      (b.teacherId===null || teachers.has(b.teacherId))) && unique(p.blocks.map(b=>b.id)),'ブロックの情報が正しくありません。');
    const inventory=new Map();
    for(const b of p.blocks) inventory.set(b.offeringId,(inventory.get(b.offeringId)||0)+1);
    for(const o of s.offerings) if(o.groups!==null)
      ok((inventory.get(o.id)||0)>=o.groups,'必要なブロックが欠けています。保存したファイルを確認してください。');
  }
  return s;
}
function plan(s,id){return s.plans.find(p=>p.id===id)||fail('案が見つかりません。');}
function offering(s,id){return s.offerings.find(o=>o.id===id)||fail('科目が見つかりません。');}
function allBlocks(s){return s.plans.flatMap(p=>p.blocks);}
function newBlock(s,offeringId,teacherId=null){
  return {id:nextId('b',allBlocks(s)),offeringId,teacherId};
}
function change(s, fn){
  const copy=clone(s);fn(copy);return validate(copy);
}
function fields(data){
  return {name:typeof data.name==='string'?data.name.trim():data.name,
    label:typeof data.label==='string'?data.label.trim():data.label,
    grade:data.grade,periods:data.periods,groups:data.groups};
}
export function seed(){
  const list=[
    ['basic1','化学基礎','化基礎',1,2,4],
    ['chemistry2','化学','化学',2,4,2],
    ['required3','必選化学演習','必修演',3,2,2],
    ['optional3','化学','自選化学',3,4,1],
    ['exercise3','化学演習','自選演',3,2,1],
    ['science1','理数化学','理数化学',1,3,2],
    ['science2','理数化学','理数化',2,2,2],
    ['science3','理数化学特講','理数化学',3,3,2],
    ['inquiry1','創造理数探究基礎','探求',1,2,0],
    ['inquiry2','理数探究','探求',2,3,1],
    ['inquiry3','理数探究','探求',3,2,1]
  ];
  const s={schemaVersion:1,teachers:[{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'}],
    offerings:list.map(([id,name,label,grade,periods,groups])=>({id,name,label,grade,periods,groups})),
    plans:[{id:'p1',name:'案1',blocks:[]}]};
  const layout={
    a:['chemistry2','chemistry2','science2','inquiry2','science3'],
    b:['required3','required3','optional3','exercise3','science3','science1'],
    c:['basic1','basic1','basic1','basic1','science1','science2','inquiry3']
  };
  for(const [teacher,ids] of Object.entries(layout)){
    for(const off of ids) s.plans[0].blocks.push(newBlock(s,off,teacher));
  }
  return validate(s);
}
export function requirements(s){
  return s.offerings.reduce((r,o)=>{
    if(o.groups===null)r.unknown++;
    else{r.periods+=o.periods*o.groups;r.groups+=o.groups;}
    return r;
  },{periods:0,groups:0,unknown:0});
}
export function summary(s,planId){
  const p=plan(s,planId),loads=new Map(s.teachers.map(t=>[t.id,0]));
  const map=new Map(s.offerings.map(o=>[o.id,{id:o.id,name:o.name,grade:o.grade,periods:o.periods,
    required:o.groups,assigned:0,tray:0,inventory:0,missing:0,excess:0,assignedExcess:0}]));
  let assignedPeriods=0,trayPeriods=0;
  for(const b of p.blocks){
    const r=map.get(b.offeringId); r.inventory++;
    if(b.teacherId===null){r.tray++;trayPeriods+=r.periods;}
    else{r.assigned++;assignedPeriods+=r.periods;loads.set(b.teacherId,loads.get(b.teacherId)+r.periods);}
  }
  const rows=[...map.values()];
  for(const r of rows) if(r.required!==null){
    r.missing=Math.max(0,r.required-r.assigned);
    r.excess=Math.max(0,r.inventory-r.required);
    r.assignedExcess=Math.max(0,r.assigned-r.required);
  }
  return {loads,rows,assignedPeriods,trayPeriods,
    missing:rows.reduce((n,r)=>n+r.missing,0),
    excess:rows.reduce((n,r)=>n+r.excess,0),
    unknown:rows.filter(r=>r.required===null).length};
}
function fill(s,o){
  if(o.groups===null) return;
  for(const p of s.plans){
    const have=p.blocks.filter(b=>b.offeringId===o.id).length;
    ok(p.blocks.length+Math.max(0,o.groups-have)<=MAX_BLOCKS,'ブロックの件数が多すぎます。');
    for(let i=have;i<o.groups;i++) p.blocks.push(newBlock(s,o.id));
  }
}
export function editOffering(s,id,patch){
  return change(s,c=>{
    const o=offering(c,id);
    Object.assign(o,fields({...o,...patch}));
    ok(offeringOK(o),'科目名・学年・コマ数・組数を確認してください。');
    fill(c,o);
  });
}
export function addOffering(s,data){
  return change(s,c=>{
    const o={id:nextId('o',c.offerings),...fields(data)};
    ok(offeringOK(o),'科目名・学年・コマ数・組数を確認してください。');
    c.offerings.push(o);fill(c,o);
  });
}
export function deleteOffering(s,id){
  return change(s,c=>{
    offering(c,id);
    c.offerings=c.offerings.filter(o=>o.id!==id);
    for(const p of c.plans)p.blocks=p.blocks.filter(b=>b.offeringId!==id);
  });
}
export function moveBlock(s,planId,blockId,teacherId,beforeId=null){
  return change(s,c=>{
    const p=plan(c,planId), i=p.blocks.findIndex(b=>b.id===blockId);
    ok(i!==-1,'ブロックが見つかりません。');
    ok(teacherId===null||c.teachers.some(t=>t.id===teacherId),'移動先が見つかりません。');
    const b=p.blocks[i], o=offering(c,b.offeringId);
    if(beforeId===blockId && b.teacherId===teacherId)return;
    if(b.teacherId===null && teacherId!==null && o.groups!==null){
      const assigned=p.blocks.filter(x=>x.offeringId===b.offeringId&&x.teacherId!==null).length;
      ok(assigned<o.groups,'この科目は必要な組数に達しています。余分なブロックは削除できます。');
    }
    if(beforeId!==null)ok(p.blocks.some(x=>x.id===beforeId && x.teacherId===teacherId && x.id!==blockId),'挿入先が見つかりません。');
    p.blocks.splice(i,1);b.teacherId=teacherId;
    if(beforeId!==null)p.blocks.splice(p.blocks.findIndex(x=>x.id===beforeId),0,b);
    else{
      const last=p.blocks.findLastIndex(x=>x.teacherId===teacherId);
      p.blocks.splice(last===-1?p.blocks.length:last+1,0,b);
    }
  });
}
export function removeExcess(s,planId,blockId){
  return change(s,c=>{
    const p=plan(c,planId),b=p.blocks.find(x=>x.id===blockId);
    ok(b,'ブロックが見つかりません。');
    const o=offering(c,b.offeringId);
    ok(o.groups!==null && p.blocks.filter(x=>x.offeringId===o.id).length>o.groups,'必要なブロックは削除できません。');
    p.blocks=p.blocks.filter(x=>x.id!==blockId);
  });
}
export function duplicatePlan(s,planId){
  return change(s,c=>{
    const src=plan(c,planId),id=nextId('p',c.plans);
    const copy={id,name:'案'+id.slice(1),blocks:[]};
    // Preserve placement, order and dirty inventory. Assign independent IDs.
    c.plans.splice(c.plans.indexOf(src)+1,0,copy);
    for(const b of src.blocks)copy.blocks.push(newBlock(c,b.offeringId,b.teacherId));
  });
}
export function renamePlan(s,id,name){
  return change(s,c=>{ok(text(name),'案の名前を入力してください。');plan(c,id).name=name.trim();});
}
export function deletePlan(s,id){
  return change(s,c=>{plan(c,id);ok(c.plans.length>1,'案は1つ以上残してください。');c.plans=c.plans.filter(p=>p.id!==id);});
}
export function addTeacher(s,name){
  return change(s,c=>{ok(text(name),'先生の名前を入力してください。');c.teachers.push({id:nextId('t',c.teachers),name:name.trim()});});
}
export function renameTeacher(s,id,name){
  return change(s,c=>{const t=c.teachers.find(t=>t.id===id);ok(t&&text(name),'先生の名前を確認してください。');t.name=name.trim();});
}
export function removeTeacher(s,id){
  return change(s,c=>{
    ok(c.teachers.some(t=>t.id===id),'先生が見つかりません。');
    ok(c.teachers.length>1,'先生は1人以上残してください。');
    c.teachers=c.teachers.filter(t=>t.id!==id);
    for(const p of c.plans)for(const b of p.blocks)if(b.teacherId===id)b.teacherId=null;
  });
}
export function toJSON(s){return JSON.stringify(validate(s),null,2);}
export function fromJSON(raw){
  ok(typeof raw==='string' && raw.length<=4_000_000,'ファイルが大きすぎます。');
  let s;
  try{s=JSON.parse(raw);}catch{fail('ファイルの内容を読み込めません。');}
  validate(s);
  // Copy only the app's data fields; imported text is rendered as text, never HTML.
  return {
    schemaVersion:1,
    teachers:s.teachers.map(({id,name})=>({id,name})),
    offerings:s.offerings.map(({id,name,label,grade,periods,groups})=>({id,name,label,grade,periods,groups})),
    plans:s.plans.map(({id,name,blocks})=>({id,name,blocks:blocks.map(({id,offeringId,teacherId})=>({id,offeringId,teacherId}))}))
  };
}

// Visible lane order: teachers left-to-right within each lane, tray last.
export function visualBlocks(s,planId){
  const p=plan(s,planId);
  return [...s.teachers.map(t=>t.id),null].flatMap(id=>p.blocks.filter(b=>b.teacherId===id));
}
const subjectCollator=new Intl.Collator('ja-JP',{numeric:true,sensitivity:'base'});
function offerCompare(a,b,key='grade',direction='asc'){
  // Unfinished draft rows stay at the end; their values are never rewritten.
  const an=String(a.name??'').trim(),bn=String(b.name??'').trim();
  if(!an||!bn)return !an&&!bn?0:!an?1:-1;
  const grade=Number(a.grade)-Number(b.grade);
  const name=subjectCollator.compare(an,bn),dir=direction==='desc'?-1:1;
  return key==='name'?(dir*name||grade):(dir*grade||name);
}
function stableOrder(rows,compare){
  return rows.map((item,index)=>({item,index})).sort((a,b)=>compare(a.item,b.item)||a.index-b.index).map(x=>x.item);
}
export function sortOfferRows(rows,key='grade',direction='asc'){
  return stableOrder(rows,(a,b)=>offerCompare(a,b,key,direction));
}
function resetOrder(s,planId){
  const p=plan(s,planId),subjects=new Map(s.offerings.map(o=>[o.id,o]));
  const existing=p.blocks.filter(b=>b.teacherId===null);
  const assigned=visualBlocks(s,planId).filter(b=>b.teacherId!==null);
  // Retain previous tray order and visual order for equal names and grades.
  return stableOrder([...existing,...assigned],(a,b)=>offerCompare(subjects.get(a.offeringId),subjects.get(b.offeringId)));
}
export function canResetPlan(s,planId){
  const p=plan(s,planId);
  return p.blocks.some(b=>b.teacherId!==null)||resetOrder(s,planId).some((b,i)=>b.id!==p.blocks[i].id);
}
export function resetPlan(s,planId){
  return change(s,c=>{
    const p=plan(c,planId);
    p.blocks=resetOrder(c,planId);for(const b of p.blocks)b.teacherId=null;
  });
}
export function moveBlocks(s,planId,ids,teacherId,beforeId=null){
  return change(s,c=>{
    const p=plan(c,planId);
    ok(Array.isArray(ids)&&ids.length>0&&unique(ids),'選択したブロックを確認してください。');
    const chosen=new Set(ids), group=visualBlocks(c,planId).filter(b=>chosen.has(b.id));
    ok(group.length===ids.length,'ブロックが見つかりません。');
    ok(teacherId===null||c.teachers.some(t=>t.id===teacherId),'移動先が見つかりません。');
    if(beforeId!==null)ok(p.blocks.some(b=>b.id===beforeId&&b.teacherId===teacherId&&!chosen.has(b.id)),'挿入先が見つかりません。');
    if(teacherId!==null){
      const incoming=new Map();
      for(const b of group)if(b.teacherId===null)incoming.set(b.offeringId,(incoming.get(b.offeringId)||0)+1);
      for(const [id,count] of incoming){
        const o=offering(c,id), assigned=p.blocks.filter(b=>b.offeringId===id&&b.teacherId!==null).length;
        ok(o.groups===null||assigned+count<=o.groups, o.name+'が必要な組数を超えるため、まとめて移動できません。');
      }
    }
    p.blocks=p.blocks.filter(b=>!chosen.has(b.id));
    for(const b of group)b.teacherId=teacherId;
    if(beforeId!==null)p.blocks.splice(p.blocks.findIndex(b=>b.id===beforeId),0,...group);
    else{
      const last=p.blocks.findLastIndex(b=>b.teacherId===teacherId);
      p.blocks.splice(last===-1?p.blocks.length:last+1,0,...group);
    }
  });
}

// Proposals are immutable previews. Only this explicit operation creates new plans.
export function addSuggestedPlans(s,sourceId,matrices,offeringIds){
  return change(s,c=>{
    const src=plan(c,sourceId),teachers=c.teachers,active=c.offerings.filter(o=>o.groups>0);
    ok(Array.isArray(matrices)&&matrices.length>0&&matrices.length<=5,'追加する候補を選んでください。');
    ok(c.plans.length+matrices.length<=MAX_ITEMS,'案の上限に達しています。不要な案を整理してください。');
    ok(c.offerings.every(o=>o.groups!==null),'未定の組数を先に確認してください。');
    ok(Array.isArray(offeringIds)&&offeringIds.length===active.length&&offeringIds.every((id,i)=>id===active[i].id),'科目表が変わりました。再度提案してください。');
    const inventory=new Map();
    for(const b of src.blocks)inventory.set(b.offeringId,(inventory.get(b.offeringId)||0)+1);
    ok(c.offerings.every(o=>(inventory.get(o.id)||0)===o.groups),'余分な組を整理してから提案してください。');
    const demanded=active.reduce((n,o)=>n+o.groups,0);
    ok(allBlocks(c).length+matrices.length*demanded<=MAX_BLOCKS*3,'データの件数の上限に達しています。案を整理してください。');
    const used=new Set(allBlocks(c).map(b=>b.id));let blockSerial=1;
    function uniqueBlockId(){while(used.has('b'+blockSerial))blockSerial++;const id='b'+blockSerial++;used.add(id);return id;}
    for(const matrix of matrices){
      ok(Array.isArray(matrix)&&matrix.length===teachers.length&&matrix.every(row=>Array.isArray(row)&&row.length===active.length&&row.every((g,i)=>number(g,0,active[i].groups))),'候補の内容が正しくありません。');
      ok(active.every((o,i)=>matrix.reduce((n,row)=>n+row[i],0)===o.groups),'候補の組数が正しくありません。');
      const id=nextId('p',c.plans),created={id,name:'提案'+id.slice(1),blocks:[]};
      c.plans.push(created);
      // Sort only newly generated lanes by the familiar grade/subject order.
      const sorted=sortOfferRows(active);
      const indices=new Map(active.map((o,i)=>[o.id,i]));
      for(let t=0;t<teachers.length;t++)for(const o of sorted)for(let i=0;i<matrix[t][indices.get(o.id)];i++)created.blocks.push({id:uniqueBlockId(),offeringId:o.id,teacherId:teachers[t].id});
    }
  });
}
