// A preparation is one offering, even if several of its groups share a teacher.
// Teacher identities affect the movement tie-break only, not the balance or the shape.
import {summary,assignmentBuckets,parallelGroups,parallelName} from './logic.mjs';
const fail=message=>{throw new Error(message);};
const cmp=(a,b)=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i];return 0;};
const lexical=(a,b)=>a<b?-1:a>b?1:0;
const vectorKey=row=>row.join(',');
export function prepareProblem(state,planId){
  const stats=summary(state,planId);
  const bad=stats.rows.filter(r=>r.required===null||r.missing>r.tray||r.excess);
  if(bad.length){
    const names=bad.slice(0,4).map(r=>r.grade+'年 '+r.name+'（'+(r.required===null?'組数未定':r.excess?'余分な組あり':'必要な組が不足')+'）');
    fail(names.join('、')+(bad.length>4?'など':'')+'。科目表または余分な組を直してから提案してください。');
  }
  const offerings=state.offerings.filter(o=>o.groups>0).map(({id,periods,groups})=>({id,periods,groups}));
  if(!offerings.length)fail('対象のコマがありません。科目表に必要な組数を入力してください。');
  const teacherIds=state.teachers.map(t=>t.id);
  if(!teacherIds.length)fail('先生を登録してください。');
  const current=teacherIds.map(()=>offerings.map(()=>0)),tIndex=new Map(teacherIds.map((id,i)=>[id,i])),oIndex=new Map(offerings.map((o,i)=>[o.id,i]));
  let assigned=0;
  for(const b of state.plans.find(p=>p.id===planId).blocks)if(b.teacherId!==null){
    const t=tIndex.get(b.teacherId),i=oIndex.get(b.offeringId);
    if(t===undefined||i===undefined)fail('案の組数・先生の設定を確認してください。');
    current[t][i]++;assigned++;
  }
  const problem={teacherIds,offerings,current,assigned};
  const rules=parallelGroups(state);
  if(rules.length){
    for(const g of rules){
      const size=g.members.reduce((n,m)=>n+m.count,0);
      if(size>teacherIds.length)fail('同時授業 '+parallelName(g.id)+'は'+size+'組に先生'+teacherIds.length+'人です。別々の担当は不可能です。');
    }
    const buckets=assignmentBuckets(state),bucketCurrent=teacherIds.map(()=>buckets.map(()=>0));
    const byKey=new Map(buckets.map((b,i)=>[b.offeringId+':'+(b.parallelId||''),i]));
    for(const b of state.plans.find(p=>p.id===planId).blocks)if(b.teacherId!==null){
      const i=byKey.get(b.offeringId+':'+(b.parallelId||''));
      if(i===undefined)fail('同時授業の設定を確認してください。');
      bucketCurrent[tIndex.get(b.teacherId)][i]++;
    }
    Object.assign(problem,{buckets,bucketCurrent});
  }
  return problem;
}

