/* NOIR cinema: a real WebGL scene with one instanced model per physical seat.
 * Geometry and camera positions are derived from the native seat map.
 * Three.js r170 (MIT) and RoundedBoxGeometry are vendored locally. */
import * as THREE from './vendor/three.module.min.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';

export const palette = {
  available: 0x4e3d32,
  occupied: 0x25272b,
  selected: 0xd4aa72,
  hover: 0xa78558
};

export function layoutSeats(rows) {
  const rowSpacing = 1.47, pitch = 1.03, rise = .245;
  const columns = Math.max(1, ...rows.map(r => r.length));
  const gap = columns >= 8 ? .87 : 0;
  const seats = [];
  rows.forEach((row, r) => row.forEach((input, c) => {
    const aisle = gap && row.length >= 8 ? (c < Math.floor(row.length / 2) ? -gap/2 : gap/2) : 0;
    seats.push({input, row:r, col:c, x:(c-(row.length-1)/2)*pitch+aisle, y:r*rise, z:r*rowSpacing});
  }));
  const half = Math.max(3.6, columns*pitch/2+gap/2+.93);
  const lastZ = Math.max(0,(rows.length-1)*rowSpacing);
  const screenZ = -4.7;
  const screenWidth = Math.min(half*1.73, 15.5);
  const screenHeight = screenWidth / (768/336);
  const screenY = 1.05 + screenHeight/2;
  return {seats, columns, rows:rows.length, rowSpacing, rise, gap, half, lastZ, screenZ, screenWidth, screenHeight, screenY};
}

// Look around without moving the seated eye. Yaw is positive to the right.
function turnLook(eye, look, yaw=0, pitch=0) {
  const origin=new THREE.Vector3(...eye);
  const direction=new THREE.Vector3(...look).sub(origin);
  direction.applyAxisAngle(new THREE.Vector3(0,1,0),-yaw);
  const right=new THREE.Vector3().crossVectors(direction,new THREE.Vector3(0,1,0)).normalize();
  direction.applyAxisAngle(right,pitch);
  return origin.add(direction).toArray();
}
export function cameraPose(layout, seat=null, angle=0, aspect=1.6, pitch=0) {
  const {half,lastZ,screenZ,screenY,screenWidth,screenHeight,rise,rows} = layout;
  const top = Math.max(0,(rows-1)*rise);
  if(seat) {
    const eye = [seat.x, seat.y+1.29, seat.z-.12];
    // Find the angular center of the screen, rather than using a zoom that
    // moves the eye away from the seat. Edge seats retain their oblique view.
    const origin=new THREE.Vector3(...eye);
    const corners=[[-screenWidth/2,screenY-screenHeight/2,screenZ],[screenWidth/2,screenY-screenHeight/2,screenZ],[screenWidth/2,screenY+screenHeight/2,screenZ],[-screenWidth/2,screenY+screenHeight/2,screenZ]].map(p=>new THREE.Vector3(...p).sub(origin));
    const direction=new THREE.Vector3();
    corners.forEach(v=>direction.add(v.clone().normalize()));direction.normalize();
    const right=new THREE.Vector3().crossVectors(direction,new THREE.Vector3(0,1,0)).normalize();
    const up=new THREE.Vector3().crossVectors(right,direction).normalize();
    let needed=0;
    for(const corner of corners){
      const depth=Math.max(.20,corner.dot(direction));
      needed=Math.max(needed,Math.abs(corner.dot(right))/depth/Math.max(aspect,.65),Math.abs(corner.dot(up))/depth);
    }
    const fov=THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2*Math.atan(needed*1.12)),47,112);
    const look=origin.clone().addScaledVector(direction,Math.max(4,Math.hypot(seat.x,seat.z-screenZ))).toArray();
    return {eye,look:turnLook(eye,look,angle,pitch),fov};
  }
  // Elevated view from inside the back wall. On narrow screens a broader lens
  // fits a larger portion of the auditorium without changing seat geometry.
  const retreat = Math.max(2.55,half*.42);
  const eye = [Math.sin(angle)*half*.62,top+2.68,lastZ+retreat];
  const look = [Math.sin(angle)*half*.13,Math.max(1.15,screenY*.58),screenZ+Math.max(1.8,lastZ*.18)];
  const fov=THREE.MathUtils.clamp(55+Math.max(0,1.45-aspect)*26+Math.abs(angle)*8,55,88);
  return {eye,look:turnLook(eye,look,angle*.82,pitch),fov};
}

