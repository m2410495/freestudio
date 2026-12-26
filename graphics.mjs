import { epcRoleKinds, idefPage, idefSide, idefSheet, oppositeSide, portStops, processCaption, vadInset } from './model.mjs';

export const escape = (v) => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const paths = {
  org: 'M12 7v5m-6 4v-4h12v4M9 3h6v4H9zM3 16h6v5H3zM15 16h6v5h-6z',
  flow: 'M3 8h6v8H3zM15 8h6v8h-6zM9 12h6m-2-2 2 2-2 2',
  hex: 'm7 4-5 8 5 8h10l5-8-5-8z',
  vad: 'M3 5h14l4 7-4 7H3l4-7z',
  box: 'M4 5h16v14H4zM8 5V2m12 10h3M4 12H1m11 10v-3',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  chevron: 'm9 6 6 6-6 6', close: 'm6 6 12 12M6 18 18 6',
  check: 'm5 12 4 4L19 6', export: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  import: 'M12 15V3m-4 4 4-4 4 4M4 16v4h16v-4',
  plug: 'M9 3v5m6-5v5M7 8h10v3a5 5 0 0 1-10 0zm5 8v5',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 4 3l-1 1v1m0 3h.01',
  sliders: 'M5 3v7m0 4v7M12 3v3m0 4v11m7-18v10m0 4v4M2 10h6m1-4h6m1 11h6',
  mouse: 'm5 3 15 10-7 1-3 7z', hand: 'M8 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-13 4l-3-4a2 2 0 0 1 3-2z',
  link: 'M3 5h5v5H3zm13 9h5v5h-5zM8 8h4v9h4',
  undo: 'm8 5-5 5 5 5M3 10h11a5 5 0 0 1 0 10', redo: 'm16 5 5 5-5 5m5-5H10a5 5 0 0 0 0 10',
  fit: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M9 9h6v6H9z',
  grid: 'M4 4h16v16H4zm0 8h16M12 4v16',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6M14 4l-4 16',
  trash: 'M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7',
  copy: 'M8 8h12v12H8zM15 8V4H4v11h4',
  person: 'M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM6 20v-3a6 6 0 0 1 12 0v3Z',
  building: 'M5 21V4h10v17m0-12h4v12M3 21h18M8 8h3m-3 4h3m-3 4h3',
  folder: 'M3 5h7l2 3h9v12H3z',
  moon: 'M20.5 15.3A9 9 0 0 1 8.7 3.5a9.1 9.1 0 1 0 11.8 11.8Z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  multi: 'M4 3h13v13H4zM7 9l2 2 4-5m0 13h7V8',
  cut: 'M8 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm0 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm-1-2L21 3M7 8l14 13',
  paste: 'M8 5H5v16h14V5h-3M8 3h8v4H8z',
  duplicate: 'M8 8h12v12H8zM15 8V4H4v11h4m3-1h6m-3-3v6',
};
export function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.box}"/></svg>`;
}
function wrap(label, width) {
  const size = Math.max(4, Math.floor(width / 7));
  return label.split('\n').flatMap(line => {
    const list = [];
    let current = '';
    for (const word of line.split(/\s+/).flatMap(word => [...word].length > size ? word.match(new RegExp('.{1,'+size+'}', 'gu')) : [word])) {
      if (current && current.length + word.length + 1 > size) { list.push(current); current = ''; }
      current += (current ? ' ' : '') + word;
    }
    return [...list, current];
  });
}
function lines(label, x, y, width, max = 4, anchor = 'middle', fit = false) {
  let size = 13, step = 14, limit = max, all = wrap(label,width);
  while (fit && all.length > limit && size > 8) {
    size--;
    step = size+1;
    limit = Math.max(1,Math.floor(max*14/step));
    all = wrap(label,width*13/size);
  }
  const items = all.slice(0,limit);
  if (all.length > limit) items[limit-1] += '…';
  const top = anchor === 'start' ? y : y - (items.length-1)*step/2;
  return `<text x="${x}" y="${top}" text-anchor="${anchor}" dominant-baseline="central" fill="#222b3a" font-family="Segoe UI, Arial, sans-serif" font-size="${size}">${items.map((s,i) => `<tspan x="${x}" dy="${i ? step : 0}">${escape(s)}</tspan>`).join('')}</text>`;
}
const processFront = [[0,0],[.89,0],[.89,.89],[0,.89]];
const processBack = [[.1,.11],[.91,.11],[1,.56],[.91,1],[.205,1],[.065,.42]];

