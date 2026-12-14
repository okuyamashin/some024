const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function setup(){
 let created=0;const sources=[];
 class Param{constructor(){this.value=0;this.targets=[];}setTargetAtTime(value,time,tau){assert(Number.isFinite(value));this.targets.push({value,time,tau});this.value=value;}}
 class Node{constructor(){this.gain=new Param();this.frequency=new Param();this.Q=new Param();this.pan=new Param();this.playbackRate=new Param();}connect(node){this.connected=node;}start(){sources.push(this);}stop(t){this.stopped=t;}setPeriodicWave(wave){this.wave=wave;}}
 class Audio{constructor(){created++;this.currentTime=0;this.sampleRate=8000;this.state='suspended';this.destination={};}createGain(){return new Node();}createOscillator(){return new Node();}createStereoPanner(){return new Node();}createBiquadFilter(){return new Node();}createBufferSource(){return new Node();}createDynamicsCompressor(){return {threshold:new Param(),knee:new Param(),ratio:new Param(),attack:new Param(),release:new Param(),connect(){}};}createPeriodicWave(real,imag){assert.equal(real.length,imag.length);return {real,imag};}createBuffer(n,len,rate){const data=Array.from({length:n},()=>new Float32Array(len));return {duration:len/rate,getChannelData:i=>data[i]};}async resume(){this.state='running';}}
 const window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../kurobe-audio.js'),'utf8'),{window});
 return {audio:new window.FlightEngineAudio({Audio}),sources,count:()=>created};
}
test('starts muted and does not create an audio context when adjusting volume or game state',()=>{
 const s=setup();assert.equal(s.audio.muted,true);s.audio.setLevel('engine',.4);s.audio.setLevel('master',.2);s.audio.update({speed:300,paused:false,hidden:false});assert.equal(s.count(),0);assert.equal(s.sources.length,0);
});
test('only explicit unmute creates the engine once and opens the output gate',async()=>{
 const s=setup();await s.audio.setMuted(false);assert.equal(s.count(),1);assert.equal(s.sources.length,9);assert.equal(s.audio.gate.gain.value,1);assert.equal(s.audio.muted,false);
 await s.audio.setMuted(true);assert.equal(s.audio.gate.gain.value,0);s.audio.update({speed:320});assert.equal(s.audio.gate.gain.value,0);
 await s.audio.setMuted(false);assert.equal(s.count(),1);assert.equal(s.sources.length,9);assert.equal(s.audio.gate.gain.value,1);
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
 assert(host.indexOf('id="audioControls"')>host.indexOf('爆発の設定</summary>'));assert(host.includes('id="muteBtn" type="button" aria-pressed="true"'));assert(host.includes('kurobe-audio.js?v=18'));
 const controls={},changes=[];
 const $=id=>controls[id]??={addEventListener(type,handler){this[type]=handler;}};
 vm.runInNewContext(host.slice(host.indexOf("for(const channel of ['master'"),host.indexOf("document.addEventListener('visibilitychange'")),{$,refreshFlybyPreview(){},engineAudio:{setLevel:(...args)=>changes.push(args)}});
 for(const channel of ['master','engine','wind','gun','groundGun','heavyGun','flak','bossGun','nearMiss','hit','missile','smallBlast','groundBlast','largeBlast','bossBlast','rumble','smallFlyby','largeFlyby','bossFlyby']){
  const id=channel+'Volume';assert(host.includes('id="'+id+'"'));assert(host.includes('id="'+id+'V"'));
  $(id).input({target:{value:'32'}});assert.deepEqual(changes.at(-1),[channel,.32]);assert.equal($(id+'V').textContent,'32%');
 }
 assert(!client.includes('kurobe-audio.js'));assert(!client.includes('FlightEngineAudio'));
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

test('small explosions respect mute, pause, visibility and independent volume',async()=>{
 const s=setup(),a=s.audio,play=()=>a.playSmallBlast(120,0);
 a.setLevel('smallBlast',.4);play();assert.equal(s.count(),0);
 await a.setMuted(false);assert.equal(a.smallBlast.gain.value,.4);assert.equal(a.smallBlast.connected,a.master);
 const before=s.sources.length;
 a.update({paused:true});play();
 a.update({paused:false,hidden:true});play();
 a.update({hidden:false});a.setLevel('master',0);play();
 a.setLevel('master',.55);a.setLevel('smallBlast',0);play();
 assert.equal(a.smallBlast.gain.value,0);assert.equal(a.missile.gain.value,.7);assert.equal(a.gun.gain.value,.65);
 a.setLevel('smallBlast',.8);await a.setMuted(true);play();assert.equal(s.sources.length,before);
 await a.setMuted(false);play();assert.equal(s.sources.length,before+1);
});

test('small explosions have a short decay, stereo position and distance attenuation',async()=>{
 const s=setup(),a=s.audio;await a.setMuted(false);
 for(const buffer of a.smallBlastSounds){
  const data=buffer.getChannelData(0),rate=a.ctx.sampleRate;
  assert(data.length<rate&&data.length>.4*rate);
  assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  const energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
  assert(energy(data.slice(0,.1*rate))>20*energy(data.slice(-.1*rate)));
  assert(Math.abs(data[0])===0&&Math.abs(data.at(-1))<.001);
 }
 const play=(distance,right,size=1)=>{
  a.playSmallBlast(distance,right,size);
  const source=s.sources.at(-1),gain=source.connected,pan=gain.connected;
  assert.equal(pan.connected,a.smallBlast);assert(!source.loop);assert(a.smallBlastSounds.includes(source.buffer));
  return {level:gain.gain.value,pan:pan.pan.value,rate:source.playbackRate.value};
 };
 const left=play(100,-50),right=play(100,50),far=play(600,300),center=play(0,0);
 assert(left.pan<0&&left.pan===-right.pan);assert.equal(left.level,right.level);
 assert(far.level<right.level&&far.level>0);assert.equal(far.pan,right.pan);
 assert.equal(center.pan,0);assert(Number.isFinite(center.level));
 const small=play(110,0,.5),big=play(110,0,2);
 assert(small.rate>big.rate&&small.level<big.level);
});

test('aircraft and ground explosions use separate channels and each boss sound matches its visual event',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8'),sounds=[],ground=[],large=[],boss=[],effects=[],scheduled=[],visuals=[];
 class Vec{
  constructor(x,y,z){Object.assign(this,{x,y,z});}
  applyMatrix4(m){this.x-=m.offset;return this;}
  length(){return Math.hypot(this.x,this.y,this.z);}
 }
 const state={V3:Vec,camera:{matrixWorldInverse:{offset:10}},engineAudio:{playSmallBlast:(...args)=>sounds.push(args),playGroundBlast:(...args)=>ground.push(args),playLargeBlast:(...args)=>large.push(args),playBossBlast:(...args)=>boss.push(args)},
  heightAt:()=>3,weaponEffect:(...args)=>effects.push(args),
  explode:(...args)=>visuals.push(args),rand:(lo,hi)=>(lo+hi)/2,schedule:(delay,fn)=>scheduled.push({delay,fn}),opt:{shake:false}};
 vm.runInNewContext(host.slice(host.indexOf('function blast('),host.indexOf('const CLEAR=')),state);
 state.blast('small',7,4,0,1,'fire',[1,2,3]);
 state.blast('small',13,0,4,1.5,'fire');
 state.blast('ground',13,4,0,1,'fire');
 state.groundImpact(7,0,.6,'plasma');
 for(const event of scheduled)event.fn();
 assert.deepEqual(boss,[]);
 scheduled.length=0;visuals.length=0;
 state.blast('chain',13,4,0,1,'fire');
 assert.equal(scheduled.length,12);assert.equal(boss.length,0);
 for(const [index,event] of scheduled.entries()){
  state.camera.matrixWorldInverse.offset=index;
  event.fn();
  assert.equal(boss.length,visuals.length);
  if(index<10){
   assert(event.delay<1.6);
   assert.deepEqual(boss[index].slice(3),['chain',index]);
  }else if(index===10){
   assert.equal(event.delay,1.85);assert.deepEqual(boss[index],[5,3,2.4,'main',0]);
  }else{
   assert.equal(event.delay,2.05);assert.equal(boss.length,15);
   assert(boss.slice(11).every(args=>args[3]==='after'));
  }
  for(let j=index;j<visuals.length;j++){
   const [x,y,z,size]=visuals[j];
   assert.deepEqual(boss[j].slice(0,3),[Math.hypot(x-index,y,z),x-index,size]);
  }
 }
 assert.deepEqual(large,[]);
 scheduled.length=0;visuals.length=0;
 state.camera.matrixWorldInverse.offset=10;
 state.blast('large',13,4,0,1,'fire');
 assert.deepEqual(large,[[5,3,1,false]]);
 assert.equal(scheduled.length,3);
 state.camera.matrixWorldInverse.offset=16;
 for(const {delay,fn} of scheduled){
  assert(delay>=.12&&delay<=.5);fn();
  assert.equal(large.length,visuals.length);
  assert.deepEqual(large.at(-1),[5,-3,visuals.at(-1)[3],true]);
 }
 assert.equal(large.length,4);assert.equal(boss.length,15);
 assert.deepEqual(sounds,[[5,-3,1],[5,3,1.5]]);
 assert.deepEqual(ground,[[5,3,1],[5,-3,.6]]);
 assert.deepEqual(JSON.parse(JSON.stringify(effects)),[['explode',[7,4,0],.6,'plasma']]);
 assert(host.includes('data-t="ground"'));assert(host.includes("Digit4:'ground'"));
});

test('ground blast has an independent level, shared mute gate and a longer tail than a small blast',async()=>{
 const s=setup(),a=s.audio,play=()=>a.playGroundBlast(120,-45);
 a.setLevel('groundBlast',.45);play();assert.equal(s.count(),0);
 await a.setMuted(false);assert.equal(a.groundBlast.gain.value,.45);assert.equal(a.groundBlast.connected,a.master);
 const before=s.sources.length;
 a.update({paused:true});play();a.update({paused:false,hidden:true});play();
 a.update({hidden:false});a.setLevel('master',0);play();
 a.setLevel('master',.55);a.setLevel('groundBlast',0);play();
 assert.equal(a.groundBlast.gain.value,0);assert.equal(a.smallBlast.gain.value,.8);
 a.setLevel('groundBlast',.8);await a.setMuted(true);play();assert.equal(s.sources.length,before);
 await a.setMuted(false);play();a.playGroundBlast(700,100);
 const [near,far]=s.sources.slice(before);
 assert(near.connected.gain.value>far.connected.gain.value);
 assert(near.connected.connected.pan.value<0&&far.connected.connected.pan.value>0);
 assert.equal(near.connected.connected.connected,a.groundBlast);
 assert(a.groundBlastSounds.includes(near.buffer));assert(!near.loop);
 for(const buffer of a.groundBlastSounds){
  const data=buffer.getChannelData(0),rate=a.ctx.sampleRate;
  assert(data.length>a.smallBlastSounds[0].getChannelData(0).length);
  assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  const energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
  const tail=energy(data.slice(.8*rate,rate));
  assert(tail>.01&&tail<energy(data.slice(0,.2*rate))*.1);
  assert(Math.abs(data[0])===0&&Math.abs(data.at(-1))<.001);
 }
});

test('ground events stay distinct from near misses and midair missile explosions',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 const calls=[],pos={x:100,y:-1,z:20,addScaledVector(){},toArray(){return [this.x,this.y,this.z];},distanceTo(){return 0;}};
 const missile=(y,age,target)=>({age,pos:{...pos,y},target,vel:{y:0},obj:{position:{copy(){}},lookAt(){}}});
 const target={pos,dead:0,locked:1,obj:{userData:{yaw:{}}}},aircraft={pos:{...pos,y:40},hp:1};
 const state={missileAmmo:6,MISSILE_MAX:6,missileT:1,opt:{auto:false,pal:'fire'},MISSILE_IGNITION_TIME:.35,
  enemies:[aircraft],missiles:[missile(-1,0),missile(10,0,target),missile(40,0,aircraft)],scene:{remove(){}},tmpA:{copy(){return this;},add(){}},
  player:{pos:{x:0,y:10,z:0}},heightAt:()=>0,weaponEffect(){},explode(){},
  playEnemyHitAt:(target,x,y,z)=>calls.push(['air',x,y,z]),
  groundImpact:(...args)=>calls.push(['impact',...args]),blast:(kind)=>calls.push([kind]),
  bossShots:[{x:0,y:10,z:0,vx:0,vy:0,vz:0,age:0},{x:100,y:-1,z:20,vx:0,vy:0,vz:0,age:0}]};
 vm.runInNewContext(host.slice(host.indexOf('function updateBossShots('),host.indexOf('/* ---------- 対空砲陣地'))+
  host.slice(host.indexOf('function updateMissiles('),host.indexOf('const lockV=')),state);
 state.updateBossShots(.01);state.updateMissiles(.01);
 assert.deepEqual(calls,[['impact',100,20,.5,'fire'],['air',100,40,20],['ground'],['impact',100,20,.6,'fire']]);
});

