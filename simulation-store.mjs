import { Worker } from 'node:worker_threads';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
const dir=new URL('./data/simulations/',import.meta.url), indexUrl=new URL('index.json',dir);
let index=[];
try{index=JSON.parse(await readFile(indexUrl,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
let running=0,writeQueue=Promise.resolve();
export const listSimulations=diagramId=>index.filter(x=>!diagramId||x.diagramId===diagramId).slice().reverse();
export async function getSimulation(id){
  if(!index.some(x=>x.id===id))return null;
  return JSON.parse(await readFile(new URL(id+'.json',dir),'utf8'));
}
export async function performSimulation(diagram,settings,id,workspace=[]){
  if(running>=2)throw new Error('Выполняются две имитации. Повторите после завершения.');
  if(index.length>=1000)throw new Error('Хранилище содержит 1000 имитаций. Скачайте результаты и архивируйте старые файлы.');
  running++;
  let worker;
  try{
    const result=await new Promise((resolve,reject)=>{
      worker=new Worker(new URL('./simulation-worker.mjs',import.meta.url),{workerData:{diagram,settings,workspace},resourceLimits:{maxOldGenerationSizeMb:256}});
      const timer=setTimeout(()=>reject(new Error('Превышено время расчёта (30 секунд). Уменьшите число экземпляров или период.')),30000);
      worker.once('message',message=>{clearTimeout(timer);if(message.error)reject(Object.assign(new Error(message.error),{path:message.path}));else resolve(message.result);});
      worker.once('error',e=>{clearTimeout(timer);reject(e);});
      worker.once('exit',code=>{clearTimeout(timer);if(code!==0)reject(Error('Расчёт остановлен.'));});
    });
    const meta={id,diagramId:diagram.id,title:diagram.title,name:result.settings.name,createdAt:new Date().toISOString(),started:result.started,completed:result.completed,averageDuration:result.cycle.mean,averageCost:result.cost.mean};
    const record={...meta,result};
    const save=writeQueue.then(async()=>{
      if(index.length>=1000)throw Error('Хранилище имитаций заполнено.');
      await mkdir(dir,{recursive:true});
      const file=new URL(id+'.json',dir), next=[...index,meta], tmp=new URL('index.tmp',dir);
      await writeFile(file,JSON.stringify(record),'utf8');
      await writeFile(tmp,JSON.stringify(next),'utf8');await rename(tmp,indexUrl);index=next;
    });
    writeQueue=save.catch(()=>{});await save;return record;
  }finally{if(worker)await worker.terminate();running--;}
}
