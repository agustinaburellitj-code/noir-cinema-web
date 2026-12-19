/* Canvas regression harness: run with node --test tests/test_auditorium.js. */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync,writeFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');
const source=readFileSync(resolve(__dirname,'../app/static/js/auditorium.js'),'utf8');
function fixture({w=900,h=570}={}) {
  const element=()=>({hidden:true,style:{},events:{},addEventListener(name,fn){this.events[name]=fn;}});
  const plan=element(), scene=element(), controls=element(), preview=element(), orbit=element(), canvas=element(), caption=element(), hint=element();
  preview.firstChild={textContent:''};
  const modes=['3d','plan'].map(name=>({dataset:{roomMode:name},setAttribute(k,v){this[k]=v;}}));
  controls.querySelectorAll=()=>modes;
  const form=element(), seats=[];
  const rows=Array.from({length:6},(_,r)=>({querySelectorAll(){return seats.slice(r*8,r*8+8);}}));
  for(let r=0;r<6;r++)for(let c=0;c<8;c++){
    const input={dataset:{seatCode:String.fromCharCode(65+r)+(c+1),seatId:String(r*8+c+1)},checked:false,disabled:(r+c)%5===0,dispatchEvent(e){form.events.change({target:this});}};
    seats.push(input);
  }
  plan.querySelectorAll=()=>rows;
  form.querySelector=q=>({'[data-room-scene]':scene,'[data-room-canvas]':canvas,'[data-room-plan]':plan,'[data-auditorium-controls]':controls,'[data-room-preview]':preview,'[data-room-orbit]':orbit,'[data-room-caption]':caption,'[data-room-hint]':hint}[q]);
  const queues=new Map();let id=0, now=1, observer;
  let svg=[], paths=[], path=[];
  function safe(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');}
  const ctx={setTransform(){},createRadialGradient(){return {addColorStop(){}}},fillRect(){svg=['<rect width="100%" height="100%" fill="#100e0c"/>'];paths=[];},beginPath(){path=[];},moveTo(x,y){path.push([x,y]);},lineTo(x,y){path.push([x,y]);},closePath(){},arc(x,y,r){path=[[x-r,y],[x,y-r],[x+r,y],[x,y+r]];},fill(){assert.ok(path.every(p=>p.every(Number.isFinite)));paths.push({path:[...path],color:this.fillStyle});svg.push(`<polygon points="${path.map(p=>p.join(',')).join(' ')}" fill="${this.fillStyle}"/>`);},stroke(){},fillText(text,x,y){assert.ok(Number.isFinite(x)&&Number.isFinite(y));svg.push(`<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" style="font:${this.font}" fill="${this.fillStyle}">${safe(text)}</text>`);}};
  canvas.getContext=()=>ctx;canvas.getBoundingClientRect=()=>({left:0,top:0,width:w,height:h});canvas.setPointerCapture=()=>{};
  const window={matchMedia:()=>({matches:true}),addEventListener(){},devicePixelRatio:1};
  runInNewContext(source,{document:{querySelector:()=>form},window,performance:{now:()=>now},requestAnimationFrame(fn){queues.set(++id,fn);return id;},cancelAnimationFrame(i){queues.delete(i);},MutationObserver:class{constructor(fn){observer=fn;}observe(){}},ResizeObserver:class{observe(){}},Event:class{},Math});
  function flush(){for(let j=0;j<8 && queues.size;j++){const q=[...queues.values()];queues.clear();now+=100;q.forEach(fn=>fn(now));}}
  function clickMode(name){controls.events.click({target:{closest:()=>modes.find(x=>x.dataset.roomMode===name)}});flush();}
  function choose(i){seats[i].checked=true;form.events.change({target:seats[i]});flush();}
  flush();
  return {seats,scene,plan,controls,preview,caption,orbit,clickMode,choose,canvas,flush,
    previewClick(){preview.events.click();flush();},refresh(){observer();flush();},
    get paths(){return paths;},
    save(file){writeFileSync(file,`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${svg.join('')}</svg>`);}
  };
}
test('room draws actual seats and preserves a native keyboard plan',()=>{
  const f=fixture();assert.equal(f.scene.hidden,false);assert.equal(f.plan.hidden,true);assert.ok(f.paths.length>1000);
  f.clickMode('plan');assert.equal(f.plan.hidden,false);assert.equal(f.scene.hidden,true);
  f.choose(3);assert.equal(f.preview.disabled,false);assert.equal(f.seats[3].checked,true);
  f.clickMode('3d');assert.equal(f.plan.hidden,true);assert.match(f.caption.textContent,/A4/);
});
test('selected seat enables preview and losing availability returns to room without invalid selection',()=>{
  const f=fixture();assert.equal(f.preview.disabled,true);f.choose(17);
  f.previewClick();assert.match(f.caption.textContent,/Vista aproximada desde C2/);assert.equal(f.orbit.hidden,true);
  f.seats[17].checked=false;f.seats[17].disabled=true;f.refresh();
  assert.equal(f.preview.disabled,true);assert.equal(f.orbit.hidden,false);
});
test('3D hit testing selects an actual available native input and updates selection',()=>{
  const f=fixture(), candidates=f.paths.filter(p=>p.color==='#b2916c');
  let selected=false;
  // A visible seat-top polygon may be partly hidden by its neighbor; try center points.
  for(const item of candidates.reverse()){
    const x=item.path.reduce((s,p)=>s+p[0],0)/item.path.length,y=item.path.reduce((s,p)=>s+p[1],0)/item.path.length;
    if(x<0||x>900||y<0||y>570)continue;
    const e={button:0,pointerId:1,clientX:x,clientY:y};
    f.canvas.events.pointerdown(e);f.canvas.events.pointerup(e);f.flush();
    if(f.seats.some(s=>s.checked)){selected=true;break;}
  }
  assert.equal(selected,true);assert.equal(f.seats.filter(s=>s.checked).length,1);assert.ok(f.seats.every(s=>!s.checked||!s.disabled));
});
if(process.env.NOIR_RENDER_DIR){
  const f=fixture();f.save(process.env.NOIR_RENDER_DIR+'/room-overview.svg');f.choose(17);f.previewClick();f.save(process.env.NOIR_RENDER_DIR+'/room-pov.svg');
  fixture({w:360,h:380}).save(process.env.NOIR_RENDER_DIR+'/room-mobile.svg');
}
