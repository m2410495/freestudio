import {toSVG} from './graphics.mjs';
import { makeOfficeReport } from './office-reports.mjs';
import {resourceObjectTypes} from './catalog.mjs';
import { simulationReport, simulationReportNames } from './simulation-reports.mjs';
import {defaultSimulation,normalizeSimulation,simulationGraph,operationTypes,gatewayTypes} from './simulation.mjs';
const types={constant:'Постоянное',uniform:'Равномерное',triangular:'Треугольное',normal:'Нормальное',exponential:'Экспоненциальное',lognormal:'Логнормальное',erlang:'Эрланга',gamma:'Гамма',discrete:'Дискретное'};
const resTypes={work:'Временной ресурс',material:'Материальный ресурс',fixed:'Постоянные затраты',product:'Продукт'};
const fmt=v=>v==null?'—':Number(v.toFixed(2)).toLocaleString('ru-RU');
export function openSimulation(d,{modal,save,download,esc,request,focusId,catalogObjects=[]}){
  const localDate=new Date(),date=new Date(localDate.getTime()-localDate.getTimezoneOffset()*60000).toISOString().slice(0,10)+'T09:00';
  let config=normalizeSimulation(d.simulation??{...defaultSimulation(),name:('Имитация процесса '+d.title).slice(0,160),startDate:date},d).simulation,result,resultTitle=d.title,runCreatedAt='';
  let lastRun=null;
  const graph=simulationGraph(d),$=id=>document.getElementById(id);
  const number=(name,label,value,min=0,max=1e12,step='any')=>`<label class="field"><span>${label}</span><input type="number" name="${name}" value="${esc(String(value))}" min="${min}" max="${max}" step="${step}" required></label>`;
  const text=(name,label,value,max=160)=>`<label class="field"><span>${label}</span><input name="${name}" value="${esc(value)}" maxlength="${max}" required></label>`;
  const select=(name,label,options,value)=>`<label class="field"><span>${label}</span><select name="${name}">${Object.entries(options).map(([k,v])=>`<option value="${k}" ${k===value?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
  const distribution=(name,label,v)=>`<fieldset class="sim-distribution" data-distribution="${name}"><legend>${label}</legend>
    ${select(name+'.type','Закон распределения',types,v.type)}
    <div class="sim-grid">${[['value','Значение, мин.'],['mean','Среднее, мин.'],['sd','Ст. отклонение, мин.'],['min','Минимум, мин.'],['max','Максимум, мин.'],['mode','Мода, мин.'],['shape','Параметр формы']].map(([k,l])=>`<div data-param="${k}">${number(name+'.'+k,l,v[k]??(k==='max'?10:0),0,1e7)}</div>`).join('')}<div data-param="values"><label class="field"><span>Значения и вероятности (мин.: %, по одному на строку)</span><textarea rows="3" name="${name}.values">${esc((v.values??[{value:10,probability:100}]).map(x=>x.value+': '+x.probability).join('\n'))}</textarea></label></div></div></fieldset>`;
  function visibility(form){
    const params={constant:['value'],uniform:['min','max'],triangular:['min','max','mode'],normal:['mean','sd'],exponential:['mean'],lognormal:['mean','sd'],gamma:['mean','shape'],erlang:['mean','shape'],discrete:['values']};
    for(const box of form.querySelectorAll('[data-distribution]')){
      const update=()=>{const t=box.querySelector('select').value;for(const x of box.querySelectorAll('[data-param]')){x.hidden=!params[t].includes(x.dataset.param);x.querySelector('input,textarea').disabled=x.hidden;}};
      box.querySelector('select').onchange=update;update();
    }
  }
  function infer(){
    // Existing BPMN lanes and EPC performers are user-visible hints; only explicit resource assignments get charged.
    for(const n of graph.nodes.filter(n=>operationTypes.has(n.type))){
      if(config.operations[n.id]?.resources && Object.keys(config.operations[n.id].resources).length)continue;
      let role;
      if(d.notation==='bpmn'){
        role=d.nodes.find(x=>x.type==='lane'&&x.id===n.report?.laneId)??d.nodes.find(x=>x.type==='lane'&&n.x+n.w/2>=x.x&&n.x+n.w/2<=x.x+x.w&&n.y+n.h/2>=x.y&&n.y+n.h/2<=x.y+x.h);
      }else if(d.notation==='epc'){
        const edge=d.edges.find(e=>e.kind==='performs'&&(e.from===n.id||e.to===n.id));role=edge&&d.nodes.find(x=>x.type==='role'&&(x.id===edge.from||x.id===edge.to));
      }
      if(!role)continue;
      const roleResourceId='role-'+role.id.slice(0,55)+'-'+[...role.id].reduce((h,ch)=>Math.imul(h^ch.charCodeAt(0),16777619)>>>0,2166136261).toString(36);
      let r=config.resources.find(r=>r.type==='work'&&(role.objectId?r.objectId===role.objectId:r.id===roleResourceId));
      if(!r){r={id:role.objectId?crypto.randomUUID():roleResourceId,...(role.objectId?{objectId:role.objectId}:{}),type:'work',name:role.label||'Исполнитель',capacity:1,cost:0};config.resources.push(r);}
      config.operations[n.id]??={outputs:{},costShares:{},duration:{type:'constant',value:0},delay:{type:'constant',value:0},cost:0,priority:0,resources:{}};
      config.operations[n.id].resources[r.id]=1;
    }
  }
  function render(){
    const ops=graph.nodes.filter(n=>operationTypes.has(n.type));
    const branches=graph.nodes.filter(n=>['exclusive','xor','or','inclusive'].includes(n.type)&&graph.out.get(n.id).length>1);
    const resourceRows=config.resources.map((r,i)=>`<div class="sim-card"><div class="sim-row"><strong>${resTypes[r.type]}</strong><button type="button" class="button subtle" data-delete-resource="${i}">Удалить</button></div><div class="sim-grid">
        ${select('res.'+i+'.objectId','Объект справочника',Object.fromEntries([['','Локальный ресурс'],...catalogObjects.filter(o=>resourceObjectTypes(r).includes(o.type)&&(!o.archived||o.id===r.objectId)).map(o=>[o.id,o.name+(o.archived?' (архив)':'')]),...(r.objectId&&!catalogObjects.some(o=>o.id===r.objectId)?[[r.objectId,'Недоступный объект ('+r.objectId+')']]:[])]),r.objectId??'')}
      ${text('res.'+i+'.name','Название',r.name)}
      ${r.type==='product'?'':number('res.'+i+'.cost',r.type==='work'?'Стоимость часа':r.type==='material'?'Цена единицы':'Стоимость расхода',r.cost)}
      ${r.type==='work'?number('res.'+i+'.capacity','Количество экземпляров',r.capacity,1,10000,1):r.type==='material'?number('res.'+i+'.stock','Начальный запас',r.stock)+text('res.'+i+'.unit','Единица измерения',r.unit||'шт.',40):r.type==='product'?text('res.'+i+'.unit','Единица измерения',r.unit||'шт.',40):''}</div>
      ${r.type==='work'?`<details><summary>График работы ресурса</summary><label><input type="checkbox" name="res.${i}.shift" ${r.calendar?'checked':''}> Индивидуальный график</label><div class="sim-grid">${number('res.'+i+'.start','Начало смены',r.calendar?.start??config.calendar.start,0,1439,1)}${number('res.'+i+'.end','Конец смены',r.calendar?.end??config.calendar.end,1,1440,1)}</div><div class="sim-row">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((day,j)=>`<label><input type="checkbox" name="res.${i}.day" value="${j}" ${(r.calendar?.days??config.calendar.days).includes(j)?'checked':''}>${day}</label>`).join('')}</div></details>`:''}</div>`).join('');
    modal('Имитационное моделирование и ФСА',`<form id="simulation-form" class="simulation-panel">
      <p class="sim-subtitle">${esc(d.title)} · время в минутах. Начало и конец периода задаются в параметрах.</p>
      <details><summary>Проведенные имитации</summary><div id="sim-history"><p>Загрузка…</p></div></details>
      <details><summary>Сравнение сценариев AS-IS / TO-BE</summary><div id="sim-compare">Загрузка…</div></details>
      <details open><summary>Параметры имитации</summary><div class="sim-grid">
        ${text('name','Название имитации',config.name)}
        <label class="field"><span>Время начала</span><input type="datetime-local" name="startDate" value="${esc(config.startDate)}" required></label>
        ${number('horizon','Продолжительность, мин.',config.horizon,1,5256000)}
        ${number('timeBin','Шаг группировки гистограмм времени',config.timeBin,.001,1e7)}
        ${number('costBin','Шаг группировки гистограмм стоимости',config.costBin,.001,1e12)}
        ${number('step','Шаг имитации, мин.',config.step,.001,1440)}
        ${number('seed','Начальное число генератора',config.seed,0,4294967295,1)}
        ${number('instances','Макс. экземпляров на старт',config.instances,1,10000,1)}
        ${text('currency','Валюта',config.currency,20)}
      </div>${distribution('arrival','Интервал возникновения начальных событий',config.arrival)}
      <fieldset><legend>Базовый календарь</legend><div class="sim-grid">
      ${number('calendar.start','Начало смены (мин. от полуночи)',config.calendar.start,0,1439,1)}
      ${number('calendar.end','Конец смены (мин. от полуночи)',config.calendar.end,1,1440,1)}</div>
      <div class="sim-row">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((day,i)=>`<label><input type="checkbox" name="day" value="${i}" ${config.calendar.days.includes(i)?'checked':''}>${day}</label>`).join('')}</div></fieldset></details>
      <details><summary>Начальные события (${graph.starts.length})</summary>
      ${d.notation==='idef0'?'<p>Все начальные блоки запускаются одновременно для каждого экземпляра.</p>':graph.starts.map((n,i)=>{const e=config.events[n.id]??{arrival:config.arrival,instances:config.instances};return `<div class="sim-card"><strong>${esc(n.label||n.id)}</strong><label><input type="checkbox" name="event.${i}.enabled" ${config.events[n.id]?'checked':''}> Индивидуальные параметры</label>${number('event.'+i+'.instances','Количество экземпляров',e.instances,1,10000,1)}${distribution('event.'+i+'.arrival','Интервал возникновения',e.arrival)}</div>`;}).join('')}</details>
      <details open><summary>Ресурсы и затраты (${config.resources.length})</summary>${resourceRows}
      <div class="sim-row">${Object.entries(resTypes).map(([k,v])=>`<button type="button" class="button subtle" data-add-resource="${k}">+ ${v}</button>`).join('')}
      <button type="button" id="sim-infer" class="button subtle">Из исполнителей диаграммы</button></div></details>
      <details open><summary>Операции (${ops.length})</summary>${ops.map((n,i)=>{const o=Object.hasOwn(config.operations,n.id)?config.operations[n.id]:{duration:{type:'constant',value:0},delay:{type:'constant',value:0},cost:0,priority:0,resources:{}};return `<details class="sim-card" data-operation="${esc(n.id)}" ${i===0||focusId===n.id?'open':''}><summary>${esc(n.label||n.id)}</summary>
      <div class="sim-grid">${distribution('op.'+i+'.duration','Время выполнения',o.duration)}
      ${distribution('op.'+i+'.delay','Технологическое ожидание',o.delay)}</div><div class="sim-grid">${number('op.'+i+'.cost','Стоимость операции',o.cost)}${number('op.'+i+'.priority','Приоритет (0–100)',o.priority,0,100,1)}</div>
      ${config.resources.length?`<div class="sim-grid">${config.resources.map((r,j)=>r.type==='product'?'':number('op.'+i+'.res.'+j,esc(r.name)+' · количество',o.resources[r.id]??0,0,r.type==='work'?r.capacity:1e12,r.type==='work'?1:'any')).join('')}</div>`:'<p class="sim-subtitle">Добавьте ресурсы для расчёта очередей и затрат.</p>'}
      ${config.resources.some(r=>r.type==='material'||r.type==='product')?`<div class="sim-grid">${config.resources.map((r,j)=>['product','material'].includes(r.type)?number('op.'+i+'.out.'+j,esc(r.name)+' · выпуск',o.outputs?.[r.id]??0):'').join('')}${config.resources.map((r,j)=>r.type==='product'?number('op.'+i+'.share.'+j,esc(r.name)+' · доля затрат операции, %',o.costShares?.[r.id]??0,0,100):'').join('')}</div>`:''}</details>`;}).join('')}</details>
      ${branches.length?`<details open><summary>Вероятности переходов</summary><p>XOR: сумма 100%. OR: вероятность выбора каждой ветви; хотя бы одна ветвь выбирается.</p>${branches.map(n=>`<div class="sim-card"><strong>${esc(n.label||n.type)}</strong><div class="sim-grid">${graph.out.get(n.id).filter(e=>e.kind!=='default').map(e=>number('prob.'+graph.edges.indexOf(e),esc(e.label||graph.map.get(e.to).label||e.to)+' (%)',config.probabilities[e.id]??(['or','inclusive'].includes(n.type)?100:100/graph.out.get(n.id).length),0,100)).join('')}</div></div>`).join('')}</details>`:''}
      <details><summary>Переменные экземпляра и условия переходов (JSON)</summary>
        <p>Типы: число, строка, true/false. Переменные создаются заново в каждом экземпляре и локальны для подпроцесса. Присваивания выполняются после завершения операции по порядку событий. set — присвоить, add — прибавить число. Условные шлюзы: XOR — ровно одна истинная ветвь; OR — все истинные. Если ни одна не истинна, нужен переход по умолчанию. Условия заменяют вероятности данного шлюза.</p>
        <label class="field"><span>Начальные значения, например {"счет":0,"готово":false}</span><textarea rows="4" name="variables">${esc(JSON.stringify(config.variables??{},null,2))}</textarea></label>
        <label class="field"><span>Присваивания по ID операции: {"task-id":[{"variable":"счет","op":"add","value":1}]}</span><textarea rows="5" name="assignments">${esc(JSON.stringify(Object.fromEntries(Object.entries(config.operations).filter(([,o])=>o.assignments?.length).map(([id,o])=>[id,o.assignments])),null,2))}</textarea></label>
        <label class="field"><span>Условия по ID связи: {"edge-id":{"variable":"счет","op":"gte","value":1}}</span><textarea rows="5" name="conditions">${esc(JSON.stringify(config.conditions??{},null,2))}</textarea></label>
        <p>Операторы условий: eq (=), ne (≠), gt (&gt;), gte (≥), lt (&lt;), lte (≤); порядок сравнения только чисел.</p>
        <details><summary>Идентификаторы операций и исходящих переходов</summary><ul>${ops.map(n=>`<li>${esc(n.label||n.id)}: <code>${esc(n.id)}</code></li>`).join('')}${branches.flatMap(n=>graph.out.get(n.id).map(e=>`<li>${esc(n.label||n.id)} → ${esc(graph.map.get(e.to).label||e.to)}${e.kind==='default'?' (по умолчанию)':''}: <code>${esc(e.id)}</code></li>`)).join('')}</ul></details>
      </details>
      <p id="sim-error" class="export-error" role="alert" hidden></p>
      <div class="dialog-actions sim-row"><button type="button" class="button" id="sim-save">Сохранить параметры</button><button type="submit" class="button primary" id="sim-run">Запустить имитацию</button></div>
      <section id="sim-results" aria-live="polite"></section></form>`);
    const form=$('simulation-form');visibility(form);
    config.resources.forEach((r,i)=>{const picker=form.elements['res.'+i+'.objectId'];if(picker)picker.onchange=()=>{const o=catalogObjects.find(x=>x.id===picker.value);if(o)form.elements['res.'+i+'.name'].value=o.name;};});
    if(focusId){const operation=[...form.querySelectorAll('[data-operation]')].find(x=>x.dataset.operation===focusId);operation?.scrollIntoView({block:'center'});focusId=null;}
    const err=e=>{const el=$('sim-error');el.hidden=false;el.textContent=e.message;el.scrollIntoView({block:'nearest'});};
    function collect(){
      if(!form.reportValidity())throw Error('Проверьте значения полей.');
      const f=new FormData(form),val=k=>Number(f.get(k)),str=k=>String(f.get(k)??'');
      const dist=k=>{const type=str(k+'.type'),v={type};for(const p of ['value','mean','sd','min','max','mode','shape'])if(f.has(k+'.'+p))v[p]=val(k+'.'+p);
      if(type==='discrete')v.values=str(k+'.values').trim().split(/\r?\n/).map(line=>{const [a,b]=line.split(':').map(s=>Number(s.trim().replace(',','.')));return {value:a,probability:b};});return v;};
      const json=k=>{try{const v=JSON.parse(str(k)||'{}');if(!v||typeof v!=='object'||Array.isArray(v))throw Error();return v;}catch{throw Error('Некорректный JSON: '+k);}};
      const assignments=json('assignments'),conditions=json('conditions'),variables=json('variables');
      for(const id of Object.keys(assignments))if(!ops.some(n=>n.id===id))throw Error('Не найдена операция для присваивания: '+id);
      const conditionalGateways=new Set(graph.edges.filter(e=>Object.hasOwn(conditions,e.id)).map(e=>e.from));
      const next={variables,conditions,name:str('name'),startDate:str('startDate'),timeBin:val('timeBin'),costBin:val('costBin'),horizon:val('horizon'),step:val('step'),seed:val('seed'),instances:val('instances'),currency:str('currency'),arrival:dist('arrival'),calendar:{start:val('calendar.start'),end:val('calendar.end'),days:f.getAll('day').map(Number)},resources:config.resources.map((r,i)=>({id:r.id,type:r.type,...(str('res.'+i+'.objectId')?{objectId:str('res.'+i+'.objectId')}:{}),name:catalogObjects.find(o=>o.id===str('res.'+i+'.objectId'))?.name??str('res.'+i+'.name'),cost:val('res.'+i+'.cost'),...(r.type==='work'?{capacity:val('res.'+i+'.capacity'),...(f.has('res.'+i+'.shift')?{calendar:{start:val('res.'+i+'.start'),end:val('res.'+i+'.end'),days:f.getAll('res.'+i+'.day').map(Number)}}:{})}:r.type==='material'?{stock:val('res.'+i+'.stock'),unit:str('res.'+i+'.unit')}:r.type==='product'?{unit:str('res.'+i+'.unit')}: {})})),
      operations:Object.fromEntries(ops.map((n,i)=>[n.id,{...(Object.hasOwn(assignments,n.id)?{assignments:assignments[n.id]}:{}),duration:dist('op.'+i+'.duration'),delay:dist('op.'+i+'.delay'),cost:val('op.'+i+'.cost'),priority:val('op.'+i+'.priority'),resources:Object.fromEntries(config.resources.map((r,j)=>[r.id,val('op.'+i+'.res.'+j)]).filter(([,v])=>v>0)),outputs:Object.fromEntries(config.resources.map((r,j)=>[r.id,val('op.'+i+'.out.'+j)]).filter(([,v])=>v>0)),costShares:Object.fromEntries(config.resources.map((r,j)=>[r.id,val('op.'+i+'.share.'+j)]).filter(([,v])=>v>0))}])),
      events:Object.fromEntries(graph.starts.flatMap((n,i)=>f.has('event.'+i+'.enabled')?[[n.id,{arrival:dist('event.'+i+'.arrival'),instances:val('event.'+i+'.instances')}]]:[])),
      probabilities:Object.fromEntries(graph.edges.flatMap((e,i)=>f.has('prob.'+i)&&!conditionalGateways.has(e.from)?[[e.id,val('prob.'+i)]]:[]))};
      config=normalizeSimulation(next,d).simulation;return config;
    }
    function rerender(){const dialog=form.closest('dialog');dialog.close();render();}
    form.onclick=event=>{
      const btn=event.target.closest('button');if(!btn)return;
      if(btn.hasAttribute('data-add-resource')||btn.hasAttribute('data-delete-resource')||btn.id==='sim-infer'){
        try{collect();if(btn.hasAttribute('data-add-resource')){const type=btn.dataset.addResource;config.resources.push({id:crypto.randomUUID(),type,name:resTypes[type],cost:0,...(type==='work'?{capacity:1}:type==='material'?{stock:100,unit:'шт.'}:type==='product'?{unit:'шт.'}:{})});}
          else if(btn.hasAttribute('data-delete-resource')){const [r]=config.resources.splice(Number(btn.dataset.deleteResource),1);for(const op of Object.values(config.operations)){delete op.resources[r.id];delete op.outputs?.[r.id];delete op.costShares?.[r.id];}}
          else infer();rerender();}catch(e){err(e);}
      }
    };
    $('sim-save').onclick=()=>{try{save(collect());$('sim-error').hidden=true;$('sim-save').textContent='Параметры сохранены';}catch(e){err(e);}};
    form.onsubmit=async event=>{
      event.preventDefault();
      const run=$('sim-run');run.disabled=true;run.textContent='Выполняется…';
      try{
        const current=collect();
        const record=await request('/api/simulations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({diagram:{...d,simulation:current}})});
        if(!form.isConnected||!form.closest('dialog')?.open)return;
        result=record.result;resultTitle=record.title;runCreatedAt=record.createdAt;lastRun=record.id;save(current);
        $('sim-error').hidden=true;showResults();loadHistory(form);loadComparison(form);
      }catch(e){if(form.isConnected)err(e);}finally{run.disabled=false;run.textContent='Запустить имитацию';}
    };
    loadHistory(form);loadComparison(form);
    if(result)showResults();
  }
  async function loadHistory(form){
    const area=form.querySelector('#sim-history');
    try{
      const history=await request('/api/simulations?diagramId='+encodeURIComponent(d.id));
      if(!area.isConnected)return;
      area.innerHTML=history.length?`<div class="sim-row"><label class="field"><span>Сохраненная имитация</span><select id="sim-history-select">${history.map(x=>`<option value="${esc(x.id)}" ${lastRun===x.id?'selected':''}>${esc(x.name)} · ${esc(new Date(x.createdAt).toLocaleString('ru-RU'))} · ${x.completed}/${x.started}</option>`).join('')}</select></label><button type="button" class="button" id="sim-history-open">Детализация</button></div>`:'<p>Нет проведенных имитаций.</p>';
      if(history.length)area.querySelector('#sim-history-open').onclick=async()=>{
        try{const id=area.querySelector('select').value, record=await request('/api/simulations/'+encodeURIComponent(id));
          if(!form.isConnected)return;result=record.result;resultTitle=record.title;runCreatedAt=record.createdAt;lastRun=record.id;showResults();}
        catch(e){area.textContent=e.message;}
      };
    }catch(e){if(area.isConnected)area.textContent=e.message;}
  }
  async function loadComparison(form){
    const area=form.querySelector('#sim-compare');if(!area)return;
    try{
      const history=await request('/api/simulations');
      if(!area.isConnected)return;
      if(history.length<2){area.textContent='Для сравнения сохраните не менее двух имитаций.';return;}
      const opts=history.map(x=>`<option value="${esc(x.id)}">${esc(x.title)} · ${esc(x.name)} · ${esc(new Date(x.createdAt).toLocaleString('ru-RU'))}</option>`).join('');
      area.innerHTML=`<div class="sim-grid"><label class="field"><span>AS-IS (базовый)</span><select id="sim-asis">${opts}</select></label><label class="field"><span>TO-BE (целевой)</span><select id="sim-tobe">${opts}</select></label></div><button type="button" class="button" id="sim-compare-run">Сравнить</button><div id="sim-compare-result"></div>`;
      area.querySelector('#sim-asis').selectedIndex=1;
      area.querySelector('#sim-compare-run').onclick=async()=>{
        const a=area.querySelector('#sim-asis').value,b=area.querySelector('#sim-tobe').value,o=area.querySelector('#sim-compare-result');
        if(a===b){o.textContent='Выберите два разных запуска.';return;}
        try{
          const [ar,br]=await Promise.all([a,b].map(id=>request('/api/simulations/'+encodeURIComponent(id))));
          if(!o.isConnected)return;
          const x=ar.result,y=br.result,currency=x.settings.currency===y.settings.currency;
          const rows=[['Запущено',x.started,y.started],['Завершено',x.completed,y.completed],['Доля завершения, %',x.started?100*x.completed/x.started:null,y.started?100*y.completed/y.started:null],['Не завершено',x.unfinished,y.unfinished],['Среднее время, мин.',x.cycle.mean,y.cycle.mean],['Средняя стоимость',x.cost.mean,y.cost.mean,currency],['Суммарные затраты',x.totalCost,y.totalCost,currency]];
          const caveats=[];
          for(const [key,label] of [['horizon','горизонт'],['startDate','дата начала'],['seed','seed'],['step','шаг']])if(x.settings[key]!==y.settings[key])caveats.push(label);
          if(x.started!==y.started)caveats.push('число экземпляров');
          if(JSON.stringify(x.settings.calendar)!==JSON.stringify(y.settings.calendar))caveats.push('календарь');
          if(!currency)caveats.push('валюта (разность стоимости не рассчитывается)');
          const csvRows=rows.map(([name,v,w,comparable=true])=>[name,v,w,comparable&&v!=null&&w!=null?w-v:null,comparable&&v!=null&&w!=null&&v!==0?100*(w-v)/Math.abs(v):null]);
          o.innerHTML=(caveats.length?`<p>Различаются условия: ${esc(caveats.join(', '))}. Сравнение описательное, а не статистический тест.</p>`:'<p>Условия запуска совпадают по основным параметрам.</p>')+`<div class="sim-table-wrap"><table class="sim-table"><thead><tr><th>Показатель</th><th>AS-IS</th><th>TO-BE</th><th>Δ</th><th>Δ %</th></tr></thead><tbody>${csvRows.map(([name,...r])=>'<tr><td>'+esc(name)+'</td>'+r.map(v=>'<td>'+fmt(v)+'</td>').join('')+'</tr>').join('')}</tbody></table></div><button type="button" class="button" id="sim-compare-csv">CSV сравнения</button>`;
          o.querySelector('#sim-compare-csv').onclick=()=>download('\ufeff'+[['Показатель','AS-IS','TO-BE','Δ','Δ %'],...csvRows].map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(';')).join('\r\n'),'simulation-comparison.csv','text/csv;charset=utf-8');
        }catch(e){if(o.isConnected)o.textContent=e.message;}
      };
    }catch(e){if(area.isConnected)area.textContent=e.message;}
  }
  function showResults(){
    const r=result, currency=esc(r.settings.currency),area=$('sim-results');
    const chart=(bins,label)=>`<div class="sim-chart"><strong>${label}</strong>${bins.length?bins.slice(0,40).map(b=>`<div class="sim-bin"><span>${fmt(b.from)}–${fmt(b.to)}</span><meter min="0" max="${Math.max(...bins.map(x=>x.count))}" value="${b.count}"></meter><span>${b.count}</span></div>`).join(''):'<p>Нет завершённых экземпляров</p>'}</div>`;
    const table=(headers,rows)=>`<div class="sim-table-wrap"><table class="sim-table"><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(c=>`<td>${esc(String(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const opRows=r.operations.map(o=>[o.name,o.started,o.completed,fmt(o.duration.mean),fmt(o.technicalWaiting?.mean),fmt(o.resourceWaiting?.mean),fmt(o.materialWaiting?.mean),fmt(o.calendarWaiting?.mean),fmt(o.waiting.mean),o.peakQueue,o.blocked,fmt(o.cost.mean)]);
    const resRows=r.resources.map(x=>[x.name,resTypes[x.type],fmt(x.used),fmt(x.produced),fmt(x.utilization),fmt(x.remaining),fmt(x.cost),fmt(x.productionCost)]);
    const withVars=r.instances.some(x=>x.variables),instHeaders=['№','Запуск','Завершение','Длительность','Стоимость','Состояние',...(withVars?['Переменные']:[])],instRows=r.instances.map(x=>[x.id,fmt(x.started),fmt(x.finished),fmt(x.duration),fmt(x.cost),x.status,...(withVars?[JSON.stringify(x.variables??{})]:[])]);
    const logRows=r.chronology.map(x=>[x.instance,x.operation,x.state,fmt(x.time)]);
    const headers=['Операция','Запущено','Завершено','Ср. выполнение, мин.','Технологическое ожидание','Очередь на временные ресурсы','Ожидание материалов','Ожидание графика','Общее ожидание','Макс. очередь','Осталось в очереди','Ср. стоимость'];
    area.innerHTML=`<h3>Результаты имитации</h3><p class="sim-subtitle">${esc(resultTitle)} · ${esc(r.settings.name)}${runCreatedAt?' · '+esc(new Date(runCreatedAt).toLocaleString('ru-RU')):''}</p><div class="sim-metrics">${[['Запущено',r.started],['Завершено',r.completed],['Не завершено',r.unfinished],['Ожидает ресурсов',r.blocked],['Среднее время, мин.',fmt(r.cycle.mean)],['Средняя стоимость',fmt(r.cost.mean)+' '+currency],['Суммарные затраты',fmt(r.totalCost)+' '+currency]].map(([k,v])=>`<div><span>${k}</span><strong>${v}</strong></div>`).join('')}</div>
    ${r.warnings.length?`<details><summary>Допущения и предупреждения (${r.warnings.length})</summary><ul>${r.warnings.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></details>`:''}
    <details open><summary>Статистика по процессам и операциям</summary><p>Время завершённых экземпляров: мин. ${fmt(r.cycle.min)}, макс. ${fmt(r.cycle.max)}. Стоимость: мин. ${fmt(r.cost.min)}, макс. ${fmt(r.cost.max)} ${currency}.</p>${table(headers,opRows)}</details>
    <details open><summary>Гистограммы распределения времени и стоимости</summary><div class="sim-grid">${chart(r.histograms.time,'Длительность, мин.')}${chart(r.histograms.cost,'Стоимость, '+currency)}</div></details>
    <details open><summary>Статистика по временным ресурсам</summary>${table(['Ресурс','Количество','Время присутствия, мин.','Время занятости, мин.','% использования','Ставка/час','Стоимость использования','Средняя очередь','Макс. очередь','Среднее ожидание, мин.'],r.resources.filter(x=>x.type==='work').map(x=>[x.name,x.capacity,fmt(x.availability),fmt(x.used),fmt(x.utilization),fmt(x.rate),fmt(x.cost),fmt(x.queue?.meanLength),fmt(x.queue?.maxLength),fmt(x.queue?.wait?.mean)]))}
    ${r.resources.filter(x=>x.utilization!==null).map(x=>`<label class="sim-load">${esc(x.name)} <meter min="0" max="100" value="${Math.min(100,x.utilization)}"></meter> ${fmt(x.utilization)}%</label>`).join('')}</details>
    <details><summary>Статистика по материальным ресурсам</summary>${table(['Ресурс','Единица','Израсходовано','Произведено','Остаток','Цена','Стоимость'],r.resources.filter(x=>x.type==='material').map(x=>[x.name,x.unit,fmt(x.used),fmt(x.produced),fmt(x.remaining),fmt(x.rate),fmt(x.cost)]))}</details>
    <details><summary>Статистика по продуктам</summary>${table(['Продукт','Ед. изм.','Количество произведено','Распределённые затраты','Затраты на единицу'],r.resources.filter(x=>x.type==='product').map(x=>[x.name,x.unit,fmt(x.produced),fmt(x.productionCost),fmt(x.produced?x.productionCost/x.produced:null)]))}</details>
    <details><summary>Статистика по постоянным затратам</summary>${table(['Ресурс','Количество расходов','Ставка','Суммарная стоимость'],r.resources.filter(x=>x.type==='fixed').map(x=>[x.name,fmt(x.used),fmt(x.rate),fmt(x.cost)]))}</details>
    <details><summary>Экземпляры процесса (${instRows.length})</summary>${table(instHeaders,instRows.slice(0,250))}<p>Полный список доступен в JSON и CSV.</p></details>
    <details><summary>Хронология экземпляров и графики загрузки ресурсов</summary>
      <div class="sim-grid"><label class="field"><span>Представление</span><select id="sim-gantt-mode"><option value="instance">Экземпляр процесса</option><option value="resource">Временной ресурс</option></select></label><label class="field"><span>Объект</span><select id="sim-gantt-object"></select></label></div>
      <p class="sim-subtitle">Серый — ожидание, синий — интервал выполнения/резервирования, оранжевый — технологическое ожидание. Учитываются перерывы календаря; полоса не означает непрерывную занятость.</p>
      <div id="sim-gantt"></div></details>
    <details><summary>Хронология выполнения (пошаговый просмотр)</summary><div class="sim-row"><button type="button" id="sim-prev" class="button">←</button><button type="button" id="sim-next" class="button">Следующий шаг →</button><button type="button" id="sim-play" class="button">▶ Воспроизвести</button><button type="button" id="sim-reset" class="button">Сначала</button><span id="sim-trace-count"></span></div><div id="sim-playback-map" style="overflow:auto;max-height:420px;white-space:nowrap"></div><div id="sim-trace"></div><p>${r.chronologyTruncated?'Хронология ограничена 25 000 событиями.':''}</p></details>
    <details open><summary>Отчеты имитации</summary><div class="sim-row">${Object.entries(simulationReportNames).map(([k,name])=>`<button type="button" class="button subtle" data-sim-report="${k}">${name} (DOCX)</button>`).join('')}</div></details>
    <div class="sim-row"><button type="button" id="sim-json" class="button">Результаты JSON</button><button type="button" id="sim-csv" class="button">Операции CSV</button><button type="button" id="sim-csv-instances" class="button">Экземпляры CSV</button><button type="button" id="sim-csv-resources" class="button">Ресурсы CSV</button></div>`;
    function ganttOptions(){
      const mode=$('sim-gantt-mode').value;
      $('sim-gantt-object').innerHTML=mode==='instance'?r.instances.map(x=>`<option value="${x.id}">Экземпляр ${x.id} · ${esc(x.status)}</option>`).join(''):r.resources.filter(x=>x.type==='work').map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
      gantt();
    }
    function gantt(){
      const mode=$('sim-gantt-mode').value,id=$('sim-gantt-object').value,container=$('sim-gantt'),segments=(r.segments??[]).filter(s=>mode==='instance'?s.instance===Number(id):s.resourceIds.includes(id)&&s.startedAt!=null).slice(0,200);
      if(!segments.length){container.textContent='Нет записей о выполнении.';return;}
      const t0=Math.min(...segments.map(s=>mode==='resource'?s.startedAt:s.queuedAt)),t1=Math.max(t0+1,...segments.map(s=>Math.min(r.settings.horizon,(s.plannedEnd??r.settings.horizon)+s.delay)));
      const bar=(start,end,kind)=>end>start?`<span class="sim-gantt-bar ${kind}" style="left:${(start-t0)/(t1-t0)*100}%;width:${(end-start)/(t1-t0)*100}%" title="${fmt(start)}—${fmt(end)} мин."></span>`:'';
      container.innerHTML=`<div class="sim-gantt-axis"><span>${fmt(t0)} мин.</span><span>${fmt(t1)} мин.</span></div>${segments.map(s=>{
        const start=s.startedAt??r.settings.horizon,end=Math.min(r.settings.horizon,s.finishedAt??s.plannedEnd??r.settings.horizon);
        return `<div class="sim-gantt-row"><span>${mode==='resource'?'№'+s.instance+' · ':''}${esc(s.operation)}</span><div class="sim-gantt-track">${mode==='instance'?bar(s.queuedAt,start,'waiting'):''}${s.startedAt!=null?bar(start,end,'working'):''}${mode==='instance'&&s.finishedAt!=null?bar(end,Math.min(r.settings.horizon,end+s.delay),'delay'):''}</div></div>`;
      }).join('')}`;
    }
    $('sim-gantt-mode').onchange=ganttOptions;$('sim-gantt-object').onchange=gantt;ganttOptions();
    let step=0,timer=null;
    const mapArea=$('sim-playback-map'),playButton=$('sim-play'),traceArea=$('sim-trace'),playDiagram=r.playbackDiagram??d;
    try{mapArea.innerHTML=toSVG(playDiagram);const svg=mapArea.querySelector('svg');svg.style.maxWidth='100%';svg.style.height='auto';}catch{mapArea.textContent='Историческая диаграмма недоступна.';}
    let currentHighlight;
    function trace(){
      const slice=logRows.slice(Math.max(0,step-9),step+1);
      traceArea.innerHTML=table(['Экземпляр','Операция','Состояние','Время'],slice);
      $('sim-trace-count').textContent=`${Math.min(step+1,logRows.length)} / ${logRows.length}`;
      $('sim-prev').disabled=step===0;$('sim-next').disabled=step>=logRows.length-1;
      currentHighlight?.remove();currentHighlight=null;
      const event=r.chronology[step],nodeId=event?.rootNodeId??event?.nodeId;
      const node=playDiagram.nodes.find(n=>n.id===nodeId),group=[...mapArea.querySelectorAll('[data-node]')].find(x=>x.dataset.node===nodeId);
      if(node&&group){const highlight=document.createElementNS('http://www.w3.org/2000/svg','rect');for(const [key,val] of Object.entries({x:-5,y:-5,width:node.w+10,height:node.h+10,rx:4,fill:'none',stroke:event.state==='Выполняется'?'#22c55e':'#f59e0b','stroke-width':5,'pointer-events':'none'}))highlight.setAttribute(key,val);group.append(highlight);currentHighlight=highlight;}
    }
    function stop(){if(timer)clearInterval(timer);timer=null;playButton.textContent='▶ Воспроизвести';}
    $('sim-prev').onclick=()=>{stop();step--;trace();};$('sim-next').onclick=()=>{stop();step++;trace();};$('sim-reset').onclick=()=>{stop();step=0;trace();};
    playButton.onclick=()=>{if(timer){stop();return;}if(step>=logRows.length-1)step=0;playButton.textContent='⏸ Пауза';trace();timer=setInterval(()=>{if(!traceArea.isConnected||!traceArea.closest('dialog')?.open||step>=logRows.length-1){stop();return;}step++;trace();},350);};
    trace();
    const csv=(h,rows,name)=>{const safe=x=>{let s=String(x??'');if(/^[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};download('\ufeff'+[h,...rows].map(row=>row.map(safe).join(';')).join('\r\n'),name+'.csv','text/csv;charset=utf-8');};
    area.querySelectorAll('[data-sim-report]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{const output=await makeOfficeReport(simulationReport({...d,title:resultTitle},r,button.dataset.simReport));download(output.bytes,output.name,output.mime);}catch(e){const error=$('sim-error');error.textContent=e.message;error.hidden=false;error.scrollIntoView({block:'nearest'});}finally{button.disabled=false;}});
    $('sim-json').onclick=()=>download(JSON.stringify(r,null,2),'simulation-results.json','application/json');
    $('sim-csv').onclick=()=>csv(headers,opRows,'simulation-operations');
    $('sim-csv-instances').onclick=()=>csv(instHeaders,instRows,'simulation-instances');
    $('sim-csv-resources').onclick=()=>csv(['Ресурс','Тип','Использовано','Произведено','Загрузка, %','Остаток','Затраты','Распределённые затраты'],resRows,'simulation-resources');
    area.scrollIntoView({block:'start'});
  }
  render();
}
