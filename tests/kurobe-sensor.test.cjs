const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const original=read('kurobe3d.html'),copy=read('kurobe-sensor.html');
test('copied flight, guns, enemy and missile simulation remain unchanged',()=>{
 const section=s=>s.slice(s.indexOf('function spawnEnemy('),s.indexOf('/* ---------- クリック'));
 assert(section(copy).length>10000);assert.equal(section(copy),section(original));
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
