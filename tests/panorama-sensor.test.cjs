const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../panorama-sensor.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
function setup(){
 let now=0;const elements={},listeners={};
 const context=vm.createContext({document:{querySelector:id=>elements[id]||(elements[id]={checked:true,getContext:()=>null}),addEventListener(){}},window:{addEventListener:(name,fn)=>listeners[name]=fn},performance:{now:()=>now}});
 vm.runInContext(source,context);vm.runInContext('sensor=true',context);
 return {elements,read:s=>vm.runInContext(s,context),at:t=>{now=t;},orient:a=>listeners.deviceorientation({alpha:a,beta:90,gamma:0}),motion:(r=0,a=0,gravityOnly=false)=>listeners.devicemotion({rotationRate:{alpha:r,beta:0,gamma:0},acceleration:gravityOnly?null:{x:a,y:0,z:0},accelerationIncludingGravity:{x:0,y:0,z:9.81}})};
}
test('locks after quiet dwell, ignores heading drift, resumes without a jump at 4x',()=>{
 const s=setup();s.motion();s.orient(0);s.at(100);s.motion();s.orient(1);
 assert(Math.abs(s.read('yaw*180/Math.PI')+4)<1e-8);
 s.at(350);s.motion();assert.equal(s.read('locked'),true);
 const frozen=s.read('yaw');s.orient(20);assert.equal(s.read('yaw'),frozen);
 s.at(400);s.motion(2);s.orient(22);assert.equal(s.read('yaw'),frozen);
 s.orient(23);assert(Math.abs(s.read('yaw*180/Math.PI')+8)<1e-8);
});
test('slow deliberate rotation does not enter lock; hysteresis avoids flicker',()=>{
 const s=setup();for(let t=0;t<1000;t+=50){s.at(t);s.motion(.3);}assert.equal(s.read('locked'),false);
 for(let t=1000;t<=1400;t+=50){s.at(t);s.motion();}assert.equal(s.read('locked'),true);
 s.at(1450);s.motion(.3);assert.equal(s.read('locked'),true);
 s.at(1500);s.motion(.6);assert.equal(s.read('locked'),false);
});
test('missing motion data preserves orientation fallback, stale lock cannot jump',()=>{
 const s=setup();s.orient(0);s.motion(null);s.orient(2);assert(Math.abs(s.read('yaw*180/Math.PI')+8)<1e-8);
 s.motion();s.at(350);s.motion();s.orient(20);const before=s.read('yaw');
 s.at(1000);s.orient(50);assert.equal(s.read('yaw'),before);assert.equal(s.read('locked'),false);
});
test('gravity-only acceleration and disabling static lock',()=>{
 const s=setup();for(let t=0;t<=400;t+=50){s.at(t);s.motion(0,0,true);}assert.equal(s.read('locked'),true);
 s.elements['#stabilize'].checked=false;s.elements['#stabilize'].onchange();assert.equal(s.read('locked'),false);
 s.orient(0);s.orient(5);assert(Math.abs(s.read('yaw*180/Math.PI')+20)<1e-8);
});