test('large blast and quieter secondary bursts share one level and respect the audio gate',async()=>{
 const s=setup(),a=s.audio;
 const play=()=>{a.playLargeBlast(100,-50);a.playLargeBlast(100,50,.5,true);};
 a.setLevel('largeBlast',.4);play();assert.equal(s.count(),0);
 await a.setMuted(false);
 assert.equal(a.largeBlast.gain.value,.4);assert.equal(a.largeBlast.connected,a.master);
 const before=s.sources.length;
 a.update({paused:true});play();a.update({paused:false,hidden:true});play();
 a.update({hidden:false});a.setLevel('master',0);play();
 a.setLevel('master',.55);a.setLevel('largeBlast',0);play();
 assert.equal(a.largeBlast.gain.value,0);assert.equal(a.smallBlast.gain.value,.8);assert.equal(a.groundBlast.gain.value,.8);
 a.setLevel('largeBlast',.8);await a.setMuted(true);play();assert.equal(s.sources.length,before);
 a.setLevel('smallBlast',0);a.setLevel('groundBlast',0);
 await a.setMuted(false);play();a.playLargeBlast(600,0);
 const [main,secondary,far]=s.sources.slice(before);
 for(const shot of [main,secondary,far]){
  assert.equal(shot.connected.connected.connected,a.largeBlast);assert(!shot.loop);
 }
 assert(main.connected.gain.value>secondary.connected.gain.value);
 assert(main.connected.gain.value>far.connected.gain.value);
 assert(main.connected.connected.pan.value<0&&secondary.connected.connected.pan.value>0);
 assert(a.largeBlastSounds.includes(main.buffer));assert(a.smallBlastSounds.includes(secondary.buffer));
 const rate=a.ctx.sampleRate,energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
 for(const buffer of a.largeBlastSounds){
  const data=buffer.getChannelData(0);
  assert(data.length>secondary.buffer.getChannelData(0).length);
  assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  const tail=energy(data.slice(rate,1.2*rate));
  assert(tail>.01&&tail<energy(data.slice(0,.2*rate))*.1);
  assert(Math.abs(data[0])===0&&Math.abs(data.at(-1))<.001);
 }
});

