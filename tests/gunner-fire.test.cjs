const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
class Vec{
 constructor(x=0,y=0,z=0){Object.assign(this,{x,y,z});}clone(){return new Vec(this.x,this.y,this.z);}copy(v){Object.assign(this,{x:v.x,y:v.y,z:v.z});return this;}fromArray(a){return this.copy({x:a[0],y:a[1],z:a[2]});}toArray(){return [this.x,this.y,this.z];}addScaledVector(v,n){this.x+=v.x*n;this.y+=v.y*n;this.z+=v.z*n;return this;}sub(v){this.x-=v.x;this.y-=v.y;this.z-=v.z;return this;}distanceTo(v){return Math.hypot(this.x-v.x,this.y-v.y,this.z-v.z);}normalize(){const n=Math.hypot(this.x,this.y,this.z)||1;this.x/=n;this.y/=n;this.z/=n;return this;}
}
function setup(){
 const window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../flight-link.js'),'utf8'),{window});
 const enemies=[{id:1,pos:new Vec(0,100,-100),hp:3,T:new Vec(0,0,-1),v:0},{id:2,pos:new Vec(0,100,100),hp:3,T:new Vec(0,0,1),v:0}];
 const state={window,sounds:0,engineAudio:{playGun(){state.sounds++;}},V3:Vec,enemies,local:p=>[p.x,p.y,-p.z],player:{fire:0,pos:new Vec(0,100,0),T:new Vec(0,0,-1),R:new Vec(1,0,0),U:new Vec(0,1,0)},tmpA:new Vec(),opt:{speed:0},bullets:[],heightAt:()=>0,trackProjectile:(kind,p)=>p,add(){}};
 vm.createContext(state);vm.runInContext(host.slice(host.indexOf('const gunnerTimers='),host.indexOf('function updateDemo(')),state);return state;
}
test('two gun stations independently fire toward opposite targets and keep separate cooldowns',()=>{
 const s=setup();s.views=[{id:'G1',firing:true,q:[0,0,0,1],fov:60,aspect:1},{id:'G2',firing:true,q:[0,1,0,0],fov:60,aspect:1}];
 vm.runInContext('updateGunnerFire(.016,views)',s);assert.equal(s.bullets.length,4);assert(s.bullets[0].vz<0);assert(s.bullets[2].vz>0);assert.equal(s.bullets[0].gunId,'G1');assert.equal(s.bullets[2].gunId,'G2');
 vm.runInContext('updateGunnerFire(.016,views)',s);assert.equal(s.bullets.length,4);
 vm.runInContext('updateGunnerFire(.06,views)',s);assert.equal(s.bullets.length,8);
 s.views=s.views.slice(0,1);vm.runInContext('updateGunnerFire(.08,views)',s);assert.equal(s.bullets.length,10);assert.equal(vm.runInContext('gunnerTimers.size',s),1);
});
test('empty or occluded gunner views keep control until the view expires',()=>{
 const s=setup();s.views=[{id:'G1',firing:true,q:[0,Math.SQRT1_2,0,Math.SQRT1_2],fov:60,aspect:1}];vm.runInContext('updateGunControl(.1,views)',s);assert.equal(s.bullets.length,0);
 s.views[0].q=[0,0,0,1];s.heightAt=()=>1000;vm.runInContext('updateGunControl(.1,views)',s);assert.equal(s.bullets.length,0);
 assert(host.includes('if(!paused){update(dt);updateCamera(real)}'));
 vm.runInContext('updateGunControl(.1,[])',s);assert.equal(vm.runInContext('gunnerTimers.size',s),0);
 assert.equal(s.bullets.length,2);assert.equal(s.bullets[0].gunId,null);
});

test('connected client switches between host and gunner without stopping or duplicating fire',()=>{
 const s=setup(),view={id:'G1',firing:false,q:[0,1,0,0],fov:60,aspect:1};
 for(const [i,enabled] of [false,true,false,true].entries()){
  view.firing=enabled;s.player.fire-=.1;
  s.updateGunControl(.1,[view]);
  assert.equal(s.bullets.length,(i+1)*2);assert.equal(s.sounds,i+1);
  assert.equal(s.bullets.at(-1).gunId,enabled?'G1':null);
  assert.equal(vm.runInContext('gunnerTimers.size',s),enabled?1:0);
 }
 assert(host.includes('updateGunControl(dt,flightHost.getViews(performance.now()))'));
 assert(host.includes('if(e.s<player.s-900)removeEnemy(i)'));
});

test('client control button names the current controller and sends each change immediately',()=>{
 const client=fs.readFileSync(path.join(__dirname,'../kurobe-sensor.html'),'utf8');
 const messages=[],button={addEventListener(type,fn){this[type]=fn;},setAttribute(name,value){this[name]=value;}};
 const state={remoteMode:true,$:()=>button,performance:{now:()=>10},
  flightReceiver:{fresh:()=>true,sendView:(v,now,force)=>messages.push([v.firing,force])},
  camera:{quaternion:{toArray:()=>[0,0,0,1]},fov:60,aspect:1}};
 vm.runInNewContext(client.slice(client.indexOf('let remoteHasPose='),client.indexOf('const blastHaptics=')),state);
 vm.runInNewContext('remoteHasPose=true;refreshGunUI(true)',state);
 assert.match(button.textContent,/ホスト（銃座に切替）/);assert.equal(button['aria-pressed'],'false');
 button.click();assert.match(button.textContent,/銃座（ホストに戻す）/);assert.equal(button['aria-pressed'],'true');
 button.click();assert.match(button.textContent,/ホスト（銃座に切替）/);
 assert.deepEqual(messages,[[true,true],[false,true]]);
});

test('one sound per pair for automatic and gunner fire, none while idle or cooling down',()=>{
 const s=setup();
 vm.runInContext('fireAutoPair(enemies[0],1)',s);assert.equal(s.sounds,1);
 s.views=[{id:'G1',firing:false,q:[0,0,0,1],fov:60,aspect:1}];
 vm.runInContext('updateGunnerFire(.1,views)',s);assert.equal(s.sounds,1);
 s.views[0].firing=true;
 vm.runInContext('updateGunnerFire(.016,views)',s);assert.equal(s.sounds,2);
 vm.runInContext('updateGunnerFire(.016,views)',s);assert.equal(s.sounds,2);
 s.enemies.length=0;
 vm.runInContext('updateGunnerFire(.1,views)',s);assert.equal(s.sounds,2);
});
