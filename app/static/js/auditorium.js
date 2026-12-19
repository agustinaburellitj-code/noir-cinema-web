/* NOIR auditorium: the HTML checkboxes remain the only source of reservation
 * state. This WebGL layer never reserves seats or calls the API on its own. */
(async () => {
  const form=document.querySelector('[data-seat-selector]');
  if(!form)return;
  const stage=form.querySelector('[data-room-scene]');
  const canvas=form.querySelector('[data-room-canvas]');
  const controls=form.querySelector('[data-auditorium-controls]');
  const plan=form.querySelector('[data-room-plan]');
  const caption=form.querySelector('[data-room-caption]');
  const hint=form.querySelector('[data-room-hint]');
  const video=form.querySelector('[data-room-video]');
  const playButton=form.querySelector('[data-room-play]');
  const preview=form.querySelector('[data-room-preview]');
  const jump=form.querySelector('[data-room-jump]');
  const orbit=form.querySelector('[data-room-orbit]');
  const fallback=form.querySelector('[data-room-fallback]');
  const modes=[...form.querySelectorAll('[data-room-mode]')];
  if(!stage||!canvas||!plan||!controls||!video)return;
  const rows=[...plan.querySelectorAll('.chair-row')].map(row=>[...row.querySelectorAll('[data-seat-id]')]).filter(row=>row.length);
  function unavailable() {
    stage.classList.remove('room-ready');canvas.hidden=true;controls.hidden=true;orbit.hidden=true;
    fallback.hidden=false;video.pause();
    caption.textContent='Plano de la sala disponible';
    hint.textContent='La vista 3D no está disponible en este dispositivo.';
  }
  if(!rows.length||rows.length>25||rows.some(r=>r.length>28)||rows.flat().length>300){unavailable();return;}
  const base = document.currentScript.src;
  let renderer,room,THREE,cameraPose;
  try {
    const {cameraPose:pose,makeAuditorium:build}=await import(new URL('auditorium_scene.mjs?v=3',base).href);
    cameraPose=pose;
    const lib=await import(new URL('vendor/three.module.min.js',base).href);
    THREE=lib;
    renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.32;
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.65));
    room=build(rows);
  } catch(error) {
    console.warn('NOIR: WebGL no disponible',error);
    unavailable();return;
  }
  const {scene,layout,seatMeshes,updateSeatColors,setView,setScreenTexture}=room;
  const camera=new THREE.PerspectiveCamera(57,1,.05,Math.max(100,layout.lastZ+40));
  const raycaster=new THREE.Raycaster();
  const pointer=new THREE.Vector2();
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let selected=null, viewSeat=null, mode='3d', angle=0, pitch=0, hover=null, drag=null;
  let desiredPlayback=!reduce, visible=true, lost=false, activeVideoTexture=false, videoFailed=false;
  let frame=0, lastDraw=0, tween=null;
  const eye=new THREE.Vector3(), look=new THREE.Vector3();
  function poseFor(seat){
    return cameraPose(layout,seat,angle,camera.aspect,pitch);
  }
  function assignPose(p){
    eye.fromArray(p.eye);look.fromArray(p.look);
    camera.position.copy(eye);camera.lookAt(look);camera.fov=p.fov;camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
  }
  function schedule(){if(!frame&&!lost&&visible&&!document.hidden)frame=requestAnimationFrame(draw);}
  function draw(now){
    frame=0;
    if(lost||!visible||document.hidden)return;
    if(tween){
      const t=Math.min(1,(now-tween.started)/tween.duration);
      const eased=t*t*(3-2*t);
      eye.lerpVectors(tween.fromEye,tween.toEye,eased);
      look.lerpVectors(tween.fromLook,tween.toLook,eased);
      camera.position.copy(eye);camera.lookAt(look);
      camera.fov=THREE.MathUtils.lerp(tween.fromFov,tween.toFov,eased);
      camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
      if(t>=1){tween=null;setView(mode==='pov');}
    }
    if(tween||now-lastDraw>=1000/30||video.paused){
      renderer.render(scene,camera);lastDraw=now;
    }
    if(tween||(!video.paused&&!video.ended))schedule();
  }
  function moveTo(seat,instant=false){
    const p=poseFor(seat);
    // Keep the cinema enclosed throughout the camera movement.
    setView(false);
    if(instant||reduce){
      assignPose(p);tween=null;setView(!!seat);schedule();return;
    }
    tween={started:performance.now(),duration:920,fromEye:eye.clone(),fromLook:look.clone(),fromFov:camera.fov,
      toEye:new THREE.Vector3(...p.eye),toLook:new THREE.Vector3(...p.look),toFov:p.fov};
    schedule();
  }
  function picked(){return layout.seats.filter(s=>s.input.checked&&!s.input.disabled);}
  function updateUI(){
    const choices=picked();
    if(!choices.includes(selected))selected=choices.at(-1)||null;
    preview.disabled=!selected;
    if(jump)jump.hidden=!selected;
    modes.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.roomMode===mode)));
    orbit.hidden=false;
    if(mode==='pov'&&viewSeat){
      caption.textContent='Vista desde '+viewSeat.input.dataset.seatCode;
      hint.textContent='Arrastrá para mirar a los lados · elegí otra butaca en el plano';
    }else if(hover){
      caption.textContent='Butaca '+hover.input.dataset.seatCode;
      hint.textContent=hover.input.disabled?'No disponible':hover.input.checked?'Seleccionada':'Disponible · clic para elegir';
    }else{
      caption.textContent='Vista general de la sala';
      hint.textContent='Arrastrá para explorar · elegí un asiento en el plano o en la sala';
    }
    updateSeatColors(hover);schedule();
  }
  function overview(){
    mode='3d';viewSeat=null;hover=null;angle=0;pitch=0;moveTo(null);updateUI();
  }
  function focusSeat(seat){
    if(!seat||seat.input.disabled||!seat.input.checked)return;
    selected=seat;mode='pov';viewSeat=seat;hover=null;angle=0;pitch=0;moveTo(seat);updateUI();
  }
  function onAvailability(){
    // The existing polling script clears lost choices; never keep a preview
    // labelled with a seat that is no longer selected.
    if(mode==='pov' && (!viewSeat||viewSeat.input.disabled||!viewSeat.input.checked)){
      const remaining=picked().at(-1);
      if(remaining)focusSeat(remaining);else overview();
    }else updateUI();
  }
  form.addEventListener('change',e=>{
    const seat=layout.seats.find(s=>s.input===e.target);
    if(seat?.input.checked&&!seat.input.disabled)focusSeat(seat);
    else onAvailability();
  });
  const observer=new MutationObserver(onAvailability);
  observer.observe(plan,{subtree:true,attributes:true,attributeFilter:['disabled','class']});
  modes.forEach(btn=>btn.addEventListener('click',()=>{
    if(btn.dataset.roomMode==='3d')overview();
    else if(selected)focusSeat(selected);
  }));
  if(jump)jump.addEventListener('click',()=>{if(selected){focusSeat(selected);stage.scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'});}});
  function hit(event){
    if(mode!=='3d'||tween)return null;
    const rect=canvas.getBoundingClientRect();
    pointer.set(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);
    camera.updateMatrixWorld(true);
    raycaster.setFromCamera(pointer,camera);
    const nearest=raycaster.intersectObjects(seatMeshes,false)[0];
    return nearest&&nearest.instanceId!==undefined?layout.seats[nearest.instanceId]:null;
  }
  function setLook(yaw,tilt,instant=false) {
    const limit=mode==='pov'?1.72:1.02;
    angle=THREE.MathUtils.clamp(yaw,-limit,limit);
    pitch=THREE.MathUtils.clamp(tilt,-.38,.32);
    hover=null;moveTo(viewSeat,instant);
  }
  function rotate(delta) {
    if(delta===0){setLook(0,0);return;}
    setLook(angle+delta,pitch);
  }
  orbit.addEventListener('click',e=>{
    const button=e.target.closest('[data-room-turn]');
    if(button)rotate(Number(button.dataset.roomTurn)*.35);
  });
  canvas.addEventListener('keydown',e=>{
    const actions={
      ArrowLeft:()=>rotate(-.26), ArrowRight:()=>rotate(.26),
      ArrowUp:()=>setLook(angle,pitch+.12), ArrowDown:()=>setLook(angle,pitch-.12),
      Home:()=>rotate(0)
    };
    if(actions[e.key]){e.preventDefault();actions[e.key]();}
  });
  canvas.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;
    drag={id:e.pointerId,startX:e.clientX,startY:e.clientY,angle,pitch,moved:false};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if(drag&&drag.id===e.pointerId){
      const dx=e.clientX-drag.startX,dy=e.clientY-drag.startY;
      if(Math.abs(dx)>5||Math.abs(dy)>7)drag.moved=true;
      if(drag.moved){
        setLook(drag.angle-dx*.0055,drag.pitch+dy*.004,true);
        canvas.style.cursor='grabbing';
      }
    }else if(mode==='3d'){
      const seat=hit(e);if(seat!==hover){hover=seat;updateUI();}
      canvas.style.cursor=hover?(hover.input.disabled?'not-allowed':'pointer'):'grab';
    }else canvas.style.cursor='grab';
  });
  canvas.addEventListener('pointerup',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(!drag.moved&&mode==='3d'){
      const seat=hit(e);
      if(seat&&!seat.input.disabled){seat.input.checked=!seat.input.checked;seat.input.dispatchEvent(new Event('change',{bubbles:true}));}
    }
    drag=null;canvas.style.cursor='grab';
  });
  canvas.addEventListener('pointercancel',()=>{drag=null;canvas.style.cursor='grab';});
  canvas.addEventListener('lostpointercapture',()=>{drag=null;canvas.style.cursor='grab';});
  canvas.addEventListener('pointerleave',()=>{if(hover){hover=null;updateUI();}});
  function resize(){
    if(lost)return;
    const rect=canvas.getBoundingClientRect();if(rect.width<1||rect.height<1)return;
    renderer.setSize(rect.width,rect.height,false);
    camera.aspect=rect.width/rect.height;
    assignPose(poseFor(viewSeat));tween=null;setView(mode==='pov');schedule();
  }
  function updatePlayback(){
    const playing=desiredPlayback&&!video.paused&&!videoFailed;
    playButton.setAttribute('aria-pressed',String(playing));
    playButton.textContent=playing?'Pausar proyección':'Reproducir proyección';
  }
  function playback(){
    if(videoFailed)return;
    if(desiredPlayback&&visible&&!document.hidden&&!lost){
      video.play().then(()=>{updatePlayback();schedule();}).catch(()=>{desiredPlayback=false;updatePlayback();schedule();});
    }else{video.pause();updatePlayback();schedule();}
  }
  playButton.addEventListener('click',()=>{desiredPlayback=!desiredPlayback;playback();});
  let art=null,videoTexture=null;
  new THREE.TextureLoader().load(stage.dataset.roomArt,tex=>{
    art=tex;tex.colorSpace=THREE.SRGBColorSpace;
    // Fill the wide screen from the landscape artwork if autoplay isn't possible.
    tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping;
    const ar=tex.image.width/tex.image.height, target=768/336;
    if(ar<target){tex.repeat.y=ar/target;tex.offset.y=(1-tex.repeat.y)/2;}
    else{tex.repeat.x=target/ar;tex.offset.x=(1-tex.repeat.x)/2;}
    if(!activeVideoTexture)setScreenTexture(tex);schedule();
  },undefined,()=>{});
  function activateVideo(){
    if(activeVideoTexture||video.readyState<2)return;
    videoTexture=new THREE.VideoTexture(video);
    videoTexture.colorSpace=THREE.SRGBColorSpace;
    videoTexture.minFilter=THREE.LinearFilter;videoTexture.magFilter=THREE.LinearFilter;
    setScreenTexture(videoTexture);activeVideoTexture=true;schedule();
  }
  // A paused loop retains its actual frame rather than replacing the projection.
  video.addEventListener('loadeddata',()=>{if(!reduce||desiredPlayback)activateVideo();});
  video.addEventListener('playing',()=>{activateVideo();updatePlayback();schedule();});
  video.addEventListener('pause',()=>{updatePlayback();schedule();});
  function videoError(){videoFailed=true;desiredPlayback=false;playButton.hidden=true;if(art)setScreenTexture(art);schedule();}
  video.addEventListener('error',videoError);
  video.querySelector('source')?.addEventListener('error',videoError);
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();lost=true;cancelAnimationFrame(frame);frame=0;unavailable();
  });
  window.addEventListener('pageshow',()=>{onAvailability();playback();});
  document.addEventListener('visibilitychange',playback);
  if('IntersectionObserver' in window){
    const visibility=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;playback();},{threshold:.06});
    visibility.observe(stage);
  }
  if('ResizeObserver' in window)new ResizeObserver(resize).observe(canvas);
  else window.addEventListener('resize',resize);
  // Native seat inputs and the right-side map are never hidden, even on failure.
  canvas.hidden=false;fallback.hidden=true;controls.hidden=false;stage.classList.add('room-ready');
  resize();updateUI();playback();
})();
