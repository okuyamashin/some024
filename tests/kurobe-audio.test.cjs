const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function setup(){
 let created=0;const sources=[];
 class Param{constructor(){this.value=0;this.targets=[];}setTargetAtTime(value,time,tau){assert(Number.isFinite(value));this.targets.push({value,time,tau});this.value=value;}}
 class Node{constructor(){this.gain=new Param();this.frequency=new Param();this.Q=new Param();this.pan=new Param();this.playbackRate=new Param();}connect(node){this.connected=node;}start(){sources.push(this);}setPeriodicWave(wave){this.wave=wave;}}
 class Audio{constructor(){created++;this.currentTime=0;this.sampleRate=8000;this.state='suspended';this.destination={};}createGain(){return new Node();}createOscillator(){return new Node();}createStereoPanner(){return new Node();}createBiquadFilter(){return new Node();}createBufferSource(){return new Node();}createDynamicsCompressor(){return {threshold:new Param(),knee:new Param(),ratio:new Param(),attack:new Param(),release:new Param(),connect(){}};}createPeriodicWave(real,imag){assert.equal(real.length,imag.length);return {real,imag};}createBuffer(n,len){const data=Array.from({length:n},()=>new Float32Array(len));return {getChannelData:i=>data[i]};}async resume(){this.state='running';}}
 const window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../kurobe-audio.js'),'utf8'),{window});
 return {audio:new window.FlightEngineAudio({Audio}),sources,count:()=>created};
}
test('starts muted and does not create an audio context when adjusting volume or game state',()=>{
 const s=setup();assert.equal(s.audio.muted,true);s.audio.setLevel('engine',.4);s.audio.setLevel('master',.2);s.audio.update({speed:300,paused:false,hidden:false});assert.equal(s.count(),0);assert.equal(s.sources.length,0);
});
test('only explicit unmute creates the engine once and opens the output gate',async()=>{
 const s=setup();await s.audio.setMuted(false);assert.equal(s.count(),1);assert.equal(s.sources.length,8);assert.equal(s.audio.gate.gain.value,1);assert.equal(s.audio.muted,false);
 await s.audio.setMuted(true);assert.equal(s.audio.gate.gain.value,0);s.audio.update({speed:320});assert.equal(s.audio.gate.gain.value,0);
 await s.audio.setMuted(false);assert.equal(s.count(),1);assert.equal(s.sources.length,8);assert.equal(s.audio.gate.gain.value,1);
});
test('pause and hidden gate engine audio without overriding the user mute setting',async()=>{
 const s=setup();await s.audio.setMuted(false);s.audio.update({paused:true});assert.equal(s.audio.gate.gain.value,0);s.audio.update({paused:false,hidden:true});assert.equal(s.audio.gate.gain.value,0);
 s.audio.update({hidden:false});assert.equal(s.audio.gate.gain.value,1);await s.audio.setMuted(true);s.audio.update({paused:false,hidden:false});assert.equal(s.audio.gate.gain.value,0);
});
test('speed increases rotor and shaft frequencies; master and engine volumes remain independent',async()=>{
 const s=setup();s.audio.update({speed:60});await s.audio.setMuted(false);const low=s.audio.voices[0].carrier.frequency.value;
 assert(low<40);assert(s.audio.voices[0].mechanical.frequency.value<170);s.audio.ctx.currentTime=1;s.audio.update({speed:320});assert(s.audio.voices[0].carrier.frequency.value>low);assert(s.audio.voices[0].rotor.frequency.value>15);
 s.audio.setLevel('master',.3);s.audio.setLevel('engine',.8);assert.equal(s.audio.master.gain.value,.3);assert.equal(s.audio.engine.gain.value,.8);assert.equal(s.audio.muted,false);
});
test('host shows sound controls below explosion settings, client never loads sound code',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8'),client=fs.readFileSync(path.join(__dirname,'../kurobe-sensor.html'),'utf8');
 assert(host.indexOf('id="audioControls"')>host.indexOf('爆発の設定</summary>'));assert(host.includes('id="muteBtn" type="button" aria-pressed="true"'));assert(host.includes('kurobe-audio.js?v=4'));assert(host.includes('id="gunVolume"'));assert(host.includes("['gunVolume','gun']"));assert(host.includes('id="missileVolume"'));assert(host.includes("['missileVolume','missile']"));assert(!client.includes('kurobe-audio.js'));assert(!client.includes('FlightEngineAudio'));
});

test('wind rises with speed and turning, with an independent wind volume',async()=>{
 const s=setup();s.audio.setLevel('wind',.4);assert.equal(s.count(),0);await s.audio.setMuted(false);assert.equal(s.audio.wind.gain.value,.4);
 s.audio.ctx.currentTime=1;s.audio.update({speed:60,bank:0,turnRate:0});const slow=s.audio.windAir.gain.value;
 s.audio.ctx.currentTime=2;s.audio.update({speed:320});assert(s.audio.windAir.gain.value>slow);const straight=s.audio.windAir.gain.value;
 s.audio.ctx.currentTime=3;s.audio.update({bank:.8,turnRate:.3});assert(s.audio.windAir.gain.value>straight);assert(s.audio.windPan.pan.value>0);
 s.audio.setLevel('wind',0);assert.equal(s.audio.wind.gain.value,0);assert.equal(s.audio.engine.gain.value,.7);assert.equal(s.audio.muted,false);
 await s.audio.setMuted(true);assert.equal(s.audio.gate.gain.value,0);
});