test('boss sequence builds to one long blast and follows the boss slider and shared gate',async()=>{
 const s=setup(),a=s.audio;
 function sequence(){
  for(let i=0;i<10;i++)a.playBossBlast(200,-50,.7,'chain',i);
  a.playBossBlast(200,0,2.4,'main');
  for(let i=0;i<4;i++)a.playBossBlast(200,50,.8,'after');
 }
 a.setLevel('bossBlast',.4);sequence();assert.equal(s.count(),0);
 await a.setMuted(false);
 assert.equal(a.bossBlast.gain.value,.4);assert.equal(a.bossBlast.connected,a.master);
 const before=s.sources.length;
 a.update({paused:true});sequence();a.update({paused:false,hidden:true});sequence();
 a.update({hidden:false});a.setLevel('master',0);sequence();
 a.setLevel('master',.55);a.setLevel('bossBlast',0);sequence();
 assert.equal(a.bossBlast.gain.value,0);assert.equal(a.largeBlast.gain.value,.8);
 a.setLevel('bossBlast',.8);await a.setMuted(true);sequence();assert.equal(s.sources.length,before);
 for(const channel of ['smallBlast','largeBlast','groundBlast'])a.setLevel(channel,0);
 await a.setMuted(false);sequence();
 const shots=s.sources.slice(before),main=shots[10];
 assert.equal(shots.length,15);
 for(const [i,shot] of shots.entries()){
  assert.equal(shot.connected.connected.connected,a.bossBlast);assert(!shot.loop);
  if(i>0&&i<=10)assert(shot.connected.gain.value>shots[i-1].connected.gain.value);
  if(i>10)assert(shot.connected.gain.value<shots[0].connected.gain.value);
 }
 assert(shots[0].connected.connected.pan.value<0&&shots[14].connected.connected.pan.value>0);
 assert(a.bossBlastSounds.includes(main.buffer));
 const data=main.buffer.getChannelData(0),rate=a.ctx.sampleRate;
 assert(data.length>a.largeBlastSounds[0].getChannelData(0).length);
 assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
 const energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
 const tail=energy(data.slice(2*rate,2.2*rate));
 assert(tail>.01&&tail<energy(data.slice(0,.2*rate))*.1);
 assert(Math.abs(data[0])===0&&Math.abs(data.at(-1))<.001);
});

test('nearby blast rumble fades with distance and age, including flak but excluding hits and gunfire',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 const blasts=[],weaponEvents=[],state={blasts,weaponEvents};
 vm.runInNewContext(host.slice(host.indexOf('function nearbyBlastRumble('),host.indexOf('/* ---------- 描画データの組み立て')),state);
 const at=(x,t=1)=>state.nearbyBlastRumble({x,y:0,z:0},t);
 for(const kind of ['flash','hit','trace'])weaponEvents.push({kind,at:1,pos:[0,0,0]});
 assert.equal(at(0),0);
 weaponEvents.push({kind:'flak',at:1,pos:[0,0,0]});
 assert.equal(at(25),.5);assert.equal(at(50),0);assert.equal(at(0,1.31),0);
 blasts.push({x:0,y:0,z:0,t:1,s:1});
 assert.equal(at(0),1);assert.equal(at(40),.5);assert.equal(at(80),0);
 assert(at(40,1.15)<.5&&at(40,1.15)>0);assert.equal(at(0,1.31),0);
 blasts.push({x:0,y:0,z:0,t:2,s:2});
 assert(at(80,2)>0);
});

test('lingering explosion smoke rumbles near its edge, fading as it disperses',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8'),state={};
 vm.runInNewContext(host.slice(host.indexOf('function smokeRumble('),host.indexOf('/* ---------- 描画データの組み立て')),state);
 const p={x:100,y:0,z:0,blastSmoke:true};
 const at=(x,opacity=.6)=>state.smokeRumble({x,y:0,z:0},p,12,opacity);
 assert.equal(at(0),0);assert.equal(at(53),0);assert.equal(at(70.5),.5);
 assert.equal(at(100),1);assert.equal(at(150),0);
 assert(at(100,.12)>0&&at(100,.12)<1);assert.equal(at(100,.03),0);
 p.blastSmoke=false;assert.equal(at(100),0);
 assert(host.includes('rumble=Math.max(rumble,smokeRumble(player.pos,p,r,a))'));
 assert(host.includes('engineAudio.setRumble(rumble)'));
});

