const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const original=read('kurobe3d.html'),copy=read('kurobe-sensor.html');
test('flight steering stays unchanged and remote enemies are host-authoritative',()=>{
 const section=s=>s.slice(s.indexOf('function steer('),s.indexOf('/* ---------- クリック'));
 assert(section(copy).length>1000);assert.equal(section(copy),section(original));
 assert(copy.includes('if(remoteMode){updateRemoteDemo(dt);return;}'));
 assert(copy.includes('if(!remoteMode){e.hp--;e.hit=.06;}'));
 assert(copy.includes("if(!remoteMode){t.hp-=t.kind==='boss'?14:99;t.hit=.1;}"));
 assert(copy.includes('o.visible=false;'));assert(copy.includes("view:'cockpit'"));
 assert(!copy.includes("seg('views'"));assert(!copy.includes("if(e.code==='KeyC')"));
});
test('view direction stays independent while zenith follows aircraft bank',()=>{
 class Vec{constructor(x=0,y=0,z=0){Object.assign(this,{x,y,z});}set(x,y,z){Object.assign(this,{x,y,z});return this;}copy(v){return this.set(v.x,v.y,v.z);}add(v){this.x+=v.x;this.y+=v.y;this.z+=v.z;return this;}addScaledVector(v,n){this.x+=v.x*n;this.y+=v.y*n;this.z+=v.z*n;return this;}}
 const camera={position:new Vec(),up:new Vec(),lookAt(v){this.target=new Vec().copy(v);},updateMatrixWorld(){}};
 const state={V3:Vec,sensorLook:{yaw:0,pitch:0},player:{pos:new Vec(0,100,0),T:new Vec(0,0,-1),R:new Vec(1,0,0),bank:0},camera,tmpA:new Vec(),sky:{position:new Vec()},sun:{position:new Vec(),target:{position:new Vec()}},SUN_DIR:new Vec(0,1,0),$:()=>({})};
 const source=copy.slice(copy.indexOf('const lookDirection='),copy.indexOf('/* ---------- 現在地'));
 vm.createContext(state);vm.runInContext(source,state);vm.runInContext('updateCamera()',state);
 const before={...camera.target};state.player.T.set(1,0,0);vm.runInContext('updateCamera()',state);assert.deepEqual({...camera.target},before);
 state.sensorLook.pitch=Math.PI/4;vm.runInContext('updateCamera()',state);
 assert(Math.abs(camera.target.y-camera.position.y-Math.SQRT1_2)<1e-8);assert.deepEqual({...camera.up},{x:0,y:1,z:0});
 state.player.bank=Math.PI/6;const target={...camera.target};vm.runInContext('updateCamera()',state);
 assert.deepEqual({...camera.target},target);
 assert(Math.abs(camera.up.x+.5)<1e-8);assert(Math.abs(camera.up.y-Math.sqrt(3)/2)<1e-8);
 state.sensorLook.yaw=Math.PI;vm.runInContext('updateCamera()',state);
 assert(Math.abs(camera.up.x+.5)<1e-8); // 後ろを見ても機体と同じ天頂
 state.player.bank=-Math.PI/6;vm.runInContext('updateCamera()',state);assert(Math.abs(camera.up.x-.5)<1e-8);
 vm.runInContext('initialHeading=null;sensorLook.yaw=0;sensorLook.pitch=0;updateCamera()',state);
 assert(Math.abs(camera.target.x-camera.position.x-1)<1e-8);assert(Math.abs(camera.target.z-camera.position.z)<1e-8);

});
test('sensor controller drives 6x yaw and clamped pitch with independent axes',async()=>{
 let now=0;const elements={},listeners={};const root={querySelector:id=>elements[id]||(elements[id]={value:id==='#pitchAxis'?'alpha':'beta',textContent:''})};
 const window={isSecureContext:true,DeviceMotionEvent:{},addEventListener:(k,fn)=>listeners[k]=fn};
 const context=vm.createContext({window,DeviceMotionEvent:window.DeviceMotionEvent,document:{addEventListener(){}},performance:{now:()=>now}});
 vm.runInContext(read('sensor-look.js'),context);const look=window.createSensorLook({clientWidth:390,clientHeight:844},root);
 await elements['#start'].onclick();
 for(let i=0;i<=120;i++){now=i*16;listeners.devicemotion({rotationRate:{alpha:60,beta:20,gamma:0}});look.advance(now);}
 assert.equal(look.pitch,Math.PI/4);assert(Math.abs(look.yaw)>2);assert.equal(listeners.deviceorientation,undefined);
 elements['#reset'].onclick();assert.equal(look.pitch,0);assert.equal(look.yaw,0);
});
test('remote reconciliation reuses models, applies HP and pose, removes despawns without extra explosions',()=>{
 class Vec{constructor(){this.a=[0,0,0];}fromArray(a){this.a=a.slice();return this;}normalize(){return this;}copy(v){this.a=v.a.slice();return this;}}
 const library={window:{}};vm.createContext(library);vm.runInContext(read('flight-link.js'),library);
 const enemies=[],explosions=[],removed=[],elements={};let created=0;
 const context={window:library.window,enemies,V3:Vec,$:id=>elements[id]||(elements[id]={style:{}}),spawnEnemy(kind){created++;enemies.push({kind,pos:new Vec(),obj:{position:new Vec(),quaternion:{fromArray(a){this.value=a.slice();}},userData:{mat:{emissive:{setRGB(){},setScalar(){}}}}}});},removeEnemy(i){removed.push(enemies[i].syncId);enemies.splice(i,1);},blast(...args){explosions.push(args);}};
 vm.createContext(context);vm.runInContext(copy.slice(copy.indexOf('const remoteDeaths='),copy.indexOf('function applyRemotePose(')),context);
 const packet={simTime:1,enemies:[{id:1,kind:'boss',pos:[1,2,3],q:[0,0,0,1],T:[0,0,-1],hp:100,max:160,r:26,s:100,v:0,time:1,hit:0}]};
 context.packet=packet;vm.runInContext('applyRemoteEnemies(packet)',context);const model=enemies[0];assert.equal(created,1);assert.equal(model.hp,100);assert.equal(elements.boss.hidden,false);
 packet.enemies[0]={...packet.enemies[0],pos:[4,5,6],hp:80};vm.runInContext('applyRemoteEnemies(packet)',context);assert.equal(enemies[0],model);assert.equal(model.hp,80);assert.deepEqual(model.pos.a,[4,5,6]);assert.equal(created,1);
 context.packet={simTime:2,enemies:[],deaths:[{id:1,at:2,kind:'chain',pos:[4,5,6],scale:1.8,pal:'fire',velocity:[0,0,0]}]};
 vm.runInContext('applyRemoteEnemies(packet);applyRemoteEnemies(packet)',context);assert.equal(enemies.length,0);assert.deepEqual(removed,[1]);assert.equal(explosions.length,1);assert.equal(explosions[0][0],'chain');assert.equal(elements.boss.hidden,true);
});
test('remote weapons reuse missile models, remove expired shots and never simulate independent firing',()=>{
 class Vec{constructor(){this.a=[0,0,0];this.y=0;}fromArray(a){this.a=a.slice();this.y=a[1];return this;}copy(v){this.a=v.a.slice();this.y=v.y;return this;}}
 const library={window:{}};vm.createContext(library);vm.runInContext(read('flight-link.js'),library);
 const bullets=[],bossShots=[],aaRounds=[],missiles=[],aaSites=[],added=[],removed=[],effects=[];
 const model=()=>({position:new Vec(),quaternion:{fromArray(a){this.a=a.slice();}},userData:{yaw:{rotation:{},visible:true},pitch:{rotation:{}}}});
 const state={window:library.window,V3:Vec,bullets,bossShots,aaRounds,missiles,aaSites,scene:{add:o=>added.push(o),remove:o=>removed.push(o)},missileModel:model,aaModel:model,missileAmmo:6,add:e=>effects.push(e),hitSpark:()=>effects.push('hit'),flak:()=>{},blast:()=>{},explode:()=>{}};
 vm.createContext(state);vm.runInContext(copy.slice(copy.indexOf('const remoteWeaponEvents='),copy.indexOf('function applyRemotePose(')),state);
 const shot=(id,kind)=>({id,kind,pos:[1,2,3],vel:[10,0,0],q:[0,0,0,1],age:1,tracer:true,heavy:false});
 state.packet={simTime:1,projectiles:[shot(1,'bullet'),shot(2,'boss'),shot(3,'aa'),shot(4,'missile')],sites:[],weaponEvents:[{id:1,kind:'hit',at:1,pos:[1,2,3],pal:'fire'}],missileAmmo:4};
 vm.runInContext('applyRemoteWeapons(packet)',state);assert.equal(bullets.length,1);assert.equal(bossShots.length,1);assert.equal(aaRounds.length,1);assert.equal(missiles.length,1);assert.equal(state.missileAmmo,4);const missile=missiles[0];
 vm.runInContext('applyRemoteWeapons(packet)',state);assert.equal(missiles[0],missile);assert.equal(added.length,1);assert.equal(effects.length,1);
 state.packet={simTime:2,projectiles:[],sites:[],weaponEvents:[]};vm.runInContext('applyRemoteWeapons(packet)',state);assert.equal(missiles.length,0);assert.equal(bullets.length,0);assert.equal(removed[0],missile.obj);
 const remoteDemo=copy.slice(copy.indexOf('function updateRemoteDemo('),copy.indexOf('function updateWeaponVisuals('));assert(!remoteDemo.includes('updateWeaponVisuals(dt)'));assert(!remoteDemo.includes('updateMissiles(dt)'));assert(copy.includes('if(e.fireT<=0&&opt.auto&&!remoteMode)'));assert(copy.includes('function fireMissile(manual){\n if(remoteMode)return false;'));
});
test('host assigns stable projectile IDs, launch metadata and bounded event history',()=>{
 const begin=original.indexOf('let nextProjectileId='),end=original.indexOf('const bullets=[],enemies=[];',begin);const state={simT:1,bullets:[],bossShots:[],aaRounds:[],missiles:[]};vm.createContext(state);vm.runInContext(original.slice(begin,end),state);
 vm.runInContext("bullets.push(trackProjectile('bullet',{x:0,y:1,z:2,vx:500,vy:0,vz:0,age:0,tracer:true}))",state);
 const first=vm.runInContext('projectileSnapshot()',state)[0];assert.equal(first.id,1);assert.equal(first.born,1);assert.equal(first.origin[2],2);state.bullets[0].x=50;assert.equal(vm.runInContext('projectileSnapshot()[0].id',state),1);
 vm.runInContext("for(let i=0;i<1000;i++)weaponEffect('hit',[0,0,0])",state);assert.equal(vm.runInContext('weaponEvents.length',state),256);
});
test('host proximity zones include visible explosion smoke, excluding exhaust, delayed or faded smoke',()=>{
 const state={parts:[{kind:'smoke',blastSmoke:true,x:100,y:0,z:0,age:1,life:5,r0:3,r1:15,peak:.6},{kind:'smoke',x:0,y:0,z:0,age:1,life:5,r0:3,r1:15,peak:.6},{kind:'smoke',blastSmoke:true,x:0,y:0,z:0,age:1,life:5,r0:3,r1:15,peak:.6,delay:.1},{kind:'smoke',blastSmoke:true,x:0,y:0,z:0,age:5,life:5,r0:3,r1:15,peak:.6}],player:{pos:{x:0,y:0,z:0}},easeOutCubic:t=>1-(1-t)**3};
 vm.createContext(state);vm.runInContext(original.slice(original.indexOf('function snapshotSmokeZones('),original.indexOf('function projectileSnapshot(')),state);const zones=vm.runInContext('snapshotSmokeZones()',state);assert.equal(zones.length,1);assert.equal(zones[0].pos[0],100);assert(zones[0].radius>3);
});

test('recenter clears sensor rotation and invokes the game heading reset callback',()=>{
 const elements={},root={querySelector:id=>elements[id]||(elements[id]={value:id==='#pitchAxis'?'alpha':'beta'})};let resets=0;
 const window={addEventListener(){}};const context=vm.createContext({window,document:{addEventListener(){}},performance:{now:()=>0}});vm.runInContext(read('sensor-look.js'),context);
 const look=window.createSensorLook({},root,{onRecenter:()=>resets++});elements['#reset'].onclick();assert.equal(resets,1);assert.equal(look.yaw,0);assert.equal(look.pitch,0);
 assert(copy.includes('onRecenter:()=>{initialHeading=null;}'));
});