// Both modes preserve the existing load-gap and distinct-offering priorities.
// The optional tie-break compares the greatest required preparations, then the next greatest.
const scoreOf=(loads,kinds,preparations=null)=>[Math.max(...loads)-Math.min(...loads),...kinds.slice().sort((a,b)=>b-a),...(preparations?preparations.slice().sort((a,b)=>b-a):[])];
const balanced=(total,n)=>Array.from({length:n},(_,i)=>Math.floor(total/n)+(i<total%n?1:0));
export function solve(problem,{maxNodes=2_000_000,maxMillis=6500,onProgress=()=>{},mode='types'}={}){
  if(!['types','prep'].includes(mode))fail('提案の条件が正しくありません。');
  if(problem.buckets?.some(b=>b.parallelId))return solveParallel(problem,{maxNodes,maxMillis,onProgress,mode});
  const {teacherIds,offerings,current,assigned}=problem,n=teacherIds.length,m=offerings.length;
  const order=offerings.map((o,i)=>({...o,i})).sort((a,b)=>b.periods*b.groups-a.periods*a.groups||b.periods-a.periods||a.i-b.i);
  const total=offerings.reduce((a,o)=>a+o.periods*o.groups,0);
  const bound=scoreOf(balanced(total,n),balanced(m,n));
  const matrix=Array.from({length:n},()=>Array(m).fill(0)),loads=Array(n).fill(0),kinds=Array(n).fill(0),preparations=Array(n).fill(0);
  let nodes=0,incomplete=false,stage='科目ごとに探索',limited=true,best=null,top=[],counted=new Set(),started=Date.now(),last=started;
  const compared=(a,b)=>a.moved-b.moved||lexical(a.shape,b.shape);
  function consider(){
    const score=scoreOf(loads,kinds,mode==='prep'?preparations:null),quality=best?cmp(score,best):-1;
    if(quality>0)return;
    if(quality<0){best=score;top=[];counted=new Set();}
    const rows=matrix.map(vectorKey),shape=rows.slice().sort().join('|'),tie=rows.join('|');
    if(counted){counted.add(shape);if(counted.size>10000)counted=null;}
    const moved=assigned-matrix.reduce((sum,row,t)=>sum+row.reduce((v,x,i)=>v+Math.min(x,current[t][i]),0),0);
    const old=top.findIndex(c=>c.shape===shape);
    if(old>=0&&(moved>top[old].moved||moved===top[old].moved&&tie>=top[old].tie))return;
    const next={matrix:matrix.map(row=>row.slice()),loads:loads.slice(),kinds:kinds.slice(),preparations:preparations.slice(),score,moved,shape,tie};
    if(old>=0)top.splice(old,1);
    top.push(next);top.sort(compared);if(top.length>5)top.pop();
  }
  function progress(){onProgress({nodes,stage});last=Date.now();}
  function tick(){
    nodes++;
    if(nodes%256===0){const now=Date.now();if(now-last>=120)progress();if(limited&&now-started>=maxMillis)incomplete=true;}
    if(limited&&nodes>=maxNodes)incomplete=true;
    return !incomplete;
  }
  function put(t,i,p,g){
    matrix[t][i]+=g;loads[t]+=p*g;
    // Each call assigns/removes a complete count for this offering for one teacher.
    if(g>0){kinds[t]++;preparations[t]+=p;}else if(g<0){kinds[t]--;preparations[t]-=p;}
  }
  // Seed both a completion that preserves already-assigned groups and a fresh
  // greedy allocation. A bounded search must never discard a better current plan.
  function greedy(preserve){
    if(preserve)for(let t=0;t<n;t++)for(let i=0;i<m;i++)put(t,i,offerings[i].periods,current[t][i]);
    for(const {i,periods:p,groups:g} of order){
      const placed=preserve?current.reduce((a,row)=>a+row[i],0):0;
      for(let k=placed;k<g;k++){
        let t=0;
        for(let a=1;a<n;a++)if(loads[a]<loads[t]||loads[a]===loads[t]&&(
          Number(matrix[a][i]>0)>Number(matrix[t][i]>0)||Number(matrix[a][i]>0)===Number(matrix[t][i]>0)&&(kinds[a]<kinds[t]||kinds[a]===kinds[t]&&current[a][i]>matrix[a][i]&&current[t][i]<=matrix[t][i])))t=a;
        if(!matrix[t][i]){kinds[t]++;preparations[t]+=p;}
        matrix[t][i]++;loads[t]+=p;
      }
    }
    consider();
    for(const row of matrix)row.fill(0);loads.fill(0);kinds.fill(0);preparations.fill(0);
  }
  if(assigned)greedy(true);
  greedy(false);
  // Whole offerings: if both theoretical lower bounds are reached, all best assignments
  // must be unsplit (their total distinct-offering count equals the number of offerings).
  function whole(depth){
    if(!tick())return;
    if(depth===m){consider();return;}
    const {i,periods:p,groups:g}=order[depth];
    for(let t=0;t<n&&!incomplete;t++){
      put(t,i,p,g);whole(depth+1);put(t,i,p,-g);
    }
  }
  if(n**m<=200000&&m<=200){
    // Small whole-offering searches finish, rather than arbitrarily timing out on the sample.
    limited=maxNodes<300000||maxMillis<6500;
    whole(0);
    if(incomplete)return result(false);
    if(cmp(best.slice(0,bound.length),bound)===0)return result(true);
    limited=true;
  }
  stage='組ごとの配分を探索';progress();
  // Recursing through count compositions is bounded in stack depth and operation count.
  // Huge inputs remain usable with the clearly provisional greedy candidate above.
  if(n*m>900||n>24)return result(false);
  const remaining=Array(m+1).fill(0);
  for(let d=m-1;d>=0;d--)remaining[d]=remaining[d+1]+order[d].periods*order[d].groups;
  function search(depth){
    if(!tick())return;
    if(depth===m){consider();return;}
    const spread=best[0],cap=Math.floor((total+(n-1)*spread)/n),low=Math.max(0,Math.ceil((total-(n-1)*spread)/n));
    if(loads.some(l=>l>cap)||loads.reduce((a,l)=>a+Math.max(0,low-l),0)>remaining[depth])return;
    const {i,periods:p,groups:g}=order[depth];
    const capacities=loads.map(l=>Math.floor((cap-l)/p)),suffix=Array(n+1).fill(0);
    for(let t=n-1;t>=0;t--)suffix[t]=suffix[t+1]+capacities[t];
    function distribute(t,left){
      if(!tick())return;
      if(t===n){if(left===0)search(depth+1);return;}
      const min=Math.max(0,left-suffix[t+1]),max=Math.min(left,capacities[t]);
      for(let c=max;c>=min&&!incomplete;c--){put(t,i,p,c);distribute(t+1,left-c);put(t,i,p,-c);}
    }
    distribute(0,g);
  }
  search(0);return result(!incomplete);
  function result(complete){return {complete,nodes,optimalCount:complete&&counted?counted.size:null,candidates:top.map(({shape,tie,...candidate})=>candidate)};}
}

