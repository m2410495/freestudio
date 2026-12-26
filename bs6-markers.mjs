import { readFile, realpath, stat } from 'node:fs/promises';
import { join, relative, isAbsolute, sep } from 'node:path';
// Whitelist of the exact local, standalone marker files. Never accept paths via HTTP.
export const bs6MarkerFiles = Object.freeze({
  'task-user':'Task_User.svg','task-manual':'Task_Manual.svg','task-service':'Task_Service.svg',
  'task-script':'Task_Script.svg','task-send':'Task_Send.svg','task-receive':'Task_Receive.svg',
  'task-businessRule':'Task_BusinessRule.svg',
  'bottom-subprocess':'Task_Subprocess.svg','bottom-standard':'Task_StandardLoop.svg',
  'bottom-parallel':'Task_MultiInstanceParallelLoop.svg','bottom-sequential':'Task_MultiInstanceSequentialLoop.svg',
  'bottom-compensation':'Task_Compensation.svg','bottom-adHoc':'Task_AdHoc.svg',
  'gateway-exclusive':'Gateway_Exclusive.svg','gateway-parallel':'Gateway_Parallel.svg',
  'gateway-inclusive':'Gateway_Inclusive.svg','gateway-complex':'Gateway_Complex.svg','gateway-eventBased':'Gateway_EventBased.svg',
  'data-input':'DataObject_InputData_BPMN.svg','data-output':'DataObject_OutputData_BPMN.svg',
  'event-message-catch':'Event_Message.svg','event-message-throw':'Event_Message_black.svg',
  'event-timer':'Event_Timer.svg','event-conditional':'Event_Condition.svg',
  'event-signal':'Event_Signal.svg','event-multiple':'Event_Multiinstance.svg',
  'event-parallelMultiple':'Event_MultiinstanceParallel.svg','event-escalation':'Event_Escalation.svg',
  'event-error':'Event_Error.svg','event-link':'Event_Link.svg','event-compensation':'Event_Compensation.svg',
  'event-terminate':'Event_Terminate.svg','event-cancel':'Event_Cancel.svg'
});
const eventFill = new Set(['signal','multiple','escalation','error','link','compensation','cancel']);
const crop = {
  'bottom-subprocess':'0 0 11.5 11.5','bottom-standard':'0 0 12 12',
  'bottom-parallel':'0 0 12 11','bottom-sequential':'0 0 11 12',
  'bottom-compensation':'0 0 13 12','bottom-adHoc':'-1 1 12 8'
};
// Only a direct loopback browser connection may read locally owned assets.
export function isLocalMarkerRequest(request){
  const localHost=/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
  const isLoopback=s=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(s);
  // Do not serve original assets via reverse proxies or forwarded requests.
  const forwarded=Object.keys(request.headers??{}).some(k=>k.toLowerCase()==='forwarded'||k.toLowerCase().startsWith('x-forwarded-'));
  return !forwarded&&isLoopback(request.socket?.remoteAddress)&&isLoopback(request.socket?.localAddress)&&localHost.test(request.headers?.host??'');
}
function standaloneSvg(svg){
  if(typeof svg!=='string'||svg.length>65536)return false;
  if(!/^\s*<svg(?:\s|>)/i.test(svg)||!/<\/svg>\s*$/i.test(svg))return false;
  if(/<!|<\?|<\s*\/?\s*(?:script|foreignObject|image|iframe|object|embed|style|a|animate\w*|set)\b/i.test(svg))return false;
  if(/\s(?:on\w+|(?:xlink:)?href)\s*=/i.test(svg))return false;
  if(/(?:url\s*\(\s*['"]?[^#]|@import|javascript\s*:|data\s*:)/i.test(svg))return false;
  return true;
}
export async function readBS6Markers(env=process.env, platform=process.platform){
  if(env.FREESTUDIO_BS6_ASSET_DIR==='off')return {};
  const roots=env.FREESTUDIO_BS6_ASSET_DIR?[env.FREESTUDIO_BS6_ASSET_DIR]:
    platform==='win32'?[env['ProgramFiles(x86)'],env.ProgramW6432,env.ProgramFiles].filter(Boolean).map(p=>join(p,'STU-Soft','Business Studio 6','img','BPMN')):[];
  for(const candidate of new Set(roots)){
    let root;
    try{root=await realpath(candidate);}catch{continue;}
    const markers={};
    for(const [key,file] of Object.entries(bs6MarkerFiles)){
      let svg;
      try{
        const path=await realpath(join(root,file)),rel=relative(root,path);
        if(!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))continue;
        if((await stat(path)).size>65536)continue;
        svg=await readFile(path,'utf8');
      }catch{continue;}
      if(!standaloneSvg(svg))continue;
      if(crop[key]&&!/\bviewBox\s*=/.test(svg))svg=svg.replace('<svg','<svg viewBox="'+crop[key]+'"');
      const data=text=>'data:image/svg+xml;base64,'+Buffer.from(text,'utf8').toString('base64');
      if(key.startsWith('event-')&&eventFill.has(key.slice(6))){
        // BS6 uses the placeholder AdditionalColor for catch (unfilled) and throw (black).
        markers[key+'-catch']=data(svg.replaceAll('AdditionalColor','none'));
        markers[key+'-throw']=data(svg.replaceAll('AdditionalColor','#000'));
      }else markers[key]=data(svg);
    }
    if(Object.keys(markers).length)return markers;
  }
  return {};
}
