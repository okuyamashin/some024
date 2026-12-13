const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../panorama-sensor.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
function setup(){
 let now=0;const elements={},listeners={};
 const context=vm.createContext({document:{querySelector:id=>elements[id]||(elements[id]={getContext:()=>null}),addEventListener(){}},window:{addEventListener:(name,fn)=>listeners[name]=fn},performance:{now:()=>now}});
 vm.runInContext(source,context);vm.runInContext('sensor=true',context);
 return {listeners,read:s=>vm.runInContext(s,context),at:t=>{now=t;},step:t=>{now=t;vm.runInContext(`advance(${t})`,context);},motion:(r=0,up=[0,9.81,0])=>listeners.devicemotion({rotationRate:{alpha:0,beta:0,gamma:r},acceleration:{x:0,y:0,z:0},accelerationIncludingGravity:{x:up[0],y:up[1],z:up[2]}})};
}
test('uses angular rate only and accelerates smoothly instead of matching heading',()=>{
 const s=setup();assert.equal(s.listeners.deviceorientation,undefined);s.motion(20);assert.equal(s.read('yaw'),0);
 s.step(16);assert(s.read('viewSpeed')>0);assert(s.read('viewSpeed')<s.read('targetSpeed'));
 for(let t=32;t<=1000;t+=16){s.at(t);s.motion(20);s.step(t);}
 assert(s.read('yaw*180/Math.PI')>65);assert(s.read('yaw*180/Math.PI')<80);
});
test('stopping decelerates and settles without continuing drift',()=>{
 const s=setup();s.motion(20);for(let t=16;t<=320;t+=16){s.at(t);s.motion(20);s.step(t);}
 const speed=s.read('viewSpeed');s.at(336);s.motion(0);s.step(336);assert(s.read('viewSpeed')>0);assert(s.read('viewSpeed')<speed);
 for(let t=352;t<=2000;t+=16){s.at(t);s.motion(0);s.step(t);}assert.equal(s.read('viewSpeed'),0);
 const angle=s.read('yaw');for(let t=2016;t<2500;t+=16){s.at(t);s.motion(.05);s.step(t);}assert.equal(s.read('yaw'),angle);
});
test('portrait yaw uses only device Y axis regardless of gravity, pitch or roll',()=>{
 const s=setup();s.motion(20);const portrait=s.read('targetSpeed');
 s.at(16);s.listeners.devicemotion({rotationRate:{alpha:300,beta:-200,gamma:20},accelerationIncludingGravity:{x:9.81,y:0,z:0}});
 assert.equal(s.read('targetSpeed'),portrait);
 s.at(32);s.listeners.devicemotion({rotationRate:{alpha:300,beta:-200,gamma:0}});
 assert.equal(s.read('targetSpeed'),0);
 s.at(48);s.listeners.devicemotion({rotationRate:{gamma:-20}});
 assert.equal(s.read('targetSpeed'),-portrait);
});
test('stale or missing rate data stops rotation; resume never integrates hidden time',()=>{
 const s=setup();s.motion(20);s.step(100);s.step(1000);assert.equal(s.read('viewSpeed'),0);const angle=s.read('yaw');
 s.at(1010);s.motion(0);s.step(1020);assert.equal(s.read('yaw'),angle);
 s.listeners.devicemotion({rotationRate:null});assert.equal(s.read('targetSpeed'),0);assert.equal(s.read('motionReady'),false);
});
test('smoothing integrates consistently at different frame rates',()=>{
 function run(dt){const s=setup();s.motion(20);for(let t=dt;t<=960;t+=dt){s.at(t);s.motion(20);s.step(t);}return s.read('yaw');}
 assert(Math.abs(run(16)-run(32))<1e-8);
});