test('machine gun follows the output gate and has its own volume',async()=>{
 const s=setup(),a=s.audio;
 a.setLevel('gun',.35);a.playGun();assert.equal(s.count(),0);
 await a.setMuted(false);
 assert.equal(a.gun.gain.value,.35);assert.equal(a.gun.connected,a.master);
 const before=s.sources.length;
 a.update({paused:true});a.playGun();
 a.update({paused:false,hidden:true});a.playGun();
 a.update({hidden:false});a.setLevel('gun',0);a.playGun();
 assert.equal(a.gun.gain.value,0);assert.equal(a.engine.gain.value,.7);assert.equal(a.wind.gain.value,.55);
 a.setLevel('gun',.8);a.setLevel('master',0);a.playGun();
 a.setLevel('master',.55);await a.setMuted(true);a.playGun();
 assert.equal(s.sources.length,before);
 await a.setMuted(false);a.playGun();assert.equal(s.sources.length,before+1);
});
test('short varied gun sounds reuse buffers and decay across successive shots',async()=>{
 const s=setup(),a=s.audio;await a.setMuted(false);
 const before=s.sources.length;
 for(let i=0;i<16;i++)a.playGun();
 const shots=s.sources.slice(before);
 assert.equal(shots.length,16);
 assert(new Set(shots.map(s=>s.buffer)).size<shots.length);
 for(const [i,shot] of shots.entries()){
  assert.equal(shot.connected,a.gun);assert(!shot.loop);
  assert(shot.playbackRate.value>=.97&&shot.playbackRate.value<=1.03);
  if(i)assert.notEqual(shot.buffer,shots[i-1].buffer);
  const samples=shot.buffer.getChannelData(0);
  assert(samples.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  const peak=(start,end)=>Math.max(...samples.slice(start*a.ctx.sampleRate,end*a.ctx.sampleRate).map(Math.abs));
  assert(peak(0,.04)>.2);assert(peak(.08,.14)>.005);assert(peak(.18,.22)<.15);
 }
});

test('missile release and ignition share a dedicated volume and respect the output gate',async()=>{
 const s=setup(),a=s.audio;
 const play=()=>{a.playMissile('release',-1);a.playMissile('ignition',-1);};
 a.setLevel('missile',.42);play();assert.equal(s.count(),0);
 await a.setMuted(false);
 assert.equal(a.missile.gain.value,.42);assert.equal(a.missile.connected,a.master);
 const before=s.sources.length;
 a.update({paused:true});play();
 a.update({paused:false,hidden:true});play();
 a.update({hidden:false});a.setLevel('master',0);play();
 a.setLevel('master',.55);a.setLevel('missile',0);play();
 assert.equal(a.missile.gain.value,0);assert.equal(a.gun.gain.value,.65);
 a.setLevel('missile',.7);await a.setMuted(true);play();
 assert.equal(s.sources.length,before);
 await a.setMuted(false);play();a.playMissile('release',1);
 const shots=s.sources.slice(before);
 assert.equal(shots.length,3);
 for(const shot of shots){
  assert(!shot.loop);assert.equal(shot.connected.connected,a.missile);
  const data=shot.buffer.getChannelData(0);
  assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  assert(data.some(x=>Math.abs(x)>.15));
  assert.equal(Math.abs(data[0]),0);assert(Math.abs(data.at(-1))<.001);
 }
 const [left,jet,right]=shots;
 assert(left.connected.pan.value<jet.connected.pan.value&&jet.connected.pan.value<0);
 assert(right.connected.pan.value>0);assert.equal(left.buffer,right.buffer);
 assert(left.buffer.getChannelData(0).length<a.ctx.sampleRate*.35);
 const noise=jet.buffer.getChannelData(0);
 assert(noise.length>a.ctx.sampleRate);
 const energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
 assert(energy(noise.slice(0,1600))>10*energy(noise.slice(-1600)));
});

test('host plays each launch stage once on game time, including overlapping manual and automatic launches',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 const code=host.slice(host.indexOf('const MISSILE_IGNITION_TIME='),host.indexOf('function drawLock('));
 class Vec{
  constructor(){this.y=0;}
  clone(){return new Vec();} copy(){return this;} add(){return this;}
  multiplyScalar(){return this;} addScaledVector(){return this;}
  normalize(){return this;} length(){return 1;} distanceTo(){return 500;}
 }
 const events=[],target={pos:new Vec()};
 const state={PATH:true,paused:false,missileAmmo:6,MISSILE_MAX:6,MISSILE_RELOAD:2.5,missileReload:0,
  missileSide:1,missileT:0,missiles:[],enemies:[],V3:Vec,tmpA:new Vec(),rand:()=>1,
  opt:{auto:false,speed:140,layers:{smoke:false}},player:{T:new Vec(),pos:new Vec(),obj:{updateMatrixWorld(){},localToWorld:p=>p}},
  missileTarget:()=>null,missileModel:()=>({position:new Vec(),lookAt(){}}),scene:{add(){}},
  heightAt:()=>-100,trackProjectile:(kind,p)=>p,engineAudio:{playMissile:(stage,side)=>events.push([stage,side])}};
 vm.runInNewContext(code,state);
 assert.equal(state.fireMissile(true),false);
 state.missileTarget=()=>target;state.paused=true;
 assert.equal(state.fireMissile(true),false);
 state.paused=false;state.missileAmmo=0;assert.equal(state.fireMissile(true),false);
 assert.deepEqual(events,[]);
 state.missileAmmo=6;assert.equal(state.fireMissile(true),true);
 state.updateMissiles(.2);state.opt.auto=true;state.updateMissiles(.1);
 assert.deepEqual(events,[['release',-1],['release',1]]);
 state.updateMissiles(.06);state.updateMissiles(.05);
 assert.deepEqual(events.slice(2),[['ignition',-1]]);
 state.updateMissiles(.15);state.updateMissiles(.1);
 assert.deepEqual(events.slice(2),[['ignition',-1],['ignition',1]]);
});