test('one independent rumble loop follows proximity with fast attack, smooth release and no stale replay',async()=>{
 const s=setup(),a=s.audio;
 a.setLevel('rumble',.4);a.setRumble(1);assert.equal(s.count(),0);
 await a.setMuted(false);
 assert.equal(a.rumble.gain.value,.4);assert.equal(a.rumble.connected,a.master);
 const source=a.rumbleSource,amp=a.rumbleGain.gain,samples=source.buffer.getChannelData(0);
 assert(source.loop);assert.equal(source.connected,a.rumbleGain);assert.equal(a.rumbleGain.connected,a.rumble);
 assert(samples.every(x=>Number.isFinite(x)&&Math.abs(x)<1));assert(samples.some(x=>Math.abs(x)>.15));
 assert.equal(amp.value,0);
 const count=s.sources.length;
 a.setRumble(.25);const slow=source.playbackRate.value;
 a.setRumble(2);assert.equal(amp.value,1);assert(source.playbackRate.value>slow);
 const attack=amp.targets.at(-1).tau;
 a.setRumble(0);assert.equal(amp.value,0);assert(amp.targets.at(-1).tau>attack);
 a.setRumble(1);a.setLevel('rumble',0);assert.equal(a.rumble.gain.value,0);
 assert.equal(a.wind.gain.value,.55);assert.equal(a.smallBlast.gain.value,.8);
 a.setLevel('rumble',.7);a.update({paused:true});a.setRumble(.8);assert.equal(amp.value,0);
 a.update({paused:false,hidden:true});a.setRumble(.8);assert.equal(amp.value,0);
 a.update({hidden:false});a.setRumble(.8);assert.equal(amp.value,.8);
 await a.setMuted(true);a.setRumble(.8);assert.equal(amp.value,0);
 await a.setMuted(false);assert.equal(amp.value,0);assert.equal(s.sources.length,count);
});

const listener={pos:{x:0,y:0,z:0},R:{x:1,y:0,z:0}};
test('near misses use the closest point between frames, once per passing enemy shot',async()=>{
 const s=setup(),a=s.audio;
 await a.setMuted(false);const before=s.sources.length;
 const left={x:-7,y:0,z:45},right={x:19,y:0,z:45},far={x:26,y:0,z:45};
 const removed={x:8,y:0,z:10},aa=[left,far,removed],boss=[right];
 const tick=()=>a.updateNearMisses(aa,boss,listener,true);
 tick();removed.z=4;tick();aa.pop();
 a.update({paused:true});tick();a.update({paused:false});
 assert.equal(s.sources.length,before);
 left.z=right.z=far.z=-45;tick();
 const [near,distant]=s.sources.slice(before);
 assert(near.connected.connected.connected.pan.value<0);
 assert(distant.connected.connected.connected.pan.value>0);
 assert(near.connected.frequency.value>distant.connected.frequency.value);
 assert(near.connected.connected.gain.value>distant.connected.connected.gain.value);
 for(const source of [near,distant]){
  assert(a.nearMissSounds.includes(source.buffer));assert(!source.loop);
  assert.equal(source.connected.connected.connected.connected,a.nearMiss);
 }
 tick();left.z=right.z=45;tick();
 assert.equal(s.sources.length,before+2);
});

test('near misses follow the moving listener and never replay a pass from a disabled interval',async()=>{
 const s=setup(),a=s.audio,player={pos:{x:30,y:0,z:0},R:{x:0,y:0,z:1}};
 const round={x:0,y:0,z:-10},step=(x,active=true)=>{
  player.pos.x=x;a.updateNearMisses([round],[],player,active);
 };
 step(30);a.previewNearMiss();assert.equal(s.count(),0);
 await a.setMuted(false);const before=s.sources.length;
 assert.equal(a.nearMiss.gain.value,.7);assert.equal(a.nearMiss.connected,a.master);
 step(30);step(0,false);step(-30);
 a.update({paused:true});step(30);a.previewNearMiss();
 a.update({paused:false,hidden:true});step(-30);a.previewNearMiss();
 a.update({hidden:false});a.setLevel('master',0);step(30);a.previewNearMiss();
 a.setLevel('master',.55);a.setLevel('nearMiss',0);step(-30);a.previewNearMiss();
 await a.setMuted(true);a.setLevel('nearMiss',.43);step(30);a.previewNearMiss();
 await a.setMuted(false);step(-30);assert.equal(s.sources.length,before);
 step(30);assert.equal(s.sources.length,before+1);
 assert(s.sources.at(-1).connected.connected.connected.pan.value<0);
 assert.equal(a.nearMiss.gain.value,.43);assert.equal(a.wind.gain.value,.55);
});

