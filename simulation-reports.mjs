// Independent layouts. BS6 menu names were observed in the installed application;
// the 2020 vendor PDF (pages 31–32) is a visual reference, not a copied template.
export const simulationReportNames={
  result:'Отчет по результатам имитации',
  work:'Отчет по временным ресурсам имитации',
  material:'Отчет по материальным ресурсам имитации',
  fixed:'Отчет по постоянным расходам имитации'
};
const fmt=v=>v==null?'—':Number(v.toFixed(2)).toLocaleString('ru-RU');
const dur=v=>{if(v==null)return '—';const s=Math.round(v*60),pad=n=>String(n).padStart(2,'0');return Math.floor(s/3600)+':'+pad(Math.floor(s/60)%60)+':'+pad(s%60);};
const table=(heading,headers,widths,rows,extra={})=>({heading,headers,widths,rows,compact:true,...extra});
const time=x=>Math.floor(x/60).toString().padStart(2,'0')+':'+(x%60).toString().padStart(2,'0');
export function simulationReport(d,r,type){
  if(!Object.hasOwn(simulationReportNames,type))throw Error('Неизвестный отчет имитации.');
  const currency=r.settings.currency;
  const end=new Date(Date.parse(r.settings.startDate+'Z')+r.settings.horizon*60000).toISOString().slice(0,16).replace('T',' ');
  const info=table('Имитация',['Параметр','Значение'],[28,72],[
    ['Время начала',r.settings.startDate.replace('T',' ')],['Время окончания',end],['Длительность',dur(r.settings.horizon)],...(type==='result'?[['Название',r.settings.name],['Процесс',d.title],['Шаг имитации',dur(r.settings.step)],['Валюта',currency]]:[])],{noHeader:true,labelColumn:true});
  const works=r.resources.filter(x=>x.type==='work'), mat=r.resources.filter(x=>x.type==='material'), fix=r.resources.filter(x=>x.type==='fixed');
  const sections=[info];
  const resourceResult=table('Временные ресурсы',['№','Название','Смена','Ставка в час','Среднее время использования','Средняя стоимость использования, '+currency],
    [4,24,16,14,21,21],works.map((x,i)=>{const shift=(r.executionResources??r.settings.resources).find(a=>a.id===x.id)?.calendar;return [i+1+'.',x.name,shift?time(shift.start)+'–'+time(shift.end):'Базовый календарь',fmt(x.rate)+' '+currency,dur(x.perCompletedCase?.used),fmt(x.perCompletedCase?.cost)];}),{bars:{4:works.map(x=>x.perCompletedCase?.used??0),5:works.map(x=>x.perCompletedCase?.cost??0)}});
  if(works.length)resourceResult.rows.push(['','Сумма','','','',fmt(works.reduce((sum,x)=>sum+(x.perCompletedCase?.cost??0),0))]);
  const work=table('Использованные временные ресурсы',['№','Ресурс','Время присутствия','Время использования','% загрузки','Стоимость использования, '+currency,'Средняя длина','Макс. длина','Среднее время ожидания','Макс. время ожидания','Длина на конец имитации'],
    [3.5,17,10,10,7,10,8,7,10,10,7.5],works.map((x,i)=>[i+1+'.',x.name,dur(x.availability),dur(x.used),fmt(x.utilization),fmt(x.cost),fmt(x.queue?.meanLength),fmt(x.queue?.maxLength),dur(x.queue?.wait?.mean),dur(x.queue?.wait?.max),fmt(x.queue?.unfinished)]),
    {headerGroups:[['№',1],['Ресурс',1],['Время присутствия',1],['Время использования',1],['% загрузки',1],['Стоимость использования, '+currency,1],['Параметры очереди',5]]});
  const material=table('Использованные материальные ресурсы',['№','Наименование','Ед. изм.','Цена','Количество израсходовано','Количество произведено','Остаток','Стоимость, '+currency],[4,23,9,10,14,14,11,15],
    mat.map((x,i)=>[i+1+'.',x.name,x.unit,fmt(x.rate),fmt(x.used),fmt(x.produced),fmt(x.remaining),fmt(x.cost)]));
  const fixed=table('Постоянные расходы',['№','Наименование','Ставка','Количество расходов','Суммарная стоимость, '+currency],[5,35,20,20,20],fix.map((x,i)=>[i+1+'.',x.name,fmt(x.rate),fmt(x.used),fmt(x.cost)]));
  const products=table('Статистика по продуктам',['№','Название','Единица','Количество произведено','Распределенные затраты, '+currency,'Затраты на единицу'],[5,30,10,20,20,15],r.resources.filter(x=>x.type==='product').map((x,i)=>[i+1+'.',x.name,x.unit,fmt(x.produced),fmt(x.productionCost),fmt(x.produced?x.productionCost/x.produced:null)]));
  if(type==='result'){
    const opHeaders=['№','Процесс','Время выполнения','Время ожидания','Время в очереди','Время ожидания материальных ресурсов','Полное время','Стоимость, '+currency];
    const opWidths=[4,21,12,12,12,14,12,13];
    sections.push(table('Средние значения времени и стоимости процесса',['Показатель','Минимум','Среднее','Максимум','Суммарно'],[36,16,16,16,16],[['Длительность',dur(r.cycle.min),dur(r.cycle.mean),dur(r.cycle.max),dur(r.cycle.sum)],['Стоимость, '+currency,fmt(r.cost.min),fmt(r.cost.mean),fmt(r.cost.max),fmt(r.cost.sum)]]),
      {heading:'1. '+d.title},{heading:'Использованные ресурсы'},resourceResult,material,fixed,products,
      table('Средние значения времени и стоимости подпроцессов',opHeaders,opWidths,r.operations.map((x,i)=>[i+1+'.',x.name,dur(x.duration.mean),dur((x.technicalWaiting?.mean??0)+(x.calendarWaiting?.mean??0)),dur(x.resourceWaiting?.mean),dur(x.materialWaiting?.mean),x.duration.mean==null?'—':dur(x.duration.mean+(x.technicalWaiting?.mean??0)+(x.waiting.mean??0)),fmt(x.cost.mean)])),
      table('Средние затраты времени и стоимости экземпляров подпроцессов на выполнение экземпляра процесса',['№','Процесс','Частота выполнения',...opHeaders.slice(2)],[3.5,18,10,11,11,11,13,11,11.5],
      r.operations.map((x,i)=>{const a=x.perCompletedCase;return [i+1+'.',x.name,fmt(a?.count),dur(a?.duration),a?dur(a.tech+a.calendar):'—',dur(a?.work),dur(a?.material),a?dur(a.duration+a.waiting+a.tech):'—',fmt(a?.cost)];})),
      table('Экземпляры процесса',['Показатель','Количество'],[48,52],[['Количество запущенных экземпляров',r.started],['Количество завершенных экземпляров',r.completed],['Количество незавершенных экземпляров',r.unfinished],['Среднее количество запусков в день',fmt(r.started/Math.max(1,Math.ceil(r.settings.horizon/1440)))],['Среднее количество завершенных экземпляров в день',fmt(r.completed/Math.max(1,Math.ceil(r.settings.horizon/1440)))],['Операций в очереди на конец периода',r.blocked]],{noHeader:true,labelColumn:true}));
  } else sections.push({work,material,fixed}[type]);
  for(const s of sections)if(s.rows&&!s.rows.length)s.rows=[s.headers.map((_,i)=>i===1?'Нет данных':'')];
  return {type:'simulation-'+type,notation:'simulation',format:'docx',title:d.title,filenameTitle:simulationReportNames[type],filenameSubject:r.settings.name,name:type==='work'?'Отчет по временным ресурсам, использованным в ходе имитации':simulationReportNames[type],sections};
}
