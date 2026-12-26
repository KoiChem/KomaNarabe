// Local CSV/Excel table ingestion. Never evaluate formulae or HTML.
import {addOffering,editOffering,deleteOffering,toJSON,fromJSON,parallelReserved} from './logic.mjs';
const fail=m=>{throw new Error(m);};
export const MAX_TABLE_BYTES=4_000_000;
const MAX_ROWS=200, MAX_COLS=205;
const norm=v=>String(v??'').trim().normalize('NFKC').replace(/\s+/g,'');
const gradeKeys=['学年'], nameKeys=['科目名','科目','授業科目'];
const periodKeys=['コマ/組','コマ','コマ数','1組あたりのコマ'];
const groupKeys=['組数','組'];
const labelKeys=['略称','略称(任意)'];
const totalKeys=['総コマ','合計コマ','総コマ数','合計'];
const get=(r,i)=>r?.[i]??'';
const unwrap=v=>v&&typeof v==='object'&&'value'in v?v.value:v;
const empty=v=>{let a=unwrap(v);return !(v&&typeof v==='object'&&(v.formula||v.error))&&(a===null||a===undefined||String(a).trim()==='');};
const cell=(r,i,loc)=>{
 const v=get(r,i);
 if(v&&typeof v==='object'&&v.formula)fail(loc+'：数式ではなく値を入力してください。');
 if(v&&typeof v==='object'&&v.error)fail(loc+'：セルにエラーがあります。');
 return unwrap(v);
};
const cleanName=value=>String(value??'').trim().replace(/[\r\n]+/g,' ');
function integer(v,min,max,label){
 if(typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max)return v;
 const s=String(v??'').trim().normalize('NFKC');
 if(!/^\d+$/.test(s))fail(label+'：'+min+'〜'+max+'の整数を入力してください。');
 const n=Number(s);if(!Number.isSafeInteger(n)||n<min||n>max)fail(label+'：'+min+'〜'+max+'の整数を入力してください。');return n;
}
function parseGrade(v,loc){
 if(typeof v==='string')v=v.trim().normalize('NFKC').replace(/年$/,'').trim();
 return integer(v,1,3,loc+' 学年');
}
function makeRow(values,loc,labelPresent){
 const name=cleanName(values[0]);if(!name||name.length>80)fail(loc+'：科目名を入力してください（80文字以内）。');
 const label=labelPresent?cleanName(values[4]):null;
 if(label!==null&&label.length>30)fail(loc+'：略称は30文字以内です。');
 return {name,grade:parseGrade(values[1],loc),periods:integer(values[2],1,100,loc+' コマ/組'),
 groups:empty(values[3])?null:integer(values[3],0,200,loc+' 組数'),label};
}
export function decodeCSV(bytes){
 if(bytes.byteLength>MAX_TABLE_BYTES)fail('CSVファイルが大きすぎます。');
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
 catch{try{return new TextDecoder('shift_jis',{fatal:true}).decode(bytes);}catch{fail('CSVの文字コードを確認してください。UTF-8 または Shift_JIS に対応しています。');}}
}
export function parseCSV(source){
 let s=source.replace(/^\uFEFF/,''),rows=[],row=[],field='',quoted=false,closed=false;
 const value=()=>{row.push(field);field='';closed=false;if(row.length>500)fail('CSVの列数が多すぎます。');};
 const line=()=>{value();rows.push(row);row=[];if(rows.length>3000)fail('CSVの行数が多すぎます。');};
 for(let i=0;i<s.length;i++){
  const c=s[i];
  if(quoted){if(c==='"'){if(s[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'&&s[i+1]==='\n')i++;line();continue;}
  if(c===','){value();continue;}
  if(closed){if(c===' '||c==='\t')continue;fail('CSVの引用符を確認してください。');}
  if(c==='"'){if(field!=='')fail('CSVの引用符を確認してください。');quoted=true;continue;}
  field+=c;
 }
 if(quoted)fail('CSVの引用符が閉じていません。');
 if(field!==''||row.length||closed)line();
 return rows;
}
function headerIndex(row,keys){
 const a=row.map((v,i)=>keys.includes(norm(unwrap(v)))?i:-1).filter(i=>i>=0);
 if(a.length>1)fail('同じ見出しが重複しています：'+keys[0]);return a[0]??-1;
}
function totalCheck(value,row,loc,warnings){
 if(empty(value)||value?.formula)return;
 const n=Number(unwrap(value));
 if(row.groups!==null&&Number.isFinite(n)&&n!==row.periods*row.groups)warnings.push(loc+'：総コマが入力値と異なるため再計算します。');
}
export function parseTable(matrix){
 const start=matrix.findIndex(r=>r.some(v=>!empty(v)));
 if(start<0)fail('入力行がありません。');
 const h=matrix[start],names=[nameKeys,gradeKeys,periodKeys,groupKeys,labelKeys,totalKeys];
 const idx=names.map(keys=>headerIndex(h,keys));
 const rows=[],warnings=[];
 if(idx.slice(0,4).every(i=>i>=0)){
   for(let i=start+1;i<matrix.length;i++){
     const r=matrix[i];if(!r.some(v=>!empty(v)))continue;
     const loc=(i+1)+'行目',vals=idx.slice(0,5).map(n=>n<0?'':cell(r,n,loc));
     const o=makeRow(vals,loc,idx[4]>=0);rows.push(o);
     if(idx[5]>=0)totalCheck(get(r,idx[5]),o,loc,warnings);
     if(rows.length>MAX_ROWS)fail('科目数は200件以内です。');
   }
 }else{
   // The original worksheet has offerings across columns and labels in its first column.
   const rmap=new Map(), first=norm(unwrap(h[0]));
   if(first!==''&&!nameKeys.includes(first))fail('科目名・学年・コマ/組・組数の見出しを確認してください。');
   for(let i=start+1;i<Math.min(start+7,matrix.length);i++){
     const key=norm(unwrap(matrix[i][0]));
     const type=[gradeKeys,periodKeys,groupKeys,labelKeys,totalKeys].findIndex(keys=>keys.includes(key));
     if(type===-1){if(rmap.has(0)&&rmap.has(1)&&rmap.has(2))break;fail('横方向の科目表の見出しを確認してください。');}
     if(rmap.has(type))fail('見出しが重複しています。');rmap.set(type,matrix[i]);
   }
   if(!rmap.has(0)||!rmap.has(1)||!rmap.has(2))fail('横方向の表には学年・コマ・組の行が必要です。');
   const used=[];
   for(let j=1;j<h.length;j++)if(!empty(h[j])&&!totalKeys.includes(norm(unwrap(h[j]))))used.push(j);
   if(!used.length)fail('入力行がありません。');if(used.length>MAX_ROWS)fail('科目数は200件以内です。');
   for(let j=1;j<=used.at(-1);j++)if(!used.includes(j))fail('科目名の空欄がある列を確認してください。');
   for(const j of used){
     const loc=(j+1)+'列目';
     const values=[cell(h,j,loc),cell(rmap.get(0),j,loc),cell(rmap.get(1),j,loc),cell(rmap.get(2),j,loc),rmap.has(3)?cell(rmap.get(3),j,loc):''];
     const o=makeRow(values,loc,rmap.has(3));rows.push(o);
     if(rmap.has(4))totalCheck(get(rmap.get(4),j),o,loc,warnings);
   }
   for(const type of [0,1,2,3]){
     const r=rmap.get(type)||[];
     for(let j=used.at(-1)+1;j<r.length;j++)if(!empty(r[j]))fail((j+1)+'列目に科目名のないデータがあります。');
   }
   if(rmap.has(4)){const r=rmap.get(4);const grand=unwrap(r[used.at(-1)+1]);if(!rows.some(o=>o.groups===null)&&!empty(grand)&&Number(grand)!==rows.reduce((n,o)=>n+o.periods*o.groups,0))warnings.push('総コマの合計が入力値と異なるため再計算します。');}
 }
 if(!rows.length)fail('入力行がありません。');
 return {rows,warnings:[...new Set(warnings)]};
}
const key=o=>String(o.grade)+'\u0000'+String(o.name).trim();
export function matchRows(existing,rows){
 const old=new Map(),fresh=new Map();
 for(const d of existing)if(d.id!==null){const k=key(d);const a=old.get(k)||[];a.push(d);old.set(k,a);}
 for(const r of rows)fresh.set(key(r),(fresh.get(key(r))||0)+1);
 return rows.map(r=>{
  const matches=old.get(key(r))||[];
  if(matches.length&&(matches.length!==1||fresh.get(key(r))!==1))fail(r.grade+'年 '+r.name+'：同名の科目が複数あり、配置を安全に引き継げません。科目名を区別してください。');
  const m=matches[0];return {...r,id:m?.id??null,label:r.label===null?(m?.label??''):r.label};
 });
}
export function previewReplacement(s,rows){
 const ids=new Set(rows.filter(r=>r.id!==null).map(r=>r.id));
 for(const o of s.offerings){
   const reserved=parallelReserved(s,o.id),after=rows.find(r=>r.id===o.id);
   if(reserved&&(!after||after.groups===null||after.groups<reserved))fail(o.grade+'年 '+o.name+'は同時授業に'+reserved+'組指定されています。先に同時授業の設定を解除してください。');
 }
 const removed=s.offerings.filter(o=>!ids.has(o.id));
 const removalIds=new Set(removed.map(o=>o.id));
 const blocks=s.plans.reduce((n,p)=>n+p.blocks.filter(b=>removalIds.has(b.offeringId)).length,0);
 const kept=new Set(s.offerings.filter(o=>ids.has(o.id)).map(o=>o.id));
 return {retained:kept.size,added:rows.filter(r=>r.id===null).length,removed,removedBlocks:blocks};
}
export function replaceOfferings(s,rows){
 const ids=rows.filter(r=>r.id!==null).map(r=>r.id);
 if(new Set(ids).size!==ids.length||ids.some(id=>!s.offerings.some(o=>o.id===id)))fail('科目の対応が正しくありません。');
 let n=s;for(const o of s.offerings)if(!ids.includes(o.id))n=deleteOffering(n,o.id);
 const order=[];
 for(const row of rows){
   const {id,...data}=row;
   if(id===null){n=addOffering(n,data);order.push(n.offerings.at(-1).id);}
   else{n=editOffering(n,id,data);order.push(id);}
 }
 n={...n,offerings:order.map(id=>n.offerings.find(o=>o.id===id))};
 return fromJSON(toJSON(n));
}
// Inspect the actual ZIP, bound its decompressed size, reject macros and malformed entries.
const crcTable=Uint32Array.from({length:256},(_,a)=>{let c=a;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crcUpdate(c,bytes){for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return c;}
export async function inspectXlsx(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<22||bytes.length>MAX_TABLE_BYTES)fail('Excelファイルが小さすぎるか、大きすぎます。');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
 const bad=()=>fail('正しい .xlsx ファイルを読み込んでください。');
 let end=-1;
 for(let i=bytes.length-4;i>=Math.max(0,bytes.length-65557);i--)if(u32(i)===0x06054b50){if(i+22<=bytes.length&&i+22+u16(i+20)===bytes.length)end=i;break;}
 if(end===-1||u16(end+4)!==0||u16(end+6)!==0||u16(end+8)!==u16(end+10))return bad();
 const count=u16(end+10),dirSize=u32(end+12),dir=u32(end+16);
 if(!count||count>1000||dir+dirSize!==end||dir>bytes.length)return bad();
 let pos=dir, total=0;const names=new Set(),entries=[],ranges=[];
 const decoder=new TextDecoder('utf-8',{fatal:true});
 function validExtra(from,length){let at=from,stop=from+length;while(at<stop){if(at+4>stop||u16(at)===1)return false;const n=u16(at+2);at+=4+n;if(at>stop)return false;}return at===stop;}
 for(let i=0;i<count;i++){
  if(pos+46>end||u32(pos)!==0x02014b50)return bad();
  const flags=u16(pos+8),method=u16(pos+10),crc=u32(pos+16),compressed=u32(pos+20),uncompressed=u32(pos+24),nl=u16(pos+28),el=u16(pos+30),cl=u16(pos+32),disk=u16(pos+34),offset=u32(pos+42);
  if(disk!==0||flags&1||![0,8].includes(method)||pos+46+nl+el+cl>end||offset+30>dir||u32(offset)!==0x04034b50)return bad();
  if(u16(offset+6)!==flags||u16(offset+8)!==method)return bad();
  const localNl=u16(offset+26),localEl=u16(offset+28),start=offset+30+localNl+localEl;
  if(start+compressed>dir||localNl!==nl||start>dir||!validExtra(pos+46+nl,el)||!validExtra(offset+30+localNl,localEl))return bad();
  const fields=[u32(offset+14),u32(offset+18),u32(offset+22)], expected=[crc,compressed,uncompressed];
  const descriptor=!!(flags&8);if(fields.some((f,i)=>descriptor?f!==0&&f!==expected[i]:f!==expected[i]))return bad();
  let localEnd=start+compressed;
  if(descriptor){if(localEnd+12>dir)return bad();if(u32(localEnd)===0x08074b50){localEnd+=4;if(localEnd+12>dir)return bad();}if(u32(localEnd)!==crc||u32(localEnd+4)!==compressed||u32(localEnd+8)!==uncompressed)return bad();localEnd+=12;}
  let name;try{name=decoder.decode(bytes.subarray(pos+46,pos+46+nl));if(decoder.decode(bytes.subarray(offset+30,offset+30+localNl))!==name)return bad();}catch{return bad();}
  if(!name||name.startsWith('/')||name.includes('\\')||name.split('/').includes('..')||names.has(name))return bad();
  if(/(?:vbaProject|macrosheets\/|dialogSheets\/|workbook\.bin)/i.test(name))fail('マクロ付きExcelや旧形式には対応していません。');
  total+=uncompressed;if(total>32_000_000)fail('Excelの展開サイズが大きすぎます。');
  names.add(name);entries.push({name,method,crc,start,compressed,uncompressed});
  ranges.push([offset,localEnd]);pos+=46+nl+el+cl;
 }
 if(pos!==end||!names.has('[Content_Types].xml')||!names.has('xl/workbook.xml'))return bad();
 ranges.sort((a,b)=>a[0]-b[0]);for(let i=1;i<ranges.length;i++)if(ranges[i][0]<ranges[i-1][1])return bad();
 let typeText=null;
 for(const e of entries){
  const chunk=bytes.subarray(e.start,e.start+e.compressed);
  let seen=0,crc=0xffffffff,pieces=e.name==='[Content_Types].xml'?[]:null;
  if(pieces&&e.uncompressed>1_000_000)return bad();
  if(e.method===0){seen=chunk.length;crc=crcUpdate(crc,chunk);if(pieces)pieces.push(chunk);}
  else{
   let reader;
   try{reader=new Blob([chunk]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    while(true){const rr=await reader.read();if(rr.done)break;seen+=rr.value.length;if(seen>e.uncompressed){await reader.cancel();return bad();}crc=crcUpdate(crc,rr.value);if(pieces)pieces.push(rr.value);}
   }catch{return bad();}
  }
  if(seen!==e.uncompressed||((crc^0xffffffff)>>>0)!==e.crc)return bad();
  if(pieces){const merged=new Uint8Array(seen);let j=0;for(const b of pieces){merged.set(b,j);j+=b.length;}try{typeText=decoder.decode(merged);}catch{return bad();}}
 }
 const workbookType=typeText?.match(/<Override\b[^>]*\bPartName=["']\/xl\/workbook\.xml["'][^>]*>/i)?.[0]||'';
 if(!workbookType.includes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'))fail('マクロ付きExcelや旧形式には対応していません。');
 return true;
}
function sheetMatrix(XLSX,ws){
 if(!ws||!ws['!ref'])return [];
 const range=XLSX.utils.decode_range(ws['!ref']);
 if(range.s.r>MAX_ROWS||range.s.c>MAX_COLS)fail('科目表をシートの先頭に置いてください。');
 const maxr=Math.min(range.e.r,MAX_ROWS+5),maxc=Math.min(range.e.c,MAX_COLS);
 const matrix=Array.from({length:maxr+1},(_,r)=>Array.from({length:maxc+1},(_,c)=>{
  const x=ws[XLSX.utils.encode_cell({r,c})];
  if(!x)return '';
  if(x.f!==undefined||x.F!==undefined||x.D)return {value:x.v??'',formula:true};
  if(x.t==='e')return {value:x.v,error:true};
  return x.v??'';
 }));
 const lead=matrix.find(r=>r.some(v=>!empty(v)));
 const oriented=lead&&[nameKeys,gradeKeys,periodKeys,groupKeys].every(keys=>headerIndex(lead,keys)>=0);
 if(oriented&&ws['!fullref']&&XLSX.utils.decode_range(ws['!fullref']).e.r>MAX_ROWS+5)fail('科目表が200行を超えています。入力用の表だけにしてください。');
 // Any non-empty cells beyond the bounded columns in the intake area are rejected.
 for(const addr of Object.keys(ws))if(addr[0]!=='!'){
  const p=XLSX.utils.decode_cell(addr);
  if(p.c>MAX_COLS&&(oriented||p.r<8))fail('科目表の列数が多すぎます。');
 }
 return matrix;
}
export async function readWorkbook(XLSX,bytes){
 await inspectXlsx(bytes);
 let w;try{w=XLSX.read(bytes,{type:'array',sheetRows:MAX_ROWS+6,cellFormula:true,cellHTML:false,cellText:false,bookVBA:false});}catch{fail('Excelファイルを読み込めません。');}
 const names=w.SheetNames.filter((name,i)=>!(w.Workbook?.Sheets?.[i]?.Hidden));
 if(!names.length||names.length>30)fail('読み込むシートの数を確認してください（30枚以内）。');
 return names.map(name=>{
  try{return {name,...parseTable(sheetMatrix(XLSX,w.Sheets[name]))};}
  catch(e){return {name,error:e.message};}
 });
}