test('near miss preview alternates sides using the same short wind buffers as the host',async()=>{
 const s=setup(),a=s.audio;await a.setMuted(false);
 a.previewNearMiss();a.previewNearMiss();
 const [left,right]=s.sources.slice(-2);
 assert(left.connected.connected.connected.pan.value<0&&right.connected.connected.connected.pan.value>0);
 assert.equal(a.nearMissTracks,null);
 for(const buffer of a.nearMissSounds){
  const data=buffer.getChannelData(0),energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
  assert(buffer.duration<.3&&data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  assert(Math.abs(data[0])===0&&Math.abs(data.at(-1))<.001);
  assert(energy(data.slice(80,320))>1&&energy(data.slice(-240))<.2);
 }
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 assert(host.includes('engineAudio.updateNearMisses(aaRounds,bossShots,player,opt.auto)'));
 assert(host.includes('id="nearMissPreview" type="button" disabled'));
 assert(host.includes('engineAudio.previewNearMiss()'));
});
const smallPlane=(id,x,z)=>({id,kind:'small',pos:{x,y:0,z},hp:3});
test('small aircraft approach louder and higher, pass on the correct side and fade when gone',async()=>{
 const s=setup(),a=s.audio,plane=smallPlane(1,20,-350);
 const tick=()=>a.updateFlybys([plane],listener,.05);
 a.setLevel('smallFlyby',.42);tick();assert.equal(s.count(),0);
 await a.setMuted(false);tick();assert.equal(a.flybys.size,0);
 assert.equal(a.smallFlyby.gain.value,.42);assert.equal(a.smallFlyby.connected,a.master);
 plane.pos.z=-170;tick();
 const v=a.flybys.get(1),far=v.gain.gain.value,pan=v.pan.pan.value,filter=v.filter.frequency.value;
 assert(v.source.loop);assert.equal(v.pan.connected,a.smallFlyby);
 const samples=v.source.buffer.getChannelData(0);
 assert(samples.every(x=>Number.isFinite(x)&&Math.abs(x)<1));assert(samples.some(x=>Math.abs(x)>.25));
 plane.pos.z=-160;tick();assert(v.source.playbackRate.value>1);
 plane.pos.z=0;tick();
 assert(v.gain.gain.value>far&&v.pan.pan.value>pan&&v.filter.frequency.value>filter);
 assert(v.pan.pan.value>0&&v.pan.pan.value<=1);
 plane.pos.z=15;tick();assert(v.source.playbackRate.value<1);
 assert.equal(a.flybys.get(1),v);
 plane.hp=0;tick();assert.equal(a.flybys.size,0);assert.equal(v.gain.gain.value,0);assert(v.source.stopped>0);
 plane.hp=3;plane.pos.x=-20;tick();const left=a.flybys.get(1);assert(left.pan.pan.value<0);
 plane.pos.z=310;tick();assert.equal(a.flybys.size,0);assert(left.source.stopped>0);
});

test('small flyby selects the closest four living small planes and clears loops on pause, mute or volume zero',async()=>{
 const s=setup(),a=s.audio;
 a.setLevel('largeFlyby',0);a.setLevel('bossFlyby',0);
 const planes=[5,4,3,2,1].map(id=>smallPlane(id,id*20,0));
 planes.push({...smallPlane(6,0,1),kind:'large'},{...smallPlane(7,0,2),kind:'boss'},{...smallPlane(8,0,0),hp:0});
 const tick=()=>a.updateFlybys(planes,listener,.016);
 await a.setMuted(false);const count=s.sources.length;
 tick();tick();assert.deepEqual([...a.flybys.keys()],[1,2,3,4]);assert.equal(s.sources.length,count+4);
 assert.equal(a.flybys.get(1).source.buffer,a.flybys.get(2).source.buffer);
 a.update({paused:true});tick();assert.equal(a.flybys.size,0);
 a.update({paused:false,hidden:true});tick();assert.equal(a.flybys.size,0);
 a.update({hidden:false});tick();assert.equal(a.flybys.size,4);
 a.setLevel('smallFlyby',0);tick();assert.equal(a.flybys.size,0);assert.equal(a.engine.gain.value,.7);
 a.setLevel('smallFlyby',.75);tick();await a.setMuted(true);tick();assert.equal(a.flybys.size,0);
 await a.setMuted(false);tick();a.updateFlybys([],listener,.016);assert.equal(a.flybys.size,0);
});

test('flyby preview alternates sides, ends on its own and never starts sound from mute',async()=>{
 const s=setup(),a=s.audio;
 a.previewFlyby('small');assert.equal(s.count(),0);assert.equal(a.flybyPreview,null);
 await a.setMuted(false);
 const step=t=>{a.ctx.currentTime=t;a.updateFlybys([],listener,.016);return a.flybys.get('preview');};
 a.previewFlyby('small');
 assert(step(1).source.playbackRate.value>1);assert(step(1.58).pan.pan.value<0);
 assert(step(2).source.playbackRate.value<1);assert.equal(step(3.2),undefined);
 assert.equal(a.flybyPreview,null);
 a.previewFlyby('small');assert(step(4.78).pan.pan.value>0);
 a.update({paused:true});assert.equal(a.flybyPreview,null);assert.equal(a.flybys.size,0);
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 assert(host.includes('id="flybyPreview" type="button" disabled'));
 assert(host.includes('engineAudio.updateFlybys(opt.auto?enemies:[],player,dt)'));
});

test('large flybys keep their own range, two voices, lower register and volume alongside small planes',async()=>{
 const s=setup(),a=s.audio;
 const large=(id,x,z)=>({...smallPlane(id,x,z),kind:'large'});
 const lead=large(1,25,-460),planes=[lead,large(2,-50,0),large(3,430,0),smallPlane(4,35,0),{...large(5,2,0),kind:'boss'}];
 const tick=()=>a.updateFlybys(planes,listener,.05);
 a.setLevel('bossFlyby',0);a.setLevel('largeFlyby',.5);tick();assert.equal(s.count(),0);
 await a.setMuted(false);tick();assert(!a.flybys.has(1));
 assert.equal(a.largeFlyby.gain.value,.5);assert.equal(a.largeFlyby.connected,a.master);
 const previous=a.flybys.get(3);
 lead.pos.z=-380;tick();assert.equal(a.flybys.size,3);assert(previous.source.stopped>0);
 const v=a.flybys.get(1),other=a.flybys.get(2),small=a.flybys.get(4);
 assert.equal(v.pan.connected,a.largeFlyby);assert.equal(small.pan.connected,a.smallFlyby);
 assert.equal(v.source.buffer,other.source.buffer);assert.notEqual(v.source.buffer,small.source.buffer);
 const samples=v.source.buffer.getChannelData(0);
 assert(samples.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
 function magnitude(hz){
  let re=0,im=0;
  for(let i=0;i<samples.length;i++){
   const angle=2*Math.PI*hz*i/16000;
   re+=samples[i]*Math.cos(angle);im+=samples[i]*Math.sin(angle);
  }
  return Math.hypot(re,im)/samples.length;
 }
 assert(magnitude(57)>.04&&magnitude(59)>.04);
 const far=v.gain.gain.value,filter=v.filter.frequency.value;
 lead.pos.z=-372;tick();assert(v.source.playbackRate.value>1);
 lead.pos.z=0;tick();assert(v.gain.gain.value>far&&v.filter.frequency.value>filter);
 assert(v.pan.pan.value>0&&other.pan.pan.value<0);
 lead.pos.z=15;tick();assert(v.source.playbackRate.value<1);
 lead.hp=0;tick();assert.equal(v.gain.gain.value,0);assert(v.source.stopped>0);
 a.setLevel('largeFlyby',0);tick();assert.equal(a.flybys.size,1);assert.equal(a.flybys.get(4),small);
});

test('large preview switches cleanly between plane types, with independent sides and mute controls',async()=>{
 const s=setup(),a=s.audio;
 const step=t=>{a.ctx.currentTime=t;a.updateFlybys([],listener,.016);return a.flybys.get('preview');};
 a.previewFlyby('large');assert.equal(s.count(),0);
 await a.setMuted(false);a.previewFlyby('small');const small=step(1);
 a.previewFlyby('large');assert(small.source.stopped>1);
 const large=step(2);assert.equal(large.pan.connected,a.largeFlyby);assert(large.source.playbackRate.value>1);
 assert(step(3.5).pan.pan.value<0);assert(step(4).source.playbackRate.value<1);
 assert.equal(step(6.1),undefined);
 a.previewFlyby('large');assert(step(8.6).pan.pan.value>0);
 a.setLevel('largeFlyby',0);assert.equal(step(8.7),undefined);assert.equal(a.flybyPreview,null);
 a.previewFlyby('large');assert.equal(a.flybyPreview,null);
 a.setLevel('largeFlyby',.75);a.previewFlyby('large');step(9);
 await a.setMuted(true);assert.equal(a.flybys.size,0);assert.equal(a.flybyPreview,null);
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 assert(host.includes('id="largeFlybyPreview" type="button" disabled'));
 assert(host.includes("engineAudio.previewFlyby('large')"));
});

test('boss engine follows the approach, holds pitch at steady distance, and fades on defeat',async()=>{
 const s=setup(),a=s.audio,boss={...smallPlane(3,10,-920),kind:'boss'};
 const enemies=[smallPlane(1,-20,10),{...smallPlane(2,20,0),kind:'large'},boss];
 const tick=()=>a.updateFlybys(enemies,listener,.05);
 a.setLevel('bossFlyby',.45);tick();assert.equal(s.count(),0);
 await a.setMuted(false);tick();assert.equal(a.flybys.size,2);
 boss.pos.z=-800;tick();assert.equal(a.flybys.size,3);
 const v=a.flybys.get(3),far=v.gain.gain.value,cutoff=v.filter.frequency.value;
 assert.equal(v.pan.connected,a.bossFlyby);assert.equal(a.bossFlyby.gain.value,.45);
 assert.equal(a.bossFlyby.connected,a.master);assert(v.source.loop);
 assert.notEqual(v.source.buffer,a.flybys.get(2).source.buffer);
 const data=v.source.buffer.getChannelData(0);
 assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
 assert(data.some(x=>Math.abs(x)>.3));
 boss.pos.z=-240;tick();assert(v.source.playbackRate.value>1);
 assert(v.gain.gain.value>far&&far>0);assert(v.filter.frequency.value>cutoff);
 tick();assert.equal(v.source.playbackRate.value,1);assert.equal(a.flybys.get(3),v);
 boss.pos.x=-10;boss.pos.z=-260;tick();
 assert(v.pan.pan.value<0);assert(v.source.playbackRate.value<1);
 boss.hp=0;tick();assert.equal(a.flybys.size,2);assert.equal(v.gain.gain.value,0);assert(v.source.stopped>0);
 boss.hp=1;tick();a.setLevel('bossFlyby',0);tick();assert.deepEqual([...a.flybys.keys()],[1,2]);
 assert.equal(a.bossBlast.gain.value,.8);
});

test('boss preview lasts eight seconds, alternates sides and obeys its own volume and pause',async()=>{
 const s=setup(),a=s.audio;
 const step=t=>{a.ctx.currentTime=t;a.updateFlybys([],listener,.016);return a.flybys.get('preview');};
 a.previewFlyby('boss');assert.equal(s.count(),0);
 await a.setMuted(false);a.setLevel('smallFlyby',0);a.setLevel('largeFlyby',0);
 a.previewFlyby('boss');
 const first=step(2);assert.equal(first.pan.connected,a.bossFlyby);assert(first.source.playbackRate.value>1);
 assert(step(4).pan.pan.value<0);assert(step(6).source.playbackRate.value<1);
 assert.equal(step(8),undefined);assert.equal(a.flybyPreview,null);
 a.previewFlyby('boss');assert(step(12).pan.pan.value>0);
 a.update({paused:true});assert.equal(a.flybys.size,0);assert.equal(a.flybyPreview,null);
 a.update({paused:false});a.setLevel('bossFlyby',0);a.previewFlyby('boss');assert.equal(a.flybyPreview,null);
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 assert(host.includes('id="bossFlybyPreview" type="button" disabled'));
 assert(host.includes("engineAudio.previewFlyby('boss')"));
});

test('aircraft impacts merge close pairs per enemy, vary in pitch and use their own spatial mix',async()=>{
 const s=setup(),a=s.audio,small={kind:'small'},large={kind:'large'},boss={kind:'boss'};
 a.setLevel('hit',.4);a.playHit(small,50,-20);assert.equal(s.count(),0);
 await a.setMuted(false);assert.equal(a.hit.connected,a.master);assert.equal(a.hit.gain.value,.4);
 const before=s.sources.length;
 a.playHit(small,50,-20);a.playHit(large,500,20);a.playHit(boss,150,0);
 a.ctx.currentTime=.02;a.playHit(small,50,-20);
 assert.equal(s.sources.length,before+3);
 a.ctx.currentTime=.075;a.playHit(small,50,-20);
 assert.equal(s.sources.length,before+4);
 const [left,right,center]=s.sources.slice(before);
 for(const shot of s.sources.slice(before)){
  assert.equal(shot.connected.connected.connected,a.hit);assert(!shot.loop);
  assert(a.hitSounds.includes(shot.buffer));
 }
 assert(left.connected.gain.value>right.connected.gain.value);
 assert(left.connected.connected.pan.value<0&&right.connected.connected.pan.value>0);
 assert.equal(center.connected.connected.pan.value,0);
 assert(left.playbackRate.value>right.playbackRate.value&&right.playbackRate.value>center.playbackRate.value);
 const energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
 for(const buffer of a.hitSounds){
  const data=buffer.getChannelData(0);
  assert(buffer.duration<=.2);assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  assert(energy(data.slice(0,240))>1);assert(energy(data.slice(-240))<.1);
 }
 a.ctx.currentTime=1;
 a.update({paused:true});a.playHit(small,0,0);
 a.update({paused:false,hidden:true});a.playHit(small,0,0);
 a.update({hidden:false});a.setLevel('hit',0);a.playHit(small,0,0);
 assert.equal(a.hit.gain.value,0);assert.equal(a.gun.gain.value,.65);
 a.setLevel('hit',.65);a.setLevel('master',0);a.playHit(small,0,0);
 await a.setMuted(true);a.setLevel('master',.55);a.playHit(small,0,0);
 assert.equal(s.sources.length,before+4);
});

test('host sounds live aircraft impacts at the spark position but skips terrain and already defeated aircraft',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 const enemy={hp:1,r:2,pos:{x:3,y:4,z:0}},hits=[],sparks=[];
 class Vec{
  constructor(x,y,z){Object.assign(this,{x,y,z});}
  applyMatrix4(m){this.x-=m.offset;return this;}
  length(){return Math.hypot(this.x,this.y,this.z);}
 }
 const state={V3:Vec,camera:{matrixWorldInverse:{offset:6}},engineAudio:{playHit:(...args)=>hits.push(args)},
  enemies:[enemy],bullets:[],opt:{pal:'fire'},heightAt:()=>0,weaponEffect(){},shortTrace(){},hitSpark:(...args)=>sparks.push(args),
  clamp:(v,min,max)=>Math.max(min,Math.min(max,v))};
 const begin=host.indexOf(' for(let i=bullets.length-1;',host.indexOf('function updateDemo('));
 const end=host.indexOf('// 自機の舵取り',begin);
 vm.runInNewContext(host.slice(host.indexOf('function playEnemyHitAt('),host.indexOf('function hitSpark('))+
  'function tick(dt){'+host.slice(begin,end),state);
 const run=y=>{state.bullets.push({x:3,y,z:-1,vx:0,vy:0,vz:20,age:0});state.tick(.1);};
 run(-1);assert.equal(sparks.length,1);assert.equal(hits.length,0);
 run(4);assert.equal(enemy.hp,0);assert.deepEqual(hits,[[enemy,5,-3]]);
 assert.deepEqual(sparks.at(-1),[3,4,0,'fire']);
 run(4);assert.equal(hits.length,1);
});

test('ground cannon shots have separate volume, stereo position and softer highs at a distance',async()=>{
 const s=setup(),a=s.audio;
 a.setLevel('groundGun',.45);a.playGroundGun(80,0);assert.equal(s.count(),0);
 await a.setMuted(false);const before=s.sources.length;
 assert.equal(a.groundGun.gain.value,.45);assert.equal(a.groundGun.connected,a.master);
 a.update({paused:true});a.playGroundGun(80,0);
 a.update({paused:false,hidden:true});a.playGroundGun(80,0);
 a.update({hidden:false});a.setLevel('master',0);a.playGroundGun(80,0);
 a.setLevel('master',.55);a.setLevel('groundGun',0);a.playGroundGun(80,0);
 assert.equal(a.groundGun.gain.value,0);assert.equal(a.gun.gain.value,.65);
 a.setLevel('groundGun',.7);a.setLevel('gun',0);await a.setMuted(true);a.playGroundGun(80,0);
 assert.equal(s.sources.length,before);
 await a.setMuted(false);a.playGroundGun(100,-50);a.playGroundGun(800,400);
 const [near,far]=s.sources.slice(before);
 for(const shot of [near,far]){
  assert(a.groundGunSounds.includes(shot.buffer));assert(!a.gunSounds.includes(shot.buffer));assert(!shot.loop);
  const filter=shot.connected;assert.equal(filter.type,'lowpass');
  assert.equal(filter.connected.connected.connected,a.groundGun);
 }
 assert(near.connected.frequency.value>far.connected.frequency.value);
 assert(near.connected.connected.gain.value>far.connected.connected.gain.value);
 assert(near.connected.connected.connected.pan.value<0&&far.connected.connected.connected.pan.value>0);
 for(const buffer of a.groundGunSounds){
  const data=buffer.getChannelData(0),energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
  assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  assert(buffer.duration<a.gunSounds[0].duration);
  assert(energy(data.slice(0,240))>1&&energy(data.slice(-240))<.2);
 }
});

test('heavy ground shots have an independent level, spatial filtering and a longer low tail',async()=>{
 const s=setup(),a=s.audio;
 a.playHeavyGun(90,0);assert.equal(s.count(),0);
 await a.setMuted(false);const before=s.sources.length;
 assert.equal(a.heavyGun.gain.value,.75);assert.equal(a.heavyGun.connected,a.master);
 a.update({paused:true});a.playHeavyGun(90,0);
 a.update({paused:false,hidden:true});a.playHeavyGun(90,0);
 a.update({hidden:false});a.setLevel('master',0);a.playHeavyGun(90,0);
 a.setLevel('master',.55);a.setLevel('heavyGun',0);a.playHeavyGun(90,0);
 assert.equal(a.groundGun.gain.value,.7);
 a.setLevel('heavyGun',.4);a.setLevel('groundGun',0);await a.setMuted(true);a.playHeavyGun(90,0);
 assert.equal(s.sources.length,before);
 await a.setMuted(false);a.playHeavyGun(100,50);a.playHeavyGun(1500,-750);
 assert.equal(a.heavyGun.gain.value,.4);assert.equal(s.sources.length,before+2);
 const [near,far]=s.sources.slice(before);
 for(const shot of [near,far]){
  assert(a.heavyGunSounds.includes(shot.buffer));assert(!shot.loop);
  assert.equal(shot.connected.type,'lowpass');
  assert.equal(shot.connected.connected.connected.connected,a.heavyGun);
 }
 assert(near.connected.frequency.value>far.connected.frequency.value);
 assert(near.connected.connected.gain.value>far.connected.connected.gain.value);
 assert(near.connected.connected.connected.pan.value>0&&far.connected.connected.connected.pan.value<0);
 for(const buffer of a.heavyGunSounds){
  const data=buffer.getChannelData(0),energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
  assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  assert(buffer.duration>a.groundGunSounds[0].duration&&buffer.duration<a.groundBlastSounds[0].duration);
  const start=energy(data.slice(0,800)),tail=energy(data.slice(1600,2400));
  assert(start>tail&&tail>1&&energy(data.slice(-800))<tail*.01);
 }
});

test('boss cannon is spatial, with a separate level and a longer tail than ground fire',async()=>{
 const s=setup(),a=s.audio;
 a.playBossGun(300,0);assert.equal(s.count(),0);
 await a.setMuted(false);const before=s.sources.length;
 assert.equal(a.bossGun.gain.value,.75);assert.equal(a.bossGun.connected,a.master);
 a.update({paused:true});a.playBossGun(300,0);
 a.update({paused:false,hidden:true});a.playBossGun(300,0);
 a.update({hidden:false});a.setLevel('master',0);a.playBossGun(300,0);
 a.setLevel('master',.55);a.setLevel('bossGun',0);a.playBossGun(300,0);
 assert.equal(a.bossBlast.gain.value,.8);assert.equal(a.nearMiss.gain.value,.7);
 await a.setMuted(true);a.setLevel('bossGun',.4);a.playBossGun(300,0);
 assert.equal(s.sources.length,before);
 await a.setMuted(false);a.setLevel('bossBlast',0);a.setLevel('nearMiss',0);a.setLevel('heavyGun',0);
 a.playBossGun(250,-100);a.playBossGun(950,400);
 assert.equal(a.bossGun.gain.value,.4);assert.equal(s.sources.length,before+2);
 const [near,far]=s.sources.slice(before);
 for(const shot of [near,far]){
  assert(a.bossGunSounds.includes(shot.buffer));assert(!shot.loop);
  const filter=shot.connected;assert.equal(filter.type,'lowpass');
  assert.equal(filter.connected.connected.connected,a.bossGun);
 }
 assert(near.connected.frequency.value>far.connected.frequency.value);
 assert(near.connected.connected.gain.value>far.connected.connected.gain.value);
 assert(near.connected.connected.connected.pan.value<0&&far.connected.connected.connected.pan.value>0);
 for(const buffer of a.bossGunSounds){
  const data=buffer.getChannelData(0),energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
  assert(buffer.duration>a.heavyGunSounds[0].duration&&buffer.duration<a.bossBlastSounds[0].duration);
  assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  const start=energy(data.slice(0,800)),tail=energy(data.slice(3200,4000));
  assert(start>tail&&tail>1&&energy(data.slice(-800))<tail*.02);
 }
});

test('boss flash plays one positional sound and preview plays it without spawning effects',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 const fx=host.slice(host.indexOf('function bossFx('),host.indexOf('function updateBossShots('));
 const start=fx.indexOf("add({kind:'flash',x:m.x");
 const events=[],matrixWorldInverse={};
 const engineAudio={playBossGun:(...args)=>events.push(args),levels:{bossGun:.75,master:.55}};
 const m={x:1,y:2,z:3,clone(){return {applyMatrix4(matrix){assert.equal(matrix,matrixWorldInverse);return {x:-60,length:()=>320};}};}};
 vm.runInNewContext(fx.slice(start,fx.indexOf('if(opt.layers.smoke)',start)),
  {engineAudio,m,camera:{matrixWorldInverse},add:p=>events.push(p.kind)});
 assert.deepEqual(events,['flash',[320,-60]]);
 const controls={},$=id=>controls[id]??={addEventListener(type,handler){this[type]=handler;}};
 const ui={engineAudio,$,paused:false,document:{hidden:false}};
 vm.runInNewContext(host.slice(host.indexOf('function refreshFlybyPreview('),host.indexOf('function refreshAudioUI(')),ui);
 const button=$('bossGunPreview');
 engineAudio.muted=true;ui.refreshFlybyPreview();assert(button.disabled);
 engineAudio.muted=false;ui.refreshFlybyPreview();assert(!button.disabled);
 button.click();assert.deepEqual(events,['flash',[320,-60],[300,0]]);
 engineAudio.levels.bossGun=0;ui.refreshFlybyPreview();assert(button.disabled);
});