function noiseTexture(seed=17) {
  const size=128, data=new Uint8Array(size*size*4);
  let state=seed;
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    state=(state*1664525+1013904223)>>>0;
    const weave=(Math.sin(x*Math.PI*.78)+Math.sin(y*Math.PI*.73))*11;
    const v=Math.min(255,Math.max(0,133+weave+((state>>>24)-128)*.34));
    const i=(y*size+x)*4; data.set([v,v,v,255],i);
  }
  const t=new THREE.DataTexture(data,size,size);
  t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(3,3);
  t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;
  return t;
}
function radialTexture() {
  const size=64,data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const d=Math.hypot(x-size/2+.5,y-size/2+.5)/(size/2),i=(y*size+x)*4;
    data.set([255,255,255,Math.round(255*Math.pow(Math.max(0,1-d),2.8))],i);
  }
  const tex=new THREE.DataTexture(data,size,size);
  tex.needsUpdate=true;tex.magFilter=tex.minFilter=THREE.LinearFilter;return tex;
}
const standard=(color,roughness=.8,metalness=0,other={})=>new THREE.MeshStandardMaterial({color,roughness,metalness,...other});

export function makeAuditorium(rows, artTexture=null) {
  const layout=layoutSeats(rows), {seats, half, lastZ, screenZ, screenWidth, screenHeight,screenY,rise,gap}=layout;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x08090b);
  scene.fog = new THREE.FogExp2(0x08090b,.010);
  const room = new THREE.Group(); room.name='NOIR auditorium';scene.add(room);
  const texture=noiseTexture();
  const glow=radialTexture();
  const carpet=standard(0x25201e,.99,0,{bumpMap:texture,bumpScale:.026});
  const riser=standard(0x131314,.89);
  const walls=standard(0x1d1b1b,.88,0,{bumpMap:texture,bumpScale:.017});
  const panels=standard(0x302722,.84,0,{bumpMap:texture,bumpScale:.020});
  const wood=standard(0x514032,.53,.05);
  const brass=standard(0xa98a5b,.37,.60);
  const black=standard(0x141417,.74);
  const lit = new THREE.MeshBasicMaterial({color:0xf7bd78,toneMapped:false});
  const dimLit = new THREE.MeshBasicMaterial({color:0x91623b,toneMapped:false});
  function add(geometry,material,x=0,y=0,z=0,rx=0,ry=0,rz=0,parent=room){
    const m=new THREE.Mesh(geometry,material);m.receiveShadow=!material.isMeshBasicMaterial;m.position.set(x,y,z);m.rotation.set(rx,ry,rz);parent.add(m);return m;
  }
  function box(w,h,d,material,x,y,z,parent=room) {
    return add(new THREE.BoxGeometry(w,h,d),material,x,y,z,0,0,0,parent);
  }
  const warmGlow = new THREE.SpriteMaterial({map:glow,color:0xf5b264,transparent:true,opacity:.45,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false});
  const sprite=(material,x,y,z,sx,sy,parent=room)=>{const s=new THREE.Sprite(material);s.position.set(x,y,z);s.scale.set(sx,sy,1);parent.add(s);return s;};
  const floorStart=screenZ-.5, floorEnd=lastZ+Math.max(3.9,half*.56), floorDepth=floorEnd-floorStart;
  const top=(layout.rows-1)*rise;
  box(half*2,.15,floorDepth,riser,0,-.13,(floorStart+floorEnd)/2);
  box(half*2,.13,Math.abs(screenZ)+.4,carpet,0,-.035,screenZ/2-.25);
  for(let r=0;r<layout.rows;r++){
    const y=r*rise, z=r*layout.rowSpacing;
    const front=z-.73, back=r===layout.rows-1?floorEnd:z+.735;
    box(half*2,y+.19,back-front,riser,0,(y-.19)/2,(front+back)/2);
    box(half*2,.036,back-front,carpet,0,y-.018,(front+back)/2);
    for(const x of [-half+.44,half-.44,...(gap? [0] : [])]){
      const w=x===0?gap*.86:.73;
      box(w,.038,.056,wood,x,y+.014,front+.037);
      box(w*.92,.015,.024,lit,x,y+.037,front+.04);
      if(r%2===0)sprite(warmGlow,x,y+.08,front+.035,w*.9,.14);
    }
  }
  // A screen mounted within a black velvet proscenium with shallow stage riser.
  const wallHeight=Math.max(top+5.2,screenY+screenHeight/2+1.12);
  box(half*2,wallHeight,.19,walls,0,wallHeight/2,screenZ-.30);
  box(screenWidth+.55,.22,1.05,black,0,.12,screenZ+.28);
  box(screenWidth+.32,screenHeight+.32,.18,black,0,screenY,screenZ-.07);
  const screenMat=new THREE.MeshBasicMaterial({map:artTexture||null,color: artTexture?0xffffff:0x736b62,toneMapped:false});
  let screen=add(new THREE.PlaneGeometry(screenWidth,screenHeight),screenMat,0,screenY,screenZ+.032);
  screen.name='NOIR projection screen';
  box(screenWidth+.37,.046,.04,dimLit,0,screenY-screenHeight/2-.17,screenZ+.04);
  box(screenWidth+.39,.047,.04,brass,0,screenY+screenHeight/2+.17,screenZ+.04);
  // Screen bounce illuminates the backs and sides of the velvet chairs.
  const fill=new THREE.DirectionalLight(0xa8c4ef,1.82);fill.position.set(-half*.15,screenY+1.1,screenZ+1.1);fill.target.position.set(0,top/2,lastZ*.48);fill.castShadow=true;
  const shadowSpan=Math.max(half+1,(lastZ-screenZ)*.65);
  Object.assign(fill.shadow.camera,{left:-shadowSpan,right:shadowSpan,top:shadowSpan,bottom:-shadowSpan,near:.1,far:Math.max(40,lastZ+25)});
  fill.shadow.camera.updateProjectionMatrix();fill.shadow.mapSize.set(1536,1536);fill.shadow.normalBias=.025;fill.shadow.bias=-.00015;
  scene.add(fill,fill.target);
  const backFill=new THREE.DirectionalLight(0xf2bc87,.85);backFill.position.set(half*.3,top+4,lastZ+2);scene.add(backFill);
  scene.add(new THREE.HemisphereLight(0xe2bd9d,0x46444a,1.45));
  const wash=new THREE.PointLight(0xc4d3f3,16,Math.max(12,lastZ+5),1.8);wash.position.set(0,screenY,screenZ+1.2);scene.add(wash);
  // Side walls: recessed acoustic panels, champagne trims, and spaced sconces.
  const sides=new THREE.Group();room.add(sides);
  const ceiling=new THREE.Group();room.add(ceiling);
  const backWall=box(half*2,wallHeight,.19,walls,0,wallHeight/2,floorEnd+.13);backWall.name='rear wall';
  for(const sign of [-1,1]){
    const x=sign*half,z=(floorStart+floorEnd)/2;
    box(.22,wallHeight,floorDepth,walls,x,wallHeight/2,z,sides);
    const panelsCount=Math.max(3,Math.ceil(floorDepth/2.6));
    for(let i=0;i<panelsCount;i++){
      const span=floorDepth/panelsCount, zz=floorStart+(i+.5)*span;
      const base=Math.max(0,Math.min(top,(zz+.5)/layout.rowSpacing*rise));
      box(.09,wallHeight-base-.85,span-.08,panels,x-sign*.145,(wallHeight+base-.65)/2,zz,sides);
      box(.055,wallHeight-base-.55,.034,brass,x-sign*.20,(wallHeight+base-.55)/2,zz-span/2+.08,sides);
      if(i%2===0){
        const y=base+2.38;
        box(.13,.46,.24,black,x-sign*.25,y,zz,sides);
        box(.09,.31,.15,lit,x-sign*.32,y,zz,sides);
        box(.16,.045,.25,brass,x-sign*.27,y+.16,zz,sides);
        box(.16,.045,.25,brass,x-sign*.27,y-.16,zz,sides);
        sprite(warmGlow,x-sign*.40,y,zz,1.18,2.15,sides);
        const light = new THREE.PointLight(0xffb96e,7.0,4.0,1.65);
        light.position.set(x-sign*.62,y,zz);sides.add(light);
      }
    }
    box(.09,.042,floorDepth,lit,x-sign*.17,wallHeight-.23,z,ceiling);
    box(.16,.15,floorDepth,wood,x-sign*.18,wallHeight-.36,z,ceiling);
  }
  box(half*2,.19,floorDepth,black,0,wallHeight+.08,(floorStart+floorEnd)/2,ceiling);
  for(let i=0;i<5;i++){
    const z=floorStart+(i+1)*floorDepth/6;
    box(half*1.96,.12,.15,black,0,wallHeight-.08,z,ceiling);
  }

  // Seat geometry: a deeply rounded shell, padded reclining back, head cushion,
  // contrasting piping, metallic cup holders, floor supports and contact shadows.
  const velvet=new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:.79,metalness:0,sheen:1,sheenColor:0x927b64,sheenRoughness:.67,bumpMap:texture,bumpScale:.013});
  const shell=standard(0x302826,.66);
  const base=standard(0x18181b,.7);
  const seam=standard(0x74604b,.84);
  const parts=[];
  const round=(w,h,d,r)=>new RoundedBoxGeometry(w,h,d,3,r);
  function part(geometry,mat,position,rotation=[0,0,0],colored=false){
    parts.push({geometry,mat,position,rotation,colored});
  }
  part(round(.87,.21,.82,.085),base,[0,.19,.03]);
  part(round(.85,.24,.78,.11),shell,[0,.35,-.11]);
  part(round(.77,.19,.69,.085),velvet,[0,.47,-.145],[-.06,0,0],true);
  part(round(.86,.80,.205,.10),shell,[0,.77,.296],[.13,0,0]);
  part(round(.78,.72,.18,.086),velvet,[0,.79,.205],[.13,0,0],true);
  part(round(.79,.24,.23,.105),velvet,[0,1.09,.29],[.13,0,0],true);
  // Sculpted lumbar cushion and upper back relief, visible from the front too.
  part(round(.69,.24,.13,.062),velvet,[0,.65,.10],[.13,0,0],true);
  // Finished rear cushion panel gives the seated view realistic soft contours.
  part(round(.76,.54,.09,.042),velvet,[0,.80,.402],[.13,0,0],true);
  part(round(.68,.023,.029,.01),seam,[0,1.145,.386],[.13,0,0]);
  for(const sign of [-1,1]){
    part(round(.132,.40,.78,.039),base,[sign*.45,.36,-.015]);
    part(round(.154,.14,.75,.06),velvet,[sign*.45,.60,-.035],[0,0,0],true);
    part(new THREE.CylinderGeometry(.062,.062,.025,16),black,[sign*.45,.676,-.30]);
    part(new THREE.TorusGeometry(.063,.009,7,20),brass,[sign*.45,.691,-.30],[Math.PI/2,0,0]);
    part(round(.105,.045,.11,.018),brass,[sign*.45,.14,.20]);
  }
  const seatMeshes=[], colorMeshes=[];
  const obj=new THREE.Object3D();
  for(const p of parts){
    const mesh=new THREE.InstancedMesh(p.geometry,p.mat,seats.length);mesh.name=p.colored?'upholstered cinema chair':'cinema chair hardware';
    seats.forEach((seat,i)=>{
      obj.position.set(seat.x+p.position[0],seat.y+p.position[1],seat.z+p.position[2]);
      obj.rotation.set(...p.rotation);obj.updateMatrix();mesh.setMatrixAt(i,obj.matrix);
      if(p.colored)mesh.setColorAt(i,new THREE.Color(palette.available));
    });
    mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();mesh.userData.seatPart=true;
    mesh.castShadow=true;mesh.receiveShadow=true;room.add(mesh);seatMeshes.push(mesh);if(p.colored)colorMeshes.push(mesh);
  }
  const contact=new THREE.InstancedMesh(new THREE.PlaneGeometry(1.07,1.19),new THREE.MeshBasicMaterial({map:glow,color:0x000000,transparent:true,opacity:.68,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}),seats.length);
  seats.forEach((seat,i)=>{obj.position.set(seat.x,seat.y+.021,seat.z);obj.rotation.set(-Math.PI/2,0,0);obj.updateMatrix();contact.setMatrixAt(i,obj.matrix);});
  room.add(contact);
  function updateSeatColors(hover=null) {
    for(const mesh of colorMeshes){
      seats.forEach((seat,i)=>{
        const color=seat.input.disabled?palette.occupied:seat.input.checked?palette.selected:seat===hover?palette.hover:palette.available;
        mesh.setColorAt(i,new THREE.Color(color));
      });
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
  }
  updateSeatColors();
  function setView(seated) {
    // Both camera presets are inside the auditorium, so keep the roof and
    // rear wall visible rather than exposing an artificial cutaway.
    backWall.visible=true;ceiling.visible=true;
  }
  function setScreenTexture(tex) {
    screenMat.map=tex;screenMat.color.set(0xffffff);screenMat.needsUpdate=true;
  }
  return {scene,layout,seatMeshes,colorMeshes,screen,screenMat,updateSeatColors,setView,setScreenTexture,THREE};
}
