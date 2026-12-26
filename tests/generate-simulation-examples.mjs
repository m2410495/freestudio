import {writeFile,mkdir} from 'node:fs/promises';
import {makeNode,diagramDocument} from '../model.mjs';
import {defaultSimulation,runSimulation} from '../simulation.mjs';
import {simulationReport,simulationReportNames} from '../simulation-reports.mjs';
import {makeOfficeReport} from '../office-reports.mjs';
const d={id:'simulation-example',notation:'bpmn',title:'Пример — обработка заявок',nodes:[
 makeNode('bpmn','start','Заявка получена',60,140,'start'),
 makeNode('bpmn','task','Зарегистрировать заявку',170,130,'register'),
 makeNode('bpmn','task','Проверить и оформить заявку',375,130,'check'),
 makeNode('bpmn','end','Заявка оформлена',580,140,'end')],edges:[
 {id:'e1',from:'start',to:'register',kind:'sequence',label:''},{id:'e2',from:'register',to:'check',kind:'sequence',label:''},{id:'e3',from:'check',to:'end',kind:'sequence',label:''}]};
d.simulation={...defaultSimulation(),name:'Учебный пример имитации',startDate:'2026-01-05T09:00',horizon:480,step:1,instances:20,arrival:{type:'constant',value:8},
 calendar:{start:540,end:1080,days:[0,1,2,3,4]},
 resources:[{id:'clerk',type:'work',name:'Оператор',capacity:1,cost:600},{id:'analyst',type:'work',name:'Специалист',capacity:1,cost:900},{id:'paper',type:'material',name:'Бланки',stock:40,cost:5,unit:'шт.'},{id:'fee',type:'fixed',name:'Обработка в системе',cost:10},{id:'product',type:'product',name:'Оформленная заявка',unit:'шт.',cost:0}],
 operations:{
 register:{duration:{type:'uniform',min:4,max:10},delay:{type:'constant',value:2},cost:0,priority:0,resources:{clerk:1,paper:1}},
 check:{duration:{type:'triangular',min:10,mode:15,max:20},delay:{type:'constant',value:0},cost:0,priority:0,resources:{analyst:1,fee:1},outputs:{product:1},costShares:{product:100}}
 }};
const result=runSimulation(d);
const dir=new URL('../simulation-examples/',import.meta.url);
await mkdir(dir,{recursive:true});
await writeFile(new URL('example.json',dir),JSON.stringify(diagramDocument(d),null,2));
await writeFile(new URL('results.json',dir),JSON.stringify(result,null,2));
for(const type of Object.keys(simulationReportNames)){
 const output=await makeOfficeReport(simulationReport(d,result,type));
 await writeFile(new URL(type+'.docx',dir),output.bytes);
}
console.log('Sample:',result.started,result.completed,result.cycle.mean,result.totalCost);
