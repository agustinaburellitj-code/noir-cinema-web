/* Tests exercise actual Three.js geometry, camera projection and native seat IDs.
 * Run: node --test tests/test_auditorium.js */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const modules=import(pathToFileURL(resolve(__dirname,'../app/static/js/auditorium_scene.mjs')));
function rows(r=8,c=12){return Array.from({length:r},(_,i)=>Array.from({length:c},(_,j)=>({dataset:{seatId:String(i*c+j+1),seatCode:String.fromCharCode(65+i)+(j+1)},checked:false,disabled:false})));}
test('each real seat is mapped exactly once to its row and 3D position; no fake seats',async()=>{
  const {layoutSeats}=await modules;
  const input=rows(8,12),layout=layoutSeats(input);
  assert.equal(layout.seats.length,96);
  assert.equal(layout.seats[0].input,input[0][0]);
  assert.equal(layout.seats[95].input,input[7][11]);
  assert.equal(new Set(layout.seats.map(s=>s.input.dataset.seatId)).size,96);
  assert.ok(layout.seats[12].y>layout.seats[0].y);
  assert.ok(layout.seats[6].x-layout.seats[5].x>layout.seats[1].x-layout.seats[0].x);
});
test('scene contains sculpted instanced chairs, real video screen geometry and lighting',async()=>{
  const {makeAuditorium}=await modules;
  const r=makeAuditorium(rows(6,8));
  assert.ok(r.seatMeshes.length>=12);
  for(const mesh of r.seatMeshes){assert.equal(mesh.count,48);assert.equal(mesh.isInstancedMesh,true);}
  assert.ok(r.seatMeshes.some(m=>m.geometry.type==='BoxGeometry'&&m.geometry.attributes.normal.count>24));
  assert.equal(r.screen.name,'NOIR projection screen');
  assert.equal(r.screen.geometry.parameters.width,r.layout.screenWidth);
  assert.ok(r.scene.children.some(c=>c.isLight));
});
test('selection and occupancy colors follow the native inputs, including a lost seat',async()=>{
  const {makeAuditorium,palette}=await modules;const input=rows(6,8),r=makeAuditorium(input);
  const color=new r.THREE.Color(), mesh=r.colorMeshes[0];
  mesh.getColorAt(0,color);assert.equal(color.getHex(),palette.available);
  input[0][0].checked=true;r.updateSeatColors();mesh.getColorAt(0,color);assert.equal(color.getHex(),palette.selected);
  input[0][0].disabled=true;input[0][0].checked=false;r.updateSeatColors();mesh.getColorAt(0,color);assert.equal(color.getHex(),palette.occupied);
});
test('camera remains physically at the selected seat, changes viewing perspective and frames screen',async()=>{
 const {makeAuditorium,cameraPose}=await modules;const {layout,THREE}=makeAuditorium(rows());
 const center=layout.seats[65],edge=layout.seats[0];
 for(const seat of [center,edge,layout.seats.at(-1)]) {
  const pose=cameraPose(layout,seat,0,1.6);
  assert.equal(pose.eye[0],seat.x);assert.equal(pose.eye[1],seat.y+1.29);
  const camera=new THREE.PerspectiveCamera(pose.fov,1.6,.05,100);camera.position.fromArray(pose.eye);camera.lookAt(new THREE.Vector3(...pose.look));camera.updateMatrixWorld(true);
  for(const x of [-layout.screenWidth/2,layout.screenWidth/2])for(const dy of [-layout.screenHeight/2,layout.screenHeight/2]){
    const p=new THREE.Vector3(x,layout.screenY+dy,layout.screenZ).project(camera);
    assert.ok(Math.abs(p.x)<1.01&&Math.abs(p.y)<1.01,JSON.stringify({x:p.x,y:p.y}));
  }
 }
 assert.notDeepEqual(cameraPose(layout,center).eye,cameraPose(layout,edge).eye);
});
test('raycasting resolves the actual native seat instance rather than a disconnected map',async()=>{
  const {makeAuditorium}=await modules;const {layout,seatMeshes,THREE}=makeAuditorium(rows(6,8));
  const s=layout.seats[19],ray=new THREE.Raycaster(new THREE.Vector3(s.x,s.y+3,s.z),new THREE.Vector3(0,-1,0));
  const hit=ray.intersectObjects(seatMeshes,false)[0];
  assert.ok(hit);assert.equal(layout.seats[hit.instanceId].input,s.input);
});
test('a video texture can replace the artwork on the existing screen without rebuilding seats',async()=>{
  const {makeAuditorium}=await modules;const room=makeAuditorium(rows(6,8));
  const tex=new room.THREE.Texture();
  room.setScreenTexture(tex);
  assert.equal(room.screen.material.map,tex);
  assert.equal(room.seatMeshes[0].count,48);
});
test('seated look pans both directions and tilts without moving the physical seat',async()=>{
 const {layoutSeats,cameraPose}=await modules;const layout=layoutSeats(rows()),seat=layout.seats[65];
 const front=cameraPose(layout,seat),left=cameraPose(layout,seat,-.85),right=cameraPose(layout,seat,.85),up=cameraPose(layout,seat,0,1.6,.25);
 assert.deepEqual(left.eye,front.eye);assert.deepEqual(right.eye,front.eye);assert.deepEqual(up.eye,front.eye);
 assert.ok(left.look[0]<front.look[0]);assert.ok(right.look[0]>front.look[0]);assert.ok(up.look[1]>front.look[1]);
 assert.deepEqual(cameraPose(layout,seat,0,1.6,0),front);
});