export function shape(n, active = false, glyph = false, fitLabels = false) {
  const { w, h, type, fill, label, code } = n;
  const mx = w/2, my = h/2;
  const org = ['department','position'].includes(type);
  const border = active ? '#4355d4' : org || ['activity','process','role','function','database','vadFunction','vadGroup'].includes(type) ? '#000000' : '#55647b';
  const style = `fill="${fill}" stroke="${border}" stroke-width="${active ? 2 : 1.2}"`;
  const rect = (r = 0) => `<rect width="${w}" height="${h}" rx="${r}" ${style}/>`;
  const circle = (extra = '') => `<ellipse cx="${mx}" cy="${my}" rx="${mx}" ry="${my}" ${style} ${extra}/>`;
  const labelLines = (label,x,y,width,max,anchor) => lines(label,x,y,width,max,anchor,fitLabels);
  let body = '', more = '', text = glyph ? '' : labelLines(label, mx, my, w - 24, Math.max(1, Math.floor((h - 8)/14)));
  switch (type) {
    case 'process': {
      const polygon = points => `<polygon points="${points.map(([x,y]) => `${w*x},${h*y}`).join(' ')}" ${style}/>`;
      body = polygon(processBack) + polygon(processFront);
      if (!glyph) text = labelLines(processCaption(label,code),w*.445,h*.445,w*.89-20,Math.max(1,Math.floor((h*.89-8)/14)));
      break;
    }
    case 'vadFunction': {
      const inset = vadInset(n);
      body = `<path d="M0 0H${w-inset}L${w} ${my} ${w-inset} ${h}H0L${inset} ${my}Z" ${style}/>`;
      if (!glyph) text = labelLines(processCaption(label,code),mx,my,w-2*inset-12,Math.max(1,Math.floor((h-8)/14)));
      break;
    }
    case 'vadGroup':
      body = rect(6);
      if (w >= 48 && h >= 24) {
        const x = w-20;
        more = `<path d="M${x} 6h11l3 4-3 4h-11l3-4Z" fill="none" stroke="${border}" stroke-width=".8"/>`;
      }
      if (!glyph) text = labelLines(processCaption(label,code),mx,Math.min(14,my),w-44,1);
      break;
    case 'text':
      body = glyph ? `<path d="M${w*.4} ${h*.2}H${w*.6} M${mx} ${h*.2}V${h*.8} M${w*.44} ${h*.8}H${w*.56}" fill="none" stroke="${border}" stroke-width="4"/>` :
        `<rect width="${w}" height="${h}" fill="transparent"/>`;
      if (!glyph) text = labelLines(label,6,Math.min(12,my),w-12,Math.max(1,Math.floor((h-6)/14)),'start');
      break;
    case 'start': case 'intermediate': case 'end': case 'data':
      body = type === 'data' ? `<path d="M0 0H${w*.65}L${w} ${h*.3}V${h}H0Z M${w*.65} 0v${h*.3}H${w}" ${style}/>` : circle();
      if (type === 'end' || type === 'intermediate') more = `<ellipse cx="${mx}" cy="${my}" rx="${mx-3}" ry="${my-3}" fill="none" stroke="${border}" stroke-width="${type === 'end' ? 3 : 1}"/>`;
      text = glyph ? '' : labelLines(label, mx, h + 14, 105, 2);
      break;
    case 'exclusive': case 'parallel':
      body = `<path d="M${mx} 0 ${w} ${my} ${mx} ${h} 0 ${my}Z" ${style}/>`;
      more = `<path d="${type === 'exclusive' ? `M${mx-8} ${my-8}l16 16m0-16-16 16` : `M${mx-9} ${my}h18m-9-9v18`}" fill="none" stroke="#313747" stroke-width="3"/>`;
      text = glyph ? '' : labelLines(label, mx, h + 14, 105, 2);
      break;
    case 'lane':
      body = rect();
      more = `<rect x="0" y="0" width="31" height="${h}" fill="#e8eef7" stroke="${border}"/>`;
      text = glyph ? '' : `<g transform="translate(15 ${my}) rotate(-90)">${labelLines(label,0,0,h-15,1)}</g>`;
      break;
    case 'event':
      body = `<path d="M15 0H${w-15}L${w} ${my} ${w-15} ${h}H15L0 ${my}Z" ${style}/>`;
      break;
    case 'role': {
      body = circle();
      const chord = my*Math.sqrt(1-.75**2);
      more = `<path d="M${w/8} ${my-chord}V${my+chord}" stroke="${border}" fill="none"/>`;
      if (!glyph) text = labelLines(label,mx+w/24,my,w*.7,Math.max(1,Math.floor((h-8)/14)));
      break;
    }
    case 'xor': case 'and': case 'or':
      body = circle();
      text = `<text x="${mx}" y="${my}" text-anchor="middle" dominant-baseline="central" font-family="Arial" font-size="10">${type.toUpperCase()}</text>`;
      break;
    case 'document':
      body = `<path d="M0 0H${w}V${h-5}Q${w*.75} ${h-19} ${mx} ${h-5}T0 ${h-5}Z" ${style}/>`;
      break;
    case 'database': {
      const ry = h*.15, band = h*.066;
      body = `<path d="M0 ${ry}H${w}V${h-ry}a${mx} ${ry} 0 0 1 -${w} 0Z" ${style}/><ellipse cx="${mx}" cy="${ry}" rx="${mx}" ry="${ry}" ${style}/>`;
      more = `<path d="M0 ${ry+band}a${mx} ${ry} 0 0 0 ${w} 0 M0 ${ry+band*2}a${mx} ${ry} 0 0 0 ${w} 0" fill="none" stroke="${border}"/>`;
      if (!glyph) text = labelLines(label,mx,my+h*.12,w-15,Math.max(1,Math.floor(h*.55/14)));
      break;
    }
    case 'system':
      body = rect();
      more = `<path d="M9 0V${h}M${w-9} 0V${h}" stroke="${border}"/>`;
      break;
    case 'boundary':
      body = `<rect width="${w}" height="${h}" fill="transparent" stroke="#4677bf" stroke-dasharray="3 3"/>`;
      break;
    case 'function': case 'task': case 'subprocess':
      body = rect(9);
      if (type === 'function') more = `<path d="M0 12L12 0" fill="none" stroke="${border}"/>`;
      if (type === 'subprocess') more = `<path d="M${mx-5} ${h-13}h10v10h-10zm2 5h6m-3-3v6" stroke="${border}" fill="none"/>`;
      break;
    default:
      body = rect();
      if (type === 'activity' && !glyph) {
        more = `<text x="${w-8}" y="${h-7}" text-anchor="end" fill="#000" font-family="Arial" font-size="11">${escape(code)}</text>`;
      }
  }
  return body + more + text;
}
export function portPoint(n, {side,t}) {
  t = portStops(n,side).reduce((best,stop) => Math.abs(stop-t) < Math.abs(best-t) ? stop : best);
  if (n.type === 'process') {
    const axis = side === 'top' || side === 'bottom' ? 0 : 1;
    const cross = 1-axis;
    const hits = [];
    for (const polygon of [processFront,processBack]) {
      polygon.forEach((start,i) => {
        const end = polygon[(i+1)%polygon.length];
        if (start[axis] === end[axis] || t < Math.min(start[axis],end[axis]) || t > Math.max(start[axis],end[axis])) return;
        const fraction = (t-start[axis])/(end[axis]-start[axis]);
        hits.push(start[cross]+fraction*(end[cross]-start[cross]));
      });
    }
    const outline = side === 'left' || side === 'top' ? Math.min(...hits) : Math.max(...hits);
    return axis === 0 ? [n.x+n.w*t,n.y+n.h*outline] : [n.x+n.w*outline,n.y+n.h*t];
  }
  const across = t * 2 - 1;
  const radial = ['start','intermediate','end','xor','and','or','role'].includes(n.type) ?
    Math.sqrt(1-across**2) : ['exclusive','parallel'].includes(n.type) ? 1-Math.abs(across) : 1;
  if (side === 'left' || side === 'right') {
    const inset = n.type === 'event' ? 15*Math.abs(across) : n.w*(1-radial)/2;
    return [n.x + (side === 'left' ? inset : n.w-inset), n.y + n.h*t];
  }
  const inset = n.h*(1-radial)/2;
  return [n.x + n.w*t, n.y + (side === 'top' ? inset : n.h-inset)];
}
const facing = { left:[-1,0], right:[1,0], top:[0,-1], bottom:[0,1] };
export function orthogonal(start, end, fromSide, toSide) {
  const [dx,dy] = facing[fromSide];
  const [ex,ey] = facing[toSide];
  if ((dx && dy === 0 && ex === -dx && start[1] === end[1] && (end[0]-start[0])*dx >= 0) ||
      (dy && dx === 0 && ey === -dy && start[0] === end[0] && (end[1]-start[1])*dy >= 0)) return [start,end];
  const gap = Math.min(20, Math.max(6, Math.hypot(end[0]-start[0],end[1]-start[1])/4));
  const a = [start[0]+dx*gap,start[1]+dy*gap], b = [end[0]+ex*gap,end[1]+ey*gap];
  if (dx && ey) return [start,a,[b[0],a[1]],b,end];
  if (dy && ex) return [start,a,[a[0],b[1]],b,end];
  if (dx) {
    const x = dx === ex ? (dx > 0 ? Math.max(a[0],b[0]) : Math.min(a[0],b[0])) : (a[0]+b[0])/2;
    return [start,a,[x,a[1]],[x,b[1]],b,end];
  }
  const y = dy === ey ? (dy > 0 ? Math.max(a[1],b[1]) : Math.min(a[1],b[1])) : (a[1]+b[1])/2;
  return [start,a,[a[0],y],[b[0],y],b,end];
}
export const linePath = points => points.map((p,i) => (i ? 'L' : 'M') + p.join(' ')).join(' ');
export function roundedPath(points) {
  const clean = points.filter(([x,y],i) => !i || x !== points[i-1][0] || y !== points[i-1][1]);
  let path = 'M' + clean[0].join(' ');
  for (let i=1;i<clean.length-1;i++) {
    const [x,y] = clean[i], [ax,ay] = clean[i-1], [bx,by] = clean[i+1];
    const a = Math.hypot(ax-x,ay-y), b = Math.hypot(bx-x,by-y);
    const radius = Math.min(9,a/2,b/2);
    if ((ax === x && bx === x) || (ay === y && by === y)) { path += ` L${x} ${y}`; continue; }
    path += ` L${x+(ax-x)*radius/a} ${y+(ay-y)*radius/a} Q${x} ${y} ${x+(bx-x)*radius/b} ${y+(by-y)*radius/b}`;
  }
  return path + ' L' + clean.at(-1).join(' ');
}

