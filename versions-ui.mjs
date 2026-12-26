import { toSVG, exportBounds, escape as esc } from './graphics.mjs';

const $=(panel,id)=>panel.querySelector('#'+id);
const colors={added:'#16964b',removed:'#dc2626',changed:'#b77900'};
const labels={added:'Добавлено',removed:'Удалено',changed:'Изменено'};
let instance=0;
function entityTitle(item) {
  return item.label||item.title||[item.from,item.to].filter(Boolean).join(' → ')||item.id;
}
function value(field,side) {
  if(!field[side+'Exists'])return '—';
  const raw=typeof field[side]==='string'?field[side]:JSON.stringify(field[side]);
  return esc(raw?.length>600?raw.slice(0,600)+'…':raw??'—');
}
function fields(rows) {
  return rows.map(f=>'<div class="versions-field-row"><strong>'+esc(f.path.join('.'))+'</strong><span>'+value(f,'before')+'</span><span>'+value(f,'after')+'</span></div>').join('');
}
function details(title,diff) {
  return '<h3>'+title+'</h3>'+['added','removed','changed'].map(type=>{
    const items=diff[type];
    return items.length?'<details open><summary style="color:'+colors[type]+'">'+labels[type]+': '+items.length+'</summary>'+
      items.map(item=>'<div class="versions-entity"><strong>'+esc(entityTitle(item.after??item))+'</strong> <small>'+esc(item.id)+'</small>'+
      (type==='changed'?fields(item.fields):'<span> · '+esc(item.type??item.kind??'')+'</span>')+'</div>').join('')+'</details>':'';
  }).join('')+(!Object.values(diff).some(a=>a.length)?'<p>Нет изменений.</p>':'');
}
function highlights(diff,before,kind) {
  return new Map([...diff[kind][before?'removed':'added'].map(item=>[item.id,before?'removed':'added']),
    ...diff[kind].changed.map(item=>[item.id,'changed'])]);
}
function preview(container,diagram,diff,before,bounds) {
  container.replaceChildren();
  try {
    const svg=new DOMParser().parseFromString(toSVG(diagram,{background:'transparent',fitLabels:true}),'image/svg+xml').documentElement;
    if(svg.localName!=='svg')throw new Error('SVG parse error');
    const ns='http://www.w3.org/2000/svg',prefix='version-preview-'+(++instance)+'-';
    const ids=new Map(Array.from(svg.querySelectorAll('[id]'),el=>[el.id,prefix+el.id]));
    for(const el of svg.querySelectorAll('*'))for(const attr of Array.from(el.attributes)) {
      if(attr.name==='id')el.setAttribute('id',ids.get(attr.value));
      else if(attr.value.includes('url(#'))el.setAttribute(attr.name,attr.value.replace(/url\(#([^)]*)\)/g,(m,id)=>ids.has(id)?'url(#'+ids.get(id)+')':m));
    }
    const nodeColors=highlights(diff,before,'nodes'),edgeColors=highlights(diff,before,'edges'),nodes=new Map(diagram.nodes.map(n=>[n.id,n]));
    for(const group of svg.querySelectorAll('[data-node]')) {
      const id=group.getAttribute('data-node'),type=nodeColors.get(id),node=nodes.get(id);
      if(!type||!node)continue;
      const rect=svg.ownerDocument.createElementNS(ns,'rect');
      for(const [key,val] of Object.entries({x:-4,y:-4,width:node.w+8,height:node.h+8,fill:'none',stroke:colors[type],'stroke-width':3,'stroke-dasharray':'7 3'}))rect.setAttribute(key,val);
      group.append(rect);
    }
    for(const group of svg.querySelectorAll('[data-edge]')) {
      const type=edgeColors.get(group.getAttribute('data-edge'));
      if(!type)continue;
      for(const el of group.querySelectorAll('path:not([stroke="transparent"])')){el.setAttribute('stroke',colors[type]);el.setAttribute('stroke-width','3');}
    }
    svg.setAttribute('viewBox',[bounds.x,bounds.y,bounds.w,bounds.h].join(' '));
    svg.setAttribute('width','100%');svg.setAttribute('height','280');svg.setAttribute('role','img');
    svg.setAttribute('aria-label',before?'Диаграмма до изменений':'Диаграмма после изменений');
    svg.style.backgroundColor='white';container.append(document.importNode(svg,true));
  }catch{container.textContent='Не удалось построить предпросмотр; список изменений доступен ниже.';}
}
function union(a,b){
  const x=Math.min(a.x,b.x)-12,y=Math.min(a.y,b.y)-12;
  return {x,y,w:Math.max(a.x+a.w,b.x+b.w)-x+12,h:Math.max(a.y+a.h,b.y+b.h)-y+12};
}
export async function openVersionHistory(diagram,{revision,modal,request,restore,toast=()=>{}}) {
  const endpoint='/api/diagrams/'+encodeURIComponent(diagram.id)+'/versions';
  modal('История версий',`<div id="versions-panel" class="versions-panel">
  <div class="versions-controls"><label>Исходная версия<select id="versions-from"></select></label>
  <label>Сравнить с версией<select id="versions-to"></select></label><button id="versions-more" type="button" hidden>Ещё версии</button>
  <button id="versions-compare" type="button" disabled>Сравнить</button>
  <button id="versions-restore" type="button" disabled>Восстановить исходную</button></div>
  <p id="versions-status" role="status">Загрузка истории…</p>
  <div id="versions-confirm" hidden><p>Восстановление создаёт новую версию. Текущая версия останется в истории.</p><button id="versions-confirm-yes" type="button">Восстановить</button> <button id="versions-confirm-no" type="button">Отмена</button></div>
  <p><span style="color:#16964b">● Добавлено</span> · <span style="color:#dc2626">● Удалено</span> · <span style="color:#b77900">● Изменено</span></p>
  <div class="versions-grid"><section class="versions-card"><h3 id="versions-before-heading">До</h3><div id="versions-before"></div></section><section class="versions-card"><h3 id="versions-after-heading">После</h3><div id="versions-after"></div></section></div>
  <div class="versions-detail" id="versions-detail"></div></div>`);
  const panel=document.getElementById('versions-panel');
  if(!panel)return;
  const from=$(panel,'versions-from'),to=$(panel,'versions-to'),more=$(panel,'versions-more'),compare=$(panel,'versions-compare'),restoreButton=$(panel,'versions-restore'),confirm=$(panel,'versions-confirm'),status=$(panel,'versions-status');
  let loaded=[],offset=null,result=null,serial=0,busy=false;
  const alive=()=>panel.isConnected;
  const updateRestore=()=>{restoreButton.disabled=busy||!restore||!result||result.before.revision!==Number(from.value)||Number(from.value)===revision;};
  function showOptions(initial=false){
    const fromVal=from.value,toVal=to.value;
    for(const select of [from,to]){
      select.replaceChildren();
      for(const row of loaded){
        const option=document.createElement('option');option.value=row.revision;
        const stamp=row.archivedAt?new Date(row.archivedAt).toLocaleString('ru-RU'):'';
        option.textContent='Версия '+row.revision+(row.current?' (текущая)':stamp?' · '+stamp:'');
        select.append(option);
      }
    }
    from.value=initial?String(loaded.find(row=>row.revision!==revision)?.revision??revision):fromVal;
    to.value=initial?String(loaded.find(row=>row.current)?.revision??revision):toVal;
    more.hidden=offset===null; compare.disabled=!loaded.length;
  }
  async function doCompare(){
    const seq=++serial,f=Number(from.value),t=Number(to.value);
    result=null;confirm.hidden=true;updateRestore();
    status.textContent='Сравнение версий…';
    try{
      const data=await request(endpoint+'/compare?from='+f+'&to='+t);
      if(!alive()||seq!==serial)return;
      result=data;
      const {before,after,diff}=data;
      $(panel,'versions-before-heading').textContent='Версия '+before.revision;
      $(panel,'versions-after-heading').textContent='Версия '+after.revision;
      try{
        const bounds=union(exportBounds(before.diagram),exportBounds(after.diagram));
        preview($(panel,'versions-before'),before.diagram,diff,true,bounds);
        preview($(panel,'versions-after'),after.diagram,diff,false,bounds);
      }catch{for(const id of ['versions-before','versions-after'])$(panel,id).textContent='Предпросмотр недоступен.';}
      $(panel,'versions-detail').innerHTML=details('Элементы',diff.nodes)+details('Связи',diff.edges)+'<h3>Свойства диаграммы</h3>'+(diff.metadata.length?fields(diff.metadata):'<p>Нет изменений.</p>');
      status.textContent=loaded.length===1?'Сохранена только текущая версия. Предыдущие версии появятся после редактирования.':'Сравнение: '+before.revision+' → '+after.revision;
      updateRestore();
    }catch(error){if(alive()&&seq===serial)status.textContent=error.message||'Ошибка сравнения.';}
  }
  for(const select of [from,to])select.addEventListener('change',doCompare);
  compare.addEventListener('click',doCompare);
  more.addEventListener('click',async()=>{
    more.disabled=true;
    try{const data=await request(endpoint+'?offset='+offset);if(!alive())return;loaded.push(...data.rows.filter(row=>!loaded.some(old=>old.revision===row.revision)));offset=data.nextOffset;showOptions();}
    catch(error){status.textContent=error.message;}finally{more.disabled=false;}
  });
  restoreButton.addEventListener('click',()=>{if(!restoreButton.disabled)confirm.hidden=false;});
  $(panel,'versions-confirm-no').addEventListener('click',()=>{confirm.hidden=true;});
  $(panel,'versions-confirm-yes').addEventListener('click',async()=>{
    if(!result||busy||result.before.revision!==Number(from.value))return;
    busy=true;updateRestore();confirm.hidden=true;from.disabled=to.disabled=compare.disabled=more.disabled=true;
    status.textContent='Восстановление исходной версии…';
    try{await restore(structuredClone(result.before.diagram),revision);}
    catch(error){if(alive()){status.textContent=error.message||'Не удалось восстановить версию.';toast(status.textContent,true);}}
    finally{busy=false;if(alive()){from.disabled=to.disabled=compare.disabled=more.disabled=false;updateRestore();}}
  });
  try{const data=await request(endpoint);if(!alive())return;loaded=data.rows;offset=data.nextOffset;showOptions(true);await doCompare();}
  catch(error){if(alive())status.textContent=error.message||'Не удалось загрузить историю.';}
}
