import {solve} from './solver.mjs';
self.onmessage=({data})=>{
  try{
    const result=solve(data,{onProgress:progress=>self.postMessage({type:'progress',progress})});
    self.postMessage({type:'result',result});
  }catch(error){self.postMessage({type:'error',message:error?.message||'候補を計算できませんでした。'});}
};
