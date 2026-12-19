/*
 * NOIR's lightweight perspective auditorium. Geometry is built from the real
 * HTML seat inputs, not from a second availability model. The original POST,
 * keyboard plan and seat_selection.js remain the reservation authority.
 */
(() => {
  const form = document.querySelector('[data-seat-selector]');
  if (!form) return;
  const scene = form.querySelector('[data-room-scene]');
  const canvas = form.querySelector('[data-room-canvas]');
  const plan = form.querySelector('[data-room-plan]');
  const controls = form.querySelector('[data-auditorium-controls]');
  if (!scene || !canvas || !plan || !controls) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const preview = form.querySelector('[data-room-preview]');
  const orbit = form.querySelector('[data-room-orbit]');
  const caption = form.querySelector('[data-room-caption]');
  const hint = form.querySelector('[data-room-hint]');
  const modes = [...controls.querySelectorAll('[data-room-mode]')];
  const rows = [...plan.querySelectorAll('.chair-row')].map(row => [...row.querySelectorAll('[data-seat-id]')]).filter(row => row.length);
  if (!rows.length) return;
  const longest = Math.max(...rows.map(row => row.length));
  // Large or irregular auditoriums still have the original native plan.
  if (longest > 22 || rows.length > 18 || rows.reduce((n, row) => n + row.length, 0) > 160) return;
  const rowsCount = rows.length;
  const spacing = 1.12, rowSpacing = 1.46, rise = .26;
  const half = longest * spacing / 2 + 1.40;
  const end = (rowsCount - 1) * rowSpacing + 1.2;
  const seats = rows.flatMap((row, r) => row.map((input, i) => ({
    input, r, x:(i-(row.length-1)/2)*spacing, y:r*rise, z:r*rowSpacing,
    code:input.dataset.seatCode
  })));
  const screenZ = -3.15;
  const screenHalf = Math.max(2.0, half - .75);
  const target = [0, Math.max(.15,rowsCount*rise*.4), (end+screenZ)/2];
  const scale = Math.max(half*.85,(end-screenZ)*.43,3.7);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let angle = 0, mode = '3d', lastSelected = null, activeSeat = null;
  let hovered = null, hits = [], width = 1, height = 1, frame = 0, tween = 0, drag = null;
  let camera = defaultCamera();
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const sub = (a,b) => a.map((v,i)=>v-b[i]);
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit = a => {const n=Math.hypot(...a)||1;return a.map(v=>v/n);};
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
  function defaultCamera() {
    const d = scale * 2.25;
    return {eye:[Math.sin(angle)*d, scale*2.45, target[2]+Math.cos(angle)*d], look:[...target], perspective:1};
  }
  function seatCamera(seat) {
    return {eye:[seat.x, seat.y+1.52, seat.z+.08],look:[0,2.22,screenZ],perspective:0};
  }
  function requestDraw() {
    if (!frame && mode !== 'plan') frame = requestAnimationFrame(() => {frame=0; draw();});
  }
  function transition(to) {
    cancelAnimationFrame(tween);
    const from = camera, start = performance.now(), duration = reduced.matches ? 0 : 720;
    function step(now) {
      const t=duration?clamp((now-start)/duration,0,1):1, e=t*t*(3-2*t);
      const lerp=(a,b)=>a.map((v,i)=>v+(b[i]-v)*e);
      camera={eye:lerp(from.eye,to.eye),look:lerp(from.look,to.look),perspective:from.perspective+(to.perspective-from.perspective)*e};
      requestDraw();
      if(t<1)tween=requestAnimationFrame(step);
    }
    tween=requestAnimationFrame(step);
  }
  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    width=rect.width; height=rect.height;
    const dpr=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.round(width*dpr); canvas.height=Math.round(height*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    requestDraw();
  }
  function selection() {return seats.filter(s=>s.input.checked&&!s.input.disabled);}
  function updateControls() {
    const picked=selection();
    if (!picked.includes(lastSelected)) lastSelected=picked.at(-1)||null;
    preview.disabled=!lastSelected && mode!=='pov';
    preview.firstChild.textContent=mode==='pov'?'Volver a la sala ':'Vista desde mi butaca ';
    if(mode==='pov' && !picked.includes(activeSeat)){setMode('3d');return;}
    if(mode==='pov'){caption.textContent='Vista aproximada desde '+activeSeat.code;hint.textContent='Representación virtual de la sala';}
    else {caption.textContent=hovered?('Butaca '+hovered.code+' · '+(hovered.input.disabled?'No disponible':hovered.input.checked?'Seleccionada':'Disponible')):(picked.length?picked.map(s=>s.code).join(' · ')+' seleccionada'+(picked.length>1?'s':''):'Elegí una butaca en la sala');hint.textContent='Arrastrá para girar · tocá una butaca para elegirla';}
    requestDraw();
  }
  function setMode(next) {
    if(next==='pov'&&!lastSelected)return;
    mode=next; hovered=null;
    plan.hidden=next!=='plan'; scene.hidden=next==='plan';
    orbit.hidden=next==='pov';
    modes.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.roomMode===(next==='plan'?'plan':'3d'))));
    if(next==='pov'){activeSeat=lastSelected;transition(seatCamera(activeSeat));}
    else if(next==='3d'){activeSeat=null;transition(defaultCamera());}
    if(next!=='plan')resize();
    updateControls();
  }
  // A painter's algorithm with near-plane clipping and real perspective.
  function draw() {
    if(mode==='plan')return;
    const bg=ctx.createRadialGradient(width*.5,height*.38,0,width*.5,height*.50,Math.max(width,height)*.68);
    bg.addColorStop(0,'#30231a');bg.addColorStop(.55,'#100f0e');bg.addColorStop(1,'#070707');
    ctx.fillStyle=bg;ctx.fillRect(0,0,width,height);
    const forward=unit(sub(camera.look,camera.eye)), right=unit(cross(forward,[0,1,0])), up=cross(right,forward);
    let focal= Math.min(width*1.11,height*1.35)*camera.perspective + Math.min(width*.88,height*1.02)*(1-camera.perspective);
    const cy=height*(.49+.035*camera.perspective);
    const cameraPoint=p=>{const v=sub(p,camera.eye);return [dot(v,right),dot(v,up),dot(v,forward)];};
    const project=p=>[width/2+p[0]*focal/p[2],cy-p[1]*focal/p[2]];
    // Keep the entire screen in frame in the seated view, even from a near edge seat.
    if (mode==='pov' && camera.perspective<.99) {
      const corners=[[-screenHalf,.82,screenZ],[screenHalf,.82,screenZ],[-screenHalf,.82+Math.min(3,screenHalf*1.125),screenZ],[screenHalf,.82+Math.min(3,screenHalf*1.125),screenZ]].map(cameraPoint);
      if(corners.every(p=>p[2]>.15)){
        const hx=Math.max(...corners.map(p=>Math.abs(p[0]/p[2]))),hy=Math.max(...corners.map(p=>Math.abs(p[1]/p[2])));
        const fit=Math.min(focal,width*.44/Math.max(.01,hx),height*.40/Math.max(.01,hy));
        focal=focal*camera.perspective+fit*(1-camera.perspective);
      }
    }
    const near=.13;
    function clip(points){
      const out=[];
      for(let i=0;i<points.length;i++){
        const a=points[i],b=points[(i+1)%points.length],ina=a[2]>=near,inb=b[2]>=near;
        if(ina)out.push(a);
        if(ina!==inb){const t=(near-a[2])/(b[2]-a[2]);out.push(a.map((v,j)=>v+(b[j]-v)*t));}
      }
      return out;
    }
    let faces=[];
    const quad=(verts,color,seat=null,stroke=null)=>{
      const pp=clip(verts.map(cameraPoint));
      if(pp.length<3)return;
      faces.push({path:pp.map(project),depth:pp.reduce((n,v)=>n+v[2],0)/pp.length,color,seat,stroke});
    };
    const box=(x,y,z,w,h,d,colors,seat=null)=>{
      const l=x-w/2,r=x+w/2,b=z-d/2,f=z+d/2,t=y+h;
      quad([[l,y,b],[r,y,b],[r,t,b],[l,t,b]],colors[0],seat);
      quad([[r,y,f],[l,y,f],[l,t,f],[r,t,f]],colors[1],seat);
      quad([[l,y,f],[l,y,b],[l,t,b],[l,t,f]],colors[2],seat);
      quad([[r,y,b],[r,y,f],[r,t,f],[r,t,b]],colors[2],seat);
      quad([[l,t,b],[r,t,b],[r,t,f],[l,t,f]],colors[3],seat);
    };
    // Bevelled upholstered solids. Each ring is curved in its own plane;
    // top/bottom and side faces catch different warm highlights.
    const rounded=(cx,cy,w,h,r)=>{
      const points=[];
      for(const [sx,sy,start] of [[1,1,0],[-1,1,Math.PI/2],[-1,-1,Math.PI],[1,-1,Math.PI*1.5]]){
        const segments=seats.length>80?1:3;
        for(let k=0;k<=segments;k++){
          const a=start+k*Math.PI/(2*segments);
          points.push([cx+sx*(w/2-r)+Math.cos(a)*r,cy+sy*(h/2-r)+Math.sin(a)*r]);
        }
      }
      return points;
    };
    const padded=(x,y,z,w,h,d,palette,seat,back=false)=>{
      const thick=back?d:h, planeH=back?h:d, planeY=back?y+h/2:z;
      const center=back?z:y+h/2, bevel=Math.min(.052,thick*.29), radius=Math.min(.12,w*.18,planeH*.24);
      const slice=(offset,shrink)=>rounded(x,planeY,w-shrink*2,planeH-shrink*2,Math.max(.025,radius-shrink*.5)).map(([a,b])=>back?[a,b,center+offset]:[a,center+offset,b]);
      const rings=[slice(-thick/2,bevel),slice(-thick/2+bevel,0),slice(thick/2-bevel,0),slice(thick/2,bevel)];
      quad(rings[0],palette[0],seat);
      for(let j=0;j<3;j++)for(let i=0;i<rings[j].length;i++){
        const k=(i+1)%rings[j].length;
        // Flat center band, contrasting bevels and softly alternating side facets.
        const tone=j===1?palette[2]:(i<8?palette[3]:palette[0]);
        quad([rings[j][i],rings[j][k],rings[j+1][k],rings[j+1][i]],tone,seat);
      }
      quad(rings[3],back?palette[1]:palette[3],seat);
    };
    function paint(list, pick=false) {
      list.sort((a,b)=>b.depth-a.depth);
      for(const face of list){
        if(face.text){
          ctx.fillStyle=face.color;ctx.font=face.font;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(face.text,...face.at);
          continue;
        }
        ctx.beginPath();face.path.forEach((p,i)=>i?ctx.lineTo(...p):ctx.moveTo(...p));ctx.closePath();
        ctx.fillStyle=face.color;ctx.fill();
        if(face.stroke){ctx.strokeStyle=face.stroke;ctx.lineWidth=1;ctx.stroke();}
        if(pick && face.seat)hits.push({seat:face.seat,path:face.path});
      }
    }
    hits=[];
    // Stepped carpet and warm aisle lighting.
    for(let r=0;r<rowsCount;r++){
      const y=r*rise,z=r*rowSpacing, front=z-.73, back=z+.73;
      quad([[-half,y,front],[half,y,front],[half,y,back],[-half,y,back]],r%2?'#281f1a':'#30241c');
      if(r)quad([[-half,y-rise,front],[half,y-rise,front],[half,y,front],[-half,y,front]],'#18130f');
      for(const sign of [-1,1]){
        const x=sign*(half-.46);
        quad([[x-.35,y+.018,front+.025],[x+.35,y+.018,front+.025],[x+.35,y+.018,front+.06],[x-.35,y+.018,front+.06]],'#be9460');
      }
    }
    quad([[-half,0,screenZ],[half,0,screenZ],[half,0,-.73],[-half,0,-.73]],'#1d1713');
    const wallHeight=3.9;
    quad([[-half,0,screenZ],[half,0,screenZ],[half,wallHeight,screenZ],[-half,wallHeight,screenZ]],'#13100e');
    // Side wall heights are lower in the overview so the model reads like an open architectural cutaway.
    const wallTop=wallHeight*(1-camera.perspective*.59);
    for(const sign of [-1,1]){
      const x=sign*half;
      quad([[x,0,screenZ],[x,(rowsCount-1)*rise,end],[x,(rowsCount-1)*rise+wallTop,end],[x,wallTop,screenZ]],'#211a16');
      for(let r=0;r<rowsCount;r++){
        const y=r*rise, z=r*rowSpacing, sx=x-sign*.013;
        quad([[sx,y+.1,z-.56],[sx,y+wallTop*.80,z-.11],[sx,y+wallTop*.80,z+.11],[sx,y+.1,z+.56]],'#513722');
        quad([[sx-sign*.006,y+.13,z-.27],[sx-sign*.006,y+wallTop*.78,z],[sx-sign*.006,y+.13,z+.27]],'#977044');
        quad([[sx-sign*.012,y+wallTop*.76,z-.055],[sx-sign*.012,y+wallTop*.86,z-.055],[sx-sign*.012,y+wallTop*.86,z+.055],[sx-sign*.012,y+wallTop*.76,z+.055]],'#ead0a0');
      }
    }
    // Projector screen, framed by a soft champagne-lit proscenium.
    const screenY=.82,screenHeight=Math.min(3.0,screenHalf*1.125);
    quad([[-screenHalf-.17,screenY-.17,screenZ+.018],[screenHalf+.17,screenY-.17,screenZ+.018],[screenHalf+.17,screenY+screenHeight+.17,screenZ+.018],[-screenHalf-.17,screenY+screenHeight+.17,screenZ+.018]],'#5d4c37');
    quad([[-screenHalf,screenY,screenZ+.032],[screenHalf,screenY,screenZ+.032],[screenHalf,screenY+screenHeight,screenZ+.032],[-screenHalf,screenY+screenHeight,screenZ+.032]],'#d9d5cc');
    paint(faces);
    // Local pools of diffuse amber light soften the cutaway without using a flat picture.
    for(const sign of [-1,1])for(let r=0;r<rowsCount;r++){
      const lamp=cameraPoint([sign*(half-.07),r*rise+wallTop*.80,r*rowSpacing]);
      if(lamp[2]<near)continue;
      const at=project(lamp),radius=clamp(focal/lamp[2]*.55,10,95);
      if(at[0]<-radius||at[0]>width+radius||at[1]<-radius||at[1]>height+radius)continue;
      const glow=ctx.createRadialGradient(at[0],at[1],0,at[0],at[1],radius);
      glow.addColorStop(0,'#e5bc7c55');glow.addColorStop(.25,'#c18e4835');glow.addColorStop(1,'#a9732900');
      ctx.fillStyle=glow;ctx.beginPath();ctx.arc(at[0],at[1],radius,0,Math.PI*2);ctx.fill();
    }
    const screenCenter=cameraPoint([0,screenY+screenHeight*.5,screenZ+.04]);
    if(screenCenter[2]>near){
      const at=project(screenCenter);ctx.fillStyle='#6c6459';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`${clamp(focal/screenCenter[2]*.16,8,18)}px sans-serif`;ctx.fillText('P A N T A L L A',...at);
    }
    faces=[];
    const colors={
      available:['#6b503b','#957254','#4c3527','#b2916c'],
      chosen:['#ab854d','#d7b880','#927044','#f1d5a2'],
      unavailable:['#272724','#383631','#201f1c','#55514a'],
      hover:['#93704b','#b89770','#6a5035','#d9ba89'],
    };
    for(const seat of seats){
      const {x,y,z,input}=seat;
      if(mode==='pov' && seat===activeSeat && camera.perspective<.32)continue;
      const selected=input.checked&&!input.disabled;
      const palette=input.disabled?colors.unavailable:selected?colors.chosen:seat===hovered?colors.hover:colors.available;
      const base=['#29241f','#302923','#1c1916','#4b4236'];
      box(x,y+.02,z,.88,.29,.88,base,seat);
      // Wide cushion, high rounded-looking (bevelled) back, independent armrests.
      padded(x,y+.29,z-.13,.81,.20,.67,palette,seat);
      padded(x,y+.40,z+.32,.83,.58,.25,palette,seat,true);
      box(x-.46,y+.23,z-.035,.12,.34,.80,base,seat);
      box(x+.46,y+.23,z-.035,.12,.34,.80,base,seat);
      padded(x-.46,y+.53,z-.035,.15,.10,.76,palette,seat);
      padded(x+.46,y+.53,z-.035,.15,.10,.76,palette,seat);
      if(camera.perspective>.60){
        const pos=cameraPoint([x,y+.988,z+.32]);
        if(pos[2]>near){
          const size=clamp(focal/pos[2]*.16,8,15);
          faces.push({text:seat.code,at:project(pos),depth:pos[2]-.15,color:input.disabled?'#b4afa5':selected?'#25190b':'#f5e5cf',font:`600 ${size}px sans-serif`});
        }
      }
    }
    paint(faces,true);
  }
  function hit(x,y) {
    // Reverse order matches the closest painted face; no separate fake seat hitboxes.
    for(let i=hits.length-1;i>=0;i--){
      const {path,seat}=hits[i];let inside=false;
      for(let a=0,b=path.length-1;a<path.length;b=a++){
        const [ax,ay]=path[a],[bx,by]=path[b];
        if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
      }
      if(inside)return seat;
    }
    return null;
  }
  function local(event){const r=canvas.getBoundingClientRect();return [event.clientX-r.left,event.clientY-r.top];}
  function rotate(change){angle=change===0?0:clamp(angle+change,-.56,.56);transition(defaultCamera());}
  controls.addEventListener('click',event=>{
    const button=event.target.closest('[data-room-mode]');
    if(button)setMode(button.dataset.roomMode);
  });
  preview.addEventListener('click',()=>setMode(mode==='pov'?'3d':'pov'));
  orbit.addEventListener('click',event=>{
    const button=event.target.closest('[data-room-turn]');if(button&&mode==='3d')rotate(Number(button.dataset.roomTurn)*.20);
  });
  canvas.addEventListener('pointerdown',event=>{
    if(mode!=='3d'||event.button!==0)return;
    drag={x:event.clientX,y:event.clientY,angle,moved:false};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove',event=>{
    if(mode!=='3d')return;
    if(drag){
      const delta=event.clientX-drag.x;
      if(Math.hypot(delta,event.clientY-drag.y)>6)drag.moved=true;
      if(drag.moved){cancelAnimationFrame(tween);angle=clamp(drag.angle+delta/280,-.56,.56);camera=defaultCamera();requestDraw();}
    }else{
      hovered=hit(...local(event));canvas.style.cursor=hovered?(hovered.input.disabled?'not-allowed':'pointer'):'grab';updateControls();
    }
  });
  canvas.addEventListener('pointerup',event=>{
    if(mode!=='3d'||!drag)return;
    if(!drag.moved){
      const seat=hit(...local(event));
      if(seat&&!seat.input.disabled){seat.input.checked=!seat.input.checked;if(seat.input.checked)lastSelected=seat;seat.input.dispatchEvent(new Event('change',{bubbles:true}));}
      hovered=seat;
    }
    drag=null;updateControls();
  });
  canvas.addEventListener('pointercancel',()=>{drag=null;});
  canvas.addEventListener('pointerleave',()=>{hovered=null;updateControls();});
  form.addEventListener('change',event=>{
    const seat=seats.find(s=>s.input===event.target);if(seat&&seat.input.checked)lastSelected=seat;
    updateControls();
  });
  // Polling changes "disabled" and classes; update the projection without a second request.
  const observer=new MutationObserver(updateControls);
  observer.observe(plan,{subtree:true,attributes:true,attributeFilter:['disabled','class']});
  window.addEventListener('pageshow',updateControls);
  if('ResizeObserver' in window)new ResizeObserver(resize).observe(scene);
  else window.addEventListener('resize',resize);
  controls.hidden=false;
  setMode('3d');
})();