function route(a, b, horizontal, side) {
  const ax = a.x+a.w/2, ay = a.y+a.h/2, bx = b.x+b.w/2, by = b.y+b.h/2;
  if (side === 'control') return [[ax,a.y+a.h],[ax,(a.y+a.h+b.y)/2],[bx,(a.y+a.h+b.y)/2],[bx,b.y]];
  if (side === 'mechanism') return [[ax,a.y],[ax,(a.y+b.y+b.h)/2],[bx,(a.y+b.y+b.h)/2],[bx,b.y+b.h]];
  if (horizontal) {
    const x1 = ax <= bx ? a.x+a.w : a.x, x2 = ax <= bx ? b.x : b.x+b.w;
    const middle = (x1+x2)/2;
    return [[x1,ay],[middle,ay],[middle,by],[x2,by]];
  }
  const y1 = ay <= by ? a.y+a.h : a.y, y2 = ay <= by ? b.y : b.y+b.h;
  const middle = (y1+y2)/2;
  return [[ax,y1],[ax,middle],[bx,middle],[bx,y2]];
}
const defs = '<defs><marker id="arrow" markerWidth="7" markerHeight="7" refX="6.5" refY="3.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 7 3.5 0 7Z" fill="#536176"/></marker><marker id="idef-arrow" markerWidth="8" markerHeight="7" refX="7.5" refY="3.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 8 3.5 0 7Z" fill="#4677bf"/></marker><marker id="open-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M1 1 7 4 1 7Z" fill="white" stroke="#536176"/></marker></defs>';
function idefFrame(d) {
  const {w,h,footer} = idefSheet;
  const base = d.frameOrigin ?? idefSheet;
  const boxes = d.nodes.filter(n => n.type !== 'boundary').slice();
  for (const edge of d.edges) for (const end of [edge.fromFree,edge.toFree]) {
    if (end && !end.frame) boxes.push({x:end.x,y:end.y,w:0,h:0});
  }
  const x = Math.min(base.x,...boxes.map(n => n.x-24)), y = Math.min(base.y,...boxes.map(n => n.y-24));
  const scale = Math.max(1,(base.x+w-x)/w,(base.y+h-y)/h,
    ...boxes.map(n => Math.max((n.x+n.w+24-x)/w,(n.y+n.h+footer+24-y)/h)));
  return {x,y,w:w*scale,h:h*scale,footer:footer*scale};
}
export function framePoint(f,side,t) {
  return {left:[f.x,f.y+(f.h-f.footer)*t],right:[f.x+f.w,f.y+(f.h-f.footer)*t],
    top:[f.x+f.w*t,f.y],bottom:[f.x+f.w*t,f.y+f.h-f.footer]}[side];
}
function sheet(d,f,transparent = false) {
  const {x,y,w,h,footer} = f, foot = y+h-footer, scale = w/idefSheet.w;
  const node = 125.507*scale, title = 615.488*scale, textY = foot+footer*.71;
  return `<g font-family="Calibri, Arial, sans-serif" font-size="${12*scale}" fill="#0e4a65">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${transparent ? 'none' : '#fff'}" stroke="#0e4a65" stroke-width=".5"/>
    <path data-frame-handle="true" d="M${x} ${foot}h${w}v${footer}h-${w}Z" fill="#e8eef7" stroke="#0e4a65" stroke-width=".5"/>
    <path d="M${x+node} ${foot}v${footer} M${x+node+title} ${foot}v${footer}" stroke="#0e4a65" stroke-width=".5"/>
    <g pointer-events="none">
    <text x="${x+2*scale}" y="${textY}">NODE:</text>
    <text x="${x+node*.55}" y="${textY}" text-anchor="middle">${idefPage(d)}</text>
    <text x="${x+node+2*scale}" y="${textY}">TITLE:</text>
    <text x="${x+node+title/2}" y="${textY}" text-anchor="middle">${escape(d.title.length > 78 ? d.title.slice(0,77)+'…' : d.title)}</text>
    <text x="${x+node+title+2*scale}" y="${textY}">NO.:</text>
    <text x="${x+w-23*scale}" y="${textY}" text-anchor="middle">1.0</text>
    </g>
  </g>`;
}
const centered = side => ({side,t:.5});
function simplifyRoute(points) {
  const result = [];
  for (const point of points) {
    const b = result.at(-1), a = result.at(-2);
    if (b && b[0] === point[0] && b[1] === point[1]) continue;
    if (a && [0,1].some(axis => a[axis] === b[axis] && b[axis] === point[axis] &&
        (b[1-axis]-a[1-axis])*(point[1-axis]-b[1-axis]) >= 0)) result.pop();
    result.push(point);
  }
  return result.length > 1 ? result : [result[0],result[0]];
}
function approach(point,side,next) {
  const [dx,dy] = facing[side], [x,y] = point;
  const forward = (next[0]-x)*dx+(next[1]-y)*dy;
  const offset = (next[0]-x)*dy-(next[1]-y)*dx;
  if (forward >= 0 && offset === 0) return [point];
  if (offset === 0) {
    const stub = [x+12*dx,y+12*dy];
    return [point,stub];
  }
  const lead = Math.max(12,forward);
  const stub = [x+lead*dx,y+lead*dy];
  return [point,stub,dx ? [stub[0],next[1]] : [next[0],stub[1]]];
}
export function orgGeometry(d,e,byId = new Map(d.nodes.map(n => [n.id,n]))) {
  const a = byId.get(e.from), b = byId.get(e.to);
  const below = a.y+a.h/2 <= b.y+b.h/2;
  const from = e.fromPort ?? centered(below ? 'bottom' : 'top');
  const to = e.toPort ?? centered(below ? 'top' : 'bottom');
  const start = portPoint(a,from), end = portPoint(b,to);
  const via = e.waypoints?.map(({x,y}) => [x,y]);
  const points = via?.length
    ? [...approach(start,from.side,via[0]),...via,...approach(end,to.side,via.at(-1)).reverse()]
    : e.fromPort || e.toPort ? orthogonal(start,end,from.side,to.side) : route(a,b,false,e.kind);
  return {from,to,points:simplifyRoute(points)};
}
export function moveOrgSegment(points,index,coordinate) {
  const originalA = points[index], originalB = points[index+1];
  const fixed = originalA[0] === originalB[0] ? 0 : 1, along = 1-fixed;
  if (originalA[fixed] === coordinate) return points;
  const prefix = points.slice(0,index), suffix = points.slice(index+2);
  const a = originalA.slice(), b = originalB.slice();
  const lead = Math.min(18,Math.abs(b[along]-a[along])/3)*Math.sign(b[along]-a[along]);
  if (index === 0) {
    a[along] += lead;
    prefix.push(originalA,a.slice());
  }
  if (index === points.length-2) {
    b[along] -= lead;
    suffix.unshift(b.slice(),originalB);
  }
  a[fixed] = b[fixed] = coordinate;
  return simplifyRoute([...prefix,a,b,...suffix]);
}
export function idefGeometry(d,e,byId = new Map(d.nodes.map(n => [n.id,n])),frame = idefFrame(d)) {
  const incoming = e.kind === 'output' ? 'left' : idefSide[e.kind];
  const position = name => {
    const free = e[name+'Free'], isFrom = name === 'from';
    if (free?.frame) return {xy:framePoint(frame,free.frame,free.t),side:oppositeSide[free.frame]};
    if (free) return {xy:[free.x,free.y],side:free.side};
    const n = byId.get(e[name]);
    if (n.type !== 'boundary') {
      const port = e[name+'Port'] ?? centered(isFrom ? 'right' : incoming);
      return {xy:portPoint(n,port),side:port.side};
    }
    const side = isFrom ? incoming : 'right';
    const t = side === 'top' || side === 'bottom' ? (n.x+n.w/2-frame.x)/frame.w :
      (n.y+n.h/2-frame.y)/(frame.h-frame.footer);
    return {xy:framePoint(frame,side,Math.max(0,Math.min(1,t))),side:oppositeSide[side]};
  };
  const from = position('from'), to = position('to');
  const via = e.waypoints?.map(({x,y}) => [x,y]);
  const points = via?.length
    ? [...approach(from.xy,from.side,via[0]),...via,...approach(to.xy,to.side,via.at(-1)).reverse()]
    : orthogonal(from.xy,to.xy,from.side,to.side);
  return { from,to,points:simplifyRoute(points) };
}
function labelPosition(points, offset) {
  let segment = [points[0],points[1]], length = -1;
  for (let i=1;i<points.length;i++) {
    const prev = points[i-1], point = points[i];
    const distance = Math.hypot(prev[0]-point[0],prev[1]-point[1]);
    if (distance > length) { segment = [prev,point]; length = distance; }
  }
  const [[x1,y1],[x2,y2]] = segment;
  return [(x1+x2)/2+(offset?.x ?? 0),(y1+y2)/2-7+(offset?.y ?? 0)];
}
function edgePoints(d,e,byId,frame) {
  if (d.notation === 'idef0') return idefGeometry(d,e,byId,frame).points;
  if (d.notation === 'org') return orgGeometry(d,e,byId).points;
  const a=byId.get(e.from), b=byId.get(e.to);
  const horizontal = d.notation === 'bpmn' || (d.notation === 'epc' && (e.kind === 'association' || Object.hasOwn(epcRoleKinds,e.kind)));
  const aFirst = horizontal ? a.x+a.w/2 <= b.x+b.w/2 : a.y+a.h/2 <= b.y+b.h/2;
  const from = e.fromPort ?? centered(horizontal ? aFirst ? 'right' : 'left' : aFirst ? 'bottom' : 'top');
  const to = e.toPort ?? centered(horizontal ? aFirst ? 'left' : 'right' : aFirst ? 'top' : 'bottom');
  return e.fromPort || e.toPort || a.type === 'process' || b.type === 'process' ?
    orthogonal(portPoint(a,from),portPoint(b,to),from.side,to.side) : route(a,b,horizontal,e.kind);
}
const edgeLabel = (d,e) => e.label || (d.notation === 'epc' ? epcRoleKinds[e.kind] : '') || '';
export function renderGraph(d, selected = null, linkFrom = null, transparent = false, fitLabels = false) {
  const byId = new Map(d.nodes.map(n => [n.id,n]));
  const idef = d.notation === 'idef0';
  const frame = idef ? idefFrame(d) : null;
  const connectedBoundaries = new Set(d.edges.flatMap(e => [e.from,e.to]).filter(id => byId.get(id)?.type === 'boundary'));
  const node = (n) => {
    if (connectedBoundaries.has(n.id)) return '';
    const drawing = n.type === 'activity' && idef ? {...n,code:idefPage(d) === 'A-0' ? '0' : n.code.split('.').at(-1)} : n;
    return `<g class="node" data-node="${n.id}" data-type="${n.type}" transform="translate(${n.x} ${n.y})">${shape(drawing, n.id === selected || n.id === linkFrom,false,fitLabels)}${n.id === selected ? `<rect x="-4" y="-4" width="${n.w+8}" height="${n.h+8}" fill="none" stroke="#7788e8" stroke-dasharray="3 3" pointer-events="none"/>` : ''}</g>`;
  };
  const edge = (e) => {
    const points = edgePoints(d,e,byId,frame);
    const path = idef ? roundedPath(points) : linePath(points);
    const dashed = e.kind === 'association' ? '2 4' : ['functional','message'].includes(e.kind) ? '6 4' : '';
    const roleLink = d.notation === 'epc' && Object.hasOwn(epcRoleKinds,e.kind);
    const marker = d.notation === 'org' || e.kind === 'association' || roleLink ? '' : ` marker-end="url(#${idef ? 'idef-arrow' : e.kind === 'message' ? 'open-arrow' : 'arrow'})"`;
    const [x,y] = labelPosition(points,e.labelOffset);
    const stroke = selected === e.id ? '#4355d4' : idef ? '#4677bf' : d.notation === 'org' || roleLink ? '#000000' : '#536176';
    const label = edgeLabel(d,e);
    return `<g class="edge" data-edge="${e.id}"><path d="${path}" fill="none" stroke="transparent" stroke-width="13"/><path d="${path}" fill="none" stroke="${stroke}" stroke-width="${selected === e.id ? 2.4 : idef ? .95 : 1.25}" stroke-dasharray="${dashed}"${marker}/>${label ? `<text ${idef ? 'data-edge-label="true"' : ''} x="${x}" y="${y}" text-anchor="middle" font-family="Arial" font-size="11" fill="#000" paint-order="stroke" stroke="#fff" stroke-width="4">${escape(label)}</text>` : ''}</g>`;
  };
  const edges = d.edges.map(edge).join('');
  const groups = d.nodes.filter(n => n.type === 'vadGroup').sort((a,b) => b.w*b.h-a.w*a.h);
  const containers = [...d.nodes.filter(n => n.type === 'lane'),...groups].map(node).join('');
  const nodes = d.nodes.filter(n => n.type !== 'lane' && n.type !== 'vadGroup').map(node).join('');
  return defs + (frame ? sheet(d,frame,transparent) : '') + containers + (idef ? nodes+edges : edges+nodes);
}
function nodeBounds(d) {
  if (!d.nodes.length) return { x: 0, y: 0, w: 800, h: 540 };
  const x = Math.min(...d.nodes.map(n => n.x-24)), y = Math.min(...d.nodes.map(n => n.y-16));
  return { x, y, w: Math.max(...d.nodes.map(n => n.x+n.w+24))-x, h: Math.max(...d.nodes.map(n => n.y+n.h+38))-y };
}
export function bounds(d) {
  if (d.notation === 'idef0') return idefFrame(d);
  const b = nodeBounds(d);
  if (d.notation !== 'org' || !d.edges.some(e => e.waypoints?.length)) return b;
  const byId = new Map(d.nodes.map(n => [n.id,n]));
  let x = b.x, y = b.y, right = b.x+b.w, bottom = b.y+b.h;
  for (const e of d.edges.filter(e => e.waypoints?.length)) {
    for (const [px,py] of orgGeometry(d,e,byId).points) {
      x = Math.min(x,px-18); y = Math.min(y,py-18);
      right = Math.max(right,px+18); bottom = Math.max(bottom,py+18);
    }
  }
  return {x,y,w:right-x,h:bottom-y};
}
export function exportBounds(d) {
  let {x,y,w,h} = bounds(d);
  const idef = d.notation === 'idef0', byId = new Map(d.nodes.map(n => [n.id,n]));
  const frame = idef ? idefFrame(d) : null;
  let right = x+w, bottom = y+h;
  const include = (left,top,r,b) => {
    x = Math.min(x,left); y = Math.min(y,top);
    right = Math.max(right,r); bottom = Math.max(bottom,b);
  };
  if (idef) {
    include(frame.x-1,frame.y-1,frame.x+frame.w+1,frame.y+frame.h+1);
    const connected = new Set(d.edges.flatMap(e => [e.from,e.to]));
    for (const n of d.nodes.filter(n => n.type !== 'boundary' || !connected.has(n.id))) {
      include(n.x-8,n.y-8,n.x+n.w+8,n.y+n.h+8);
    }
  }
  for (const n of d.nodes.filter(n => ['start','intermediate','end','data','exclusive','parallel'].includes(n.type))) {
    const halfWidth = 68, center = n.x+n.w/2;
    include(center-halfWidth,n.y+n.h,center+halfWidth,n.y+n.h+38);
  }
  for (const e of d.edges) {
    const points = edgePoints(d,e,byId,frame), label = edgeLabel(d,e);
    for (const [px,py] of points) include(px-8,py-8,px+8,py+8);
    if (label) {
      const [lx,ly] = labelPosition(points,e.labelOffset), halfWidth = label.length*5.5+6;
      include(lx-halfWidth,ly-14,lx+halfWidth,ly+5);
    }
  }
  return {x,y,w:right-x,h:bottom-y};
}
export function toSVG(d,{background = 'white',width,height,fitLabels = false} = {}) {
  const {x,y,w,h} = exportBounds(d), transparent = background === 'transparent';
  const outputWidth = width ?? Math.ceil(w), outputHeight = height ?? Math.ceil(h);
  if (![outputWidth,outputHeight].every(v => Number.isFinite(v) && v > 0)) throw new Error('Некорректный размер изображения.');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${outputWidth}" height="${outputHeight}" viewBox="${x} ${y} ${w} ${h}"${transparent ? '' : ' style="background-color:#fff"'}><title>${escape(d.title)}</title>${transparent ? '' : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="white"/>`}${renderGraph(d,null,null,transparent,fitLabels)}</svg>`;
}