// With simultaneous lessons, search anonymous count buckets (offering × mark).
// Preparations remain measured by the original offering, never by the marks.
function solveParallel(problem,{maxNodes,maxMillis,onProgress,mode}){
  const {teacherIds,offerings,buckets,bucketCurrent,assigned}=problem,n=teacherIds.length,m=offerings.length,K=buckets.length;
  const index=new Map(offerings.map((o,i)=>[o.id,i]));
  const rows=buckets.map((b,i)=>({...b,i,o:index.get(b.offeringId)}));
  const rules=new Map();
  for(const b of rows)if(b.parallelId){const list=rules.get(b.parallelId)||[];list.push(b);rules.set(b.parallelId,list);}
  if([...rules.values()].some(list=>list.reduce((s,b)=>s+b.groups,0)>n))return {complete:true,nodes:0,optimalCount:0,candidates:[],reason:'impossible'};
  const total=offerings.reduce((a,o)=>a+o.periods*o.groups,0),bound=scoreOf(balanced(total,n),balanced(m,n));
  const matrix=Array.from({length:n},()=>Array(m).fill(0)),bm=Array.from({length:n},()=>Array(K).fill(0)),loads=Array(n).fill(0),kinds=Array(n).fill(0),preparations=Array(n).fill(0),occupied=new Map([...rules.keys()].map(id=>[id,new Set()]));
  let nodes=0,incomplete=false,stage='同時授業を満たす案を探索',limited=true,best=null,top=[],counted=new Set(),started=Date.now(),last=started;
  const compare=(a,b)=>a.moved-b.moved||lexical(a.shape,b.shape);
  function consider(){
    const score=scoreOf(loads,kinds,mode==='prep'?preparations:null),quality=best?cmp(score,best):-1;
    if(quality>0)return;
    if(quality<0){best=score;top=[];counted=new Set();}
    // One representative per teacher-permutation-normalized teaching-count shape.
    const shape=matrix.map(vectorKey).sort().join('|'),tie=bm.map(vectorKey).join('|');
    if(counted){counted.add(shape);if(counted.size>10000)counted=null;}
    const moved=assigned-bm.reduce((sum,row,t)=>sum+row.reduce((v,x,i)=>v+Math.min(x,bucketCurrent[t][i]),0),0);
    const old=top.findIndex(c=>c.shape===shape);
    if(old>=0&&(moved>top[old].moved||moved===top[old].moved&&tie>=top[old].tie))return;
    const next={matrix:matrix.map(r=>r.slice()),bucketMatrix:bm.map(r=>r.slice()),loads:loads.slice(),kinds:kinds.slice(),preparations:preparations.slice(),score,moved,shape,tie};
    if(old>=0)top.splice(old,1);
    top.push(next);top.sort(compare);if(top.length>5)top.pop();
  }
  function put(t,b,g){
    const old=matrix[t][b.o];matrix[t][b.o]+=g;
    const delta=Number(matrix[t][b.o]>0)-Number(old>0);
    kinds[t]+=delta;preparations[t]+=delta*b.periods;bm[t][b.i]+=g;loads[t]+=g*b.periods;
    if(b.parallelId&&g!==0){if(g>0)occupied.get(b.parallelId).add(t);else occupied.get(b.parallelId).delete(t);}
  }
  const available=(t,b)=>!b.parallelId||!occupied.get(b.parallelId).has(t);
  function tick(){
    nodes++;if(nodes%256===0){const now=Date.now();if(now-last>=120){onProgress({nodes,stage});last=now;}if(limited&&now-started>=maxMillis)incomplete=true;}
    if(limited&&nodes>=maxNodes)incomplete=true;return !incomplete;
  }
  function clear(){for(const r of matrix)r.fill(0);for(const r of bm)r.fill(0);loads.fill(0);kinds.fill(0);preparations.fill(0);for(const set of occupied.values())set.clear();}
  const ordinary=rows.filter(b=>!b.parallelId).sort((a,b)=>b.groups*b.periods-a.groups*a.periods||a.i-b.i);
  const sets=[...rules.values()].sort((a,b)=>b.reduce((n,g)=>n+g.groups,0)-a.reduce((n,g)=>n+g.groups,0));
  for(const group of sets)group.sort((a,b)=>b.groups*b.periods-a.groups*a.periods||a.i-b.i);
  const order=sets.flat().concat(ordinary);
  function lowest(b){
    let t=-1;
    for(let a=0;a<n;a++)if(available(a,b)&&(t===-1||loads[a]<loads[t]||loads[a]===loads[t]&&(Number(matrix[a][b.o]>0)>Number(matrix[t][b.o]>0)||Number(matrix[a][b.o]>0)===Number(matrix[t][b.o]>0)&&kinds[a]<kinds[t])))t=a;
    return t;
  }
  function greedy(preserve){
    // Preserve only legal existing placements; fill the remaining groups using distinct
    // teachers inside each disjoint mark. A valid source is therefore never discarded.
    for(const group of sets){
      if(preserve)for(const b of group)for(let t=0;t<n;t++)if(bucketCurrent[t][b.i]&&available(t,b))put(t,b,1);
      for(const b of group){
        let left=b.groups-bm.reduce((a,r)=>a+r[b.i],0);
        while(left-->0){const t=lowest(b);if(t<0){clear();return;}put(t,b,1);}
      }
    }
    if(preserve)for(const b of ordinary)for(let t=0;t<n;t++)put(t,b,bucketCurrent[t][b.i]);
    for(const b of ordinary){
      let left=b.groups-bm.reduce((a,r)=>a+r[b.i],0);
      while(left-->0)put(lowest(b),b,1);
    }
    consider();clear();
  }
  if(assigned)greedy(true);greedy(false);
  // If all offerings can remain whole, keep the previous fast exact lower-bound proof.
  // A mark containing two groups of one offering necessarily requires a split.
  const wholeOrder=offerings.map((o,i)=>({i,size:o.groups*o.periods,list:rows.filter(b=>b.o===i)})).sort((a,b)=>b.size-a.size||a.i-b.i);
  function whole(depth){
    if(!tick())return;
    if(depth===m){consider();return;}
    const {list}=wholeOrder[depth];
    for(let t=0;t<n&&!incomplete;t++)if(list.every(b=>available(t,b))){
      for(const b of list)put(t,b,b.groups);whole(depth+1);for(const b of list)put(t,b,-b.groups);
    }
  }
  if(n**m<=200000&&rows.every(b=>!b.parallelId||b.groups===1)){
    limited=maxNodes<300000||maxMillis<6500;
    whole(0);if(incomplete)return result(false);
    if(best&&cmp(best.slice(0,bound.length),bound)===0)return result(true);limited=true;
  }
  // Avoid deep composition recursion on abnormally large data. Disjoint
  // groups allow the constraint-valid greedy seeds even when exact search is bounded.
  if(n*K>900||n>24)return result(false);
  const remaining=Array(K+1).fill(0);
  for(let d=K-1;d>=0;d--)remaining[d]=remaining[d+1]+order[d].periods*order[d].groups;
  stage='組ごとの配分を探索';onProgress({nodes,stage});
  function search(depth){
    if(!tick())return;
    if(depth===K){consider();return;}
    const spread=best?.[0]??total,cap=Math.floor((total+(n-1)*spread)/n),low=Math.max(0,Math.ceil((total-(n-1)*spread)/n));
    if(loads.some(l=>l>cap)||loads.reduce((a,l)=>a+Math.max(0,low-l),0)>remaining[depth])return;
    const b=order[depth],p=b.periods,g=b.groups;
    const capacities=loads.map((l,t)=>available(t,b)?Math.min(b.parallelId?1:g,Math.floor((cap-l)/p)):0),suffix=Array(n+1).fill(0);
    for(let t=n-1;t>=0;t--)suffix[t]=suffix[t+1]+capacities[t];
    function distribute(t,left){
      if(!tick())return;
      if(t===n){if(left===0)search(depth+1);return;}
      const min=Math.max(0,left-suffix[t+1]),max=Math.min(left,capacities[t]);
      for(let c=max;c>=min&&!incomplete;c--){put(t,b,c);distribute(t+1,left-c);put(t,b,-c);}
    }
    distribute(0,g);
  }
  search(0);return result(!incomplete);
  function result(complete){return {complete,nodes,optimalCount:complete&&counted?counted.size:null,candidates:top.map(({shape,tie,...candidate})=>candidate),...(!top.length?{reason:complete?'impossible':'unresolved'}:{})};}
}
