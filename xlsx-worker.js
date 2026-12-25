// Browser-only worker: no workbook data leaves this device.
self.onmessage=async event=>{
  try{
    importScripts('./vendor/xlsx.mini.min.js');
    const {readWorkbook}=await import('./spreadsheet.mjs');
    const sheets=await readWorkbook(self.XLSX,new Uint8Array(event.data));
    self.postMessage({sheets});
  }catch(e){self.postMessage({error:e.message||'Excelファイルを読み込めません。'});}
};