test('flak is a short spatial burst independent of ground fire and lingering rumble',async()=>{
 const s=setup(),a=s.audio;
 a.playFlak(0,0);assert.equal(s.count(),0);
 await a.setMuted(false);const before=s.sources.length;
 assert.equal(a.flak.gain.value,.75);assert.equal(a.flak.connected,a.master);
 a.update({paused:true});a.playFlak(1,0);
 a.update({paused:false,hidden:true});a.playFlak(1,0);
 a.update({hidden:false});a.setLevel('master',0);a.playFlak(1,0);
 a.setLevel('master',.55);a.setLevel('flak',0);a.playFlak(1,0);
 assert.equal(a.heavyGun.gain.value,.75);assert.equal(a.rumble.gain.value,.7);
 await a.setMuted(true);a.setLevel('flak',.5);a.playFlak(1,0);
 assert.equal(s.sources.length,before);
 await a.setMuted(false);a.setLevel('heavyGun',0);a.setLevel('rumble',0);
 a.playFlak(0,0);a.playFlak(25,-20);a.playFlak(400,200);
 const shots=s.sources.slice(before);
 assert.equal(shots.length,3);assert.equal(a.flak.gain.value,.5);
 const filters=shots.map(shot=>{
  assert(a.flakSounds.includes(shot.buffer));assert(!shot.loop);
  const filter=shot.connected;assert.equal(filter.type,'lowpass');
  assert.equal(filter.connected.connected.connected,a.flak);
  return filter;
 });
 const [center,near,far]=filters;
 assert.equal(center.connected.connected.pan.value,0);
 assert(near.connected.connected.pan.value<0&&far.connected.connected.pan.value>0);
 assert(near.frequency.value>far.frequency.value&&near.connected.gain.value>far.connected.gain.value);
 for(const buffer of a.flakSounds){
  const data=buffer.getChannelData(0),energy=xs=>xs.reduce((sum,x)=>sum+x*x,0);
  assert(buffer.duration<a.heavyGunSounds[0].duration&&buffer.duration<a.smallBlastSounds[0].duration);
  assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  const start=energy(data.slice(0,400));
  assert(start>1&&energy(data.slice(-400))<start*.01);
 }
});

test('host plays flak once per air flash even when smoke, sparks and shake are disabled',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 const events=[],matrixWorldInverse={};
 class V3{
  constructor(x,y,z){assert.deepEqual([x,y,z],[7,4,0]);}
  applyMatrix4(m){assert.equal(m,matrixWorldInverse);return {x:-3,length:()=>5};}
 }
 const state={V3,camera:{matrixWorldInverse},player:{pos:{x:0,y:0,z:0}},opt:{layers:{},shake:false},
  add:p=>events.push(p.kind),engineAudio:{playFlak:(...args)=>events.push(args)}};
 vm.runInNewContext(host.slice(host.indexOf('function flak('),host.indexOf('function updateAA(')),state);
 state.flak(7,4,0);
 assert.deepEqual(events,['flash',[5,-3]]);
 assert.equal(host.split('engineAudio.playFlak(').length-1,1);
});

test('host plays each ground sound once at its corresponding flash',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../kurobe3d.html'),'utf8');
 const aa=host.slice(host.indexOf('function updateAA('),host.indexOf('const msBody='));
 const start=aa.indexOf("add({kind:'flash',x:muz.x,y:muz.y,z:muz.z,life:.15");
 const heavy=aa.slice(start,aa.indexOf('if(opt.layers.smoke)',start));
 const light=aa.slice(aa.indexOf("add({kind:'flash',x:muz.x,y:muz.y,z:muz.z,life:.05"),aa.indexOf('a.burst++;'));
 assert.equal(aa.match(/engineAudio\.playHeavyGun\(/g).length,1);
 assert.equal(aa.match(/engineAudio\.playGroundGun\(/g).length,1);
 const events=[],matrixWorldInverse={};
 const muz={x:7,y:4,z:0,clone(){return {applyMatrix4(m){assert.equal(m,matrixWorldInverse);return {x:-3,length:()=>5};}};}};
 for(const [snippet,method] of [[light,'playGroundGun'],[heavy,'playHeavyGun']]){
  events.length=0;
  vm.runInNewContext(snippet,{muz,camera:{matrixWorldInverse},add:p=>events.push(p.kind),engineAudio:{[method]:(...args)=>events.push(args)}});
  assert.deepEqual(events,['flash',[5,-3]]);
 }
});
