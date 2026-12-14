'use strict';
// ホスト専用。明示的なミュート解除まではAudioContextも音源も作らない。
window.FlightEngineAudio=class FlightEngineAudio{
 constructor({Audio=window.AudioContext||window.webkitAudioContext}={}){
  this.Audio=Audio;this.ctx=null;this.muted=true;
  this.levels={master:.55,engine:.7,wind:.55,gun:.65,groundGun:.7,heavyGun:.75,flak:.75,bossGun:.75,nearMiss:.7,hit:.65,missile:.7,smallBlast:.8,groundBlast:.8,largeBlast:.8,bossBlast:.8,rumble:.7,smallFlyby:.75,largeFlyby:.75,bossFlyby:.75};
  this.nearMissTracks=null;this.nearMissSide=-1;this.nearMissRange=25;
  this.flybys=new Map();this.flybyPreview=null;
  this.flybyTypes={
   small:{channel:'smallFlyby',range:300,limit:4,falloff:75,shift:.32,speed:190,offset:18,side:1,
    gain:1.45,response:.035,cutoff:near=>750+3500*near},
   large:{channel:'largeFlyby',range:450,limit:2,falloff:125,shift:.24,speed:180,offset:26,side:1,
    gain:1.5,response:.065,cutoff:near=>380+2400*near*near},
   boss:{channel:'bossFlyby',range:900,limit:1,falloff:325,shift:.17,speed:225,offset:60,side:1,
    gain:1.55,response:.12,cutoff:near=>300+1650*near*near}
  };
  this.speed=140;this.bank=0;this.turnRate=0;this.paused=false;this.hidden=false;this.voices=[];this.lastUpdate=-Infinity;this.gateTarget=null;this.error='';
 }
 create(){
  if(this.ctx)return;
  if(!this.Audio)throw Error('このブラウザでは音声を再生できません');
  const c=this.ctx=new this.Audio();
  for(const [name,level] of Object.entries(this.levels)){
   this[name]=c.createGain();this[name].gain.value=level;
  }
  for(const name of Object.keys(this.levels))if(name!=='master')this[name].connect(this.master);
  this.largeBlastSounds=Array.from({length:2},()=>this.createLargeBlastSound());
  this.bossBlastSounds=[this.createBossBlastSound()];
  this.smallBlastSounds=Array.from({length:3},()=>this.createSmallBlastSound());
  this.groundBlastSounds=Array.from({length:2},()=>this.createGroundBlastSound());
  this.missileSounds={release:this.createMissileSound('release'),ignition:this.createMissileSound('ignition')};
  // ミュート解除時に数種類だけ合成し、連射中はバッファを再利用する。
  this.gunSounds=Array.from({length:6},()=>this.createGunSound());
  this.groundGunSounds=Array.from({length:5},()=>this.createGroundGunSound());
  this.heavyGunSounds=Array.from({length:3},()=>this.createHeavyGunSound());
  this.bossGunSounds=Array.from({length:3},()=>this.createBossGunSound());
  this.flakSounds=Array.from({length:4},()=>this.createFlakSound());
  this.nearMissSounds=Array.from({length:4},()=>this.createNearMissSound());
  this.hitSounds=Array.from({length:4},()=>this.createHitSound());
  this.lastHitAt=new WeakMap();
  this.lastGunSound=0;
  this.limiter=c.createDynamicsCompressor();this.limiter.threshold.value=-16;this.limiter.knee.value=18;this.limiter.ratio.value=3.5;this.limiter.attack.value=.01;this.limiter.release.value=.2;
  this.gate=c.createGain();this.gate.gain.value=0;
  this.master.connect(this.limiter);this.limiter.connect(this.gate);this.gate.connect(c.destination);
  // 低い回転音と倍音。二基をわずかにずらして、規則的すぎない唸りを作る。
  const real=new Float32Array(9),imag=new Float32Array([0,1,.42,.24,.14,.09,.06,.04,.025]);
  const wave=c.createPeriodicWave(real,imag);
  for(const side of [-1,1]){
   const load=Math.max(0,Math.min(1,(this.speed-60)/260)),shaft=38+load*34,detune=1+side*.008;
   const carrier=c.createOscillator();carrier.setPeriodicWave(wave);carrier.frequency.value=shaft*detune;
   const filter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.value=650;filter.Q.value=.45;
   const amp=c.createGain();amp.gain.value=.14;
   const pan=c.createStereoPanner();pan.pan.value=side*.28;
   carrier.connect(filter);filter.connect(amp);amp.connect(pan);pan.connect(this.engine);
   const rotor=c.createOscillator(),depth=c.createGain();rotor.type='sine';rotor.frequency.value=(9+load*9)*detune;depth.gain.value=.055;rotor.connect(depth);depth.connect(amp.gain);
   const mechanical=c.createOscillator(),whine=c.createGain();mechanical.type='sine';mechanical.frequency.value=shaft*4.1*detune;whine.gain.value=.022;mechanical.connect(whine);whine.connect(pan);
   this.voices.push({carrier,rotor,mechanical,filter,side});
   carrier.start();rotor.start();mechanical.start();
  }
  // 小さな帯域ノイズで機械の擦れを足す。
  const buffer=c.createBuffer(1,c.sampleRate,c.sampleRate),data=buffer.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
  const noise=c.createBufferSource();noise.buffer=buffer;noise.loop=true;
  const band=c.createBiquadFilter();band.type='bandpass';band.frequency.value=210;band.Q.value=.7;
  const gain=c.createGain();gain.gain.value=.045;noise.connect(band);band.connect(gain);gain.connect(this.engine);noise.start();this.noise=noise;this.noiseBand=band;
  // 左右で異なる長めのノイズを、風切りの高域と空気圧の低域へ分ける。
  const windBuffer=c.createBuffer(2,c.sampleRate*5,c.sampleRate);
  for(let channel=0;channel<2;channel++){const values=windBuffer.getChannelData(channel);for(let i=0;i<values.length;i++)values[i]=Math.random()*2-1;}
  this.windSource=c.createBufferSource();this.windSource.buffer=windBuffer;this.windSource.loop=true;
  this.windHigh=c.createBiquadFilter();this.windHigh.type='highpass';this.windHigh.frequency.value=100;this.windHigh.Q.value=.45;
  this.windLow=c.createBiquadFilter();this.windLow.type='lowpass';this.windLow.frequency.value=1800;this.windLow.Q.value=.4;
  this.windAir=c.createGain();this.windAir.gain.value=0;
  this.windRumbleFilter=c.createBiquadFilter();this.windRumbleFilter.type='lowpass';this.windRumbleFilter.frequency.value=180;this.windRumbleFilter.Q.value=.5;
  this.windRumble=c.createGain();this.windRumble.gain.value=0;
  this.windPan=c.createStereoPanner();this.windPan.pan.value=0;
  this.windSource.connect(this.windHigh);this.windHigh.connect(this.windLow);this.windLow.connect(this.windAir);this.windAir.connect(this.windPan);
  this.windHigh.connect(this.windRumbleFilter);this.windRumbleFilter.connect(this.windRumble);this.windRumble.connect(this.windPan);this.windPan.connect(this.wind);this.windSource.start();
  this.rumbleSource=c.createBufferSource();this.rumbleSource.buffer=this.createRumbleSound();this.rumbleSource.loop=true;
  this.rumbleGain=c.createGain();this.rumbleGain.gain.value=0;this.rumbleTarget=0;
  this.rumbleSource.connect(this.rumbleGain);this.rumbleGain.connect(this.rumble);this.rumbleSource.start();
  this.updateTone(true);
 }
 createFlybySound(kind){
  // 機種ごとに波形を共有し、再生速度と位置は機体ごとに変える。
  const rate=16000,length=(kind==='boss'?4:2)*rate,overlap=.05*rate,tau=2*Math.PI;
  const buffer=this.ctx.createBuffer(1,length,rate),data=buffer.getChannelData(0);
  let low=0,high=0,pressure=0;
  for(let i=0;i<length+overlap;i++){
   const t=i/rate,n=Math.random()*2-1;
   low+=.1*(n-low);high+=.67*(n-high);
   let sample;
   if(kind==='boss'){
    // 前方に留まる間もゆっくりうねる多発機の低音。中低域に機関の倍音を残す。
    const a=tau*39*t,b=tau*39.75*t,c=tau*43.25*t;
    const engines=.22*Math.sin(a)+.17*Math.sin(b)+.16*Math.sin(c)+.19*Math.sin(2*b);
    const metal=.16*Math.sin(3*a)+.115*Math.sin(4*c)+.07*Math.sin(6*b);
    const pulse=.86+.1*Math.sin(tau*6*t)+.08*Math.sin(tau*1.25*t);
    pressure+=.011*(n-pressure);
    const rush=(2.15*(low-pressure)+.36*(high-low))*(1+.22*Math.sin(tau*.5*t));
    sample=.94*Math.tanh((engines+metal)*pulse+rush);
   }else if(kind==='large'){
    // 少し回転のずれた二基の唸りと、翼が空気を押す低い風圧音。
    const a=tau*57*t,b=tau*59*t;
    const engines=.23*(Math.sin(a)+Math.sin(b))+.16*(Math.sin(2*a)+Math.sin(2*b))+.105*Math.sin(3*a)+.085*Math.sin(4*b);
    pressure+=.016*(n-pressure);
    const rush=1.55*(low-pressure)+.44*(high-low);
    sample=.92*Math.tanh(engines*(.88+.12*Math.sin(tau*11*t))+rush);
   }else{
    const phase=tau*108*t+.22*Math.sin(tau*7*t);
    const rotor=.25*Math.sin(phase)+.18*Math.sin(phase*2)+.1*Math.sin(phase*3)+.055*Math.sin(phase*5);
    const pulse=.83+.17*Math.sin(tau*18*t);
    sample=.9*Math.tanh(rotor*pulse+.67*(high-low)+.065*Math.sin(tau*754*t));
   }
   if(i<length)data[i]=sample;
   else{
    const j=i-length,mix=j/overlap;
    data[j]=sample*(1-mix)+data[j]*mix;
   }
  }
  return buffer;
 }
 previewFlyby(kind){
  const type=this.flybyTypes[kind];
  if(!this.canPlayEffect()||!type||!this.levels[type.channel])return;
  const previous=this.flybys.get('preview');
  if(previous)this.stopFlyby('preview',previous);
  type.side*=-1;
  this.flybyPreview={start:this.ctx.currentTime,kind,side:type.side};
 }
 startFlyby(id,kind){
  const c=this.ctx,type=this.flybyTypes[kind];
  const source=c.createBufferSource(),filter=c.createBiquadFilter(),gain=c.createGain(),pan=c.createStereoPanner();
  if(!type.buffer)type.buffer=this.createFlybySound(kind);
  source.buffer=type.buffer;source.loop=true;
  filter.type='lowpass';filter.Q.value=.55;gain.gain.value=0;
  source.connect(filter);filter.connect(gain);gain.connect(pan);pan.connect(this[type.channel]);
  source.start(0,Math.random()*source.buffer.duration);
  const voice={source,filter,gain,pan,distance:null};
  this.flybys.set(id,voice);
  return voice;
 }
 stopFlyby(id,voice){
  const t=this.ctx.currentTime;
  voice.gain.gain.setTargetAtTime(0,t,.02);
  voice.source.stop(t+.12);
  this.flybys.delete(id);
 }
 clearFlybys(){
  this.flybyPreview=null;
  for(const [id,voice] of this.flybys)this.stopFlyby(id,voice);
 }
 updateFlybys(enemies,player,dt){
  if(!this.canPlayEffect()){this.clearFlybys();return;}
  const t=this.ctx.currentTime,nearby=[];
  for(const [kind,type] of Object.entries(this.flybyTypes)){
   if(!this.levels[type.channel])continue;
   const candidates=[];
   for(const e of enemies){
    if(e.kind!==kind||e.hp<=0)continue;
    const x=e.pos.x-player.pos.x,y=e.pos.y-player.pos.y,z=e.pos.z-player.pos.z;
    const distance=Math.hypot(x,y,z);
    if(distance<type.range)candidates.push({id:e.id,kind,distance,right:x*player.R.x+y*player.R.y+z*player.R.z});
   }
   candidates.sort((a,b)=>a.distance-b.distance);
   nearby.push(...candidates.slice(0,type.limit));
  }
  // 試聴は飛行状態に触れず、自機の脇を通る音だけを同じ処理に渡す。
  if(this.flybyPreview){
   const {kind,side,start}=this.flybyPreview;
   const {range,speed,offset,channel}=this.flybyTypes[kind];
   const along=range-speed*(t-start),right=side*offset;
   const distance=Math.hypot(along,right);
   if(!this.levels[channel]||along<=-range)this.flybyPreview=null;
   else if(distance<range)nearby.push({id:'preview',kind,distance,right,closing:speed*along/distance});
  }
  for(const [id,voice] of this.flybys){
   if(!nearby.some(e=>e.id===id))this.stopFlyby(id,voice);
  }
  for(const e of nearby){
   const type=this.flybyTypes[e.kind];
   const v=this.flybys.get(e.id)||this.startFlyby(e.id,e.kind);
   // 距離の変化から接近速度を求め、すれ違う瞬間に滑らかに音程を下げる。
   const closing=e.closing??(v.distance!==null&&dt>0?(v.distance-e.distance)/dt:0);
   v.distance=e.distance;
   const pitch=1+type.shift*Math.tanh(closing/185);
   const near=(1-e.distance/type.range)/Math.hypot(1,e.distance/type.falloff);
   v.source.playbackRate.setTargetAtTime(pitch,t,.04);
   v.filter.frequency.setTargetAtTime(type.cutoff(near),t,.04);
   v.pan.pan.setTargetAtTime(.94*e.right/Math.max(5,e.distance),t,.025);
   v.gain.gain.setTargetAtTime(type.gain*near,t,type.response);
  }
 }
 createRumbleSound(){
  // 低い乱気流と、機体が不規則に震える中低域。音量ゼロから滑らかに出し入れする。
  const rate=12000,length=4*rate,overlap=.08*rate,tau=2*Math.PI;
  const buffer=this.ctx.createBuffer(1,length,rate),data=buffer.getChannelData(0);
  const pole=hz=>1-Math.exp(-tau*hz/rate),sub=pole(38),low=pole(135),mid=pole(330);
  let subBass=0,bass=0,body=0;
  for(let i=0;i<length+overlap;i++){
   const t=i/rate,n=2*Math.random()-1;
   subBass+=sub*(n-subBass);bass+=low*(n-bass);body+=mid*(n-body);
   const flutter=.7+.22*Math.sin(tau*10.3*t+1.4*Math.sin(tau*1.7*t))+.13*Math.sin(tau*15.7*t);
   const sample=.8*flutter*Math.tanh(4.8*(bass-subBass)+1.9*(body-bass));
   if(i<length)data[i]=sample;
   else{
    // ループ境界のクリックを避けるため、末尾の続きを先頭に重ねる。
    const j=i-length,mix=j/overlap;
    data[j]=sample*(1-mix)+data[j]*mix;
   }
  }
  return buffer;
 }
 setRumble(strength){
  if(!this.ctx)return;
  const level=this.gateTarget&&Number.isFinite(strength)?Math.max(0,Math.min(1,strength)):0;
  if(level===this.rumbleTarget)return;
  const t=this.ctx.currentTime;
  this.rumbleGain.gain.setTargetAtTime(level,t,level>this.rumbleTarget ? .025 : .105);
  this.rumbleSource.playbackRate.setTargetAtTime(.9+.22*level,t,.07);
  this.rumbleTarget=level;
 }
 createGunSound(){
  const c=this.ctx,rate=c.sampleRate,buffer=c.createBuffer(1,Math.ceil(.22*rate),rate);
  const data=buffer.getChannelData(0),tau=2*Math.PI;
  const pole=hz=>1-Math.exp(-tau*hz/rate);
  const sub=pole(45),low=pole(240),mid=pole(1800),high=pole(4400),damping=pole(2600);
  const weight=.94+.12*Math.random(),clackAt=.024+.012*Math.random();
  const bodyHz=82+Math.random()*11,noiseScale=Math.sqrt(rate/48000);
  let subBass=0,bass=0,body=0,bright=0,output=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   // 同じノイズを帯域に分け、破裂音より低い振動を長く残す。
   subBass+=sub*(n-subBass);bass+=low*(n-bass);
   body+=mid*(n-body);bright+=high*(n-bright);
   const impact=(.56*Math.sin(tau*bodyHz*t)+.32*Math.sin(tau*167*t))*Math.exp(-t/.023);
   const rumble=4.1*(bass-subBass)*Math.exp(-t/.057);
   const crack=(3.2*(body-bass)+1.3*(bright-body))*Math.exp(-t/.013);
   // 遅れて短く鳴る金属音。高域の音程は滑らせない。
   const u=t-clackAt;
   const clack=u<0?0:(1.5*(bright-bass)+.13*Math.sin(tau*1180*u)+.09*Math.sin(tau*1930*u))*Math.exp(-u/.006);
   const fade=Math.min(1,t/.0006,(.22-t)/.015);
   // 飽和で増えた高域を丸め、連射時の耳障りな成分を抑える。
   output+=damping*(Math.tanh(impact+rumble+crack+clack)-output);
   data[i]=weight*fade*.88*output;
  }
  return buffer;
 }
 createGroundGunSound(){
  const c=this.ctx,rate=c.sampleRate,duration=.17,tau=2*Math.PI;
  const buffer=c.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);
  const pole=hz=>1-Math.exp(-tau*hz/rate),noiseScale=Math.sqrt(rate/48000);
  const low=pole(105),mid=pole(540),high=pole(3450);
  const bodyHz=143+Math.random()*16,echoAt=.032+.009*Math.random();
  let bass=0,body=0,air=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   bass+=low*(n-bass);body+=mid*(n-body);air+=high*(n-air);
   // 自機の機銃より短い中低音に、乾いた破裂と弱い反響を重ねる。
   const thud=(.62*Math.sin(tau*bodyHz*t)+.31*Math.sin(tau*316*t))*Math.exp(-t/.021);
   const crack=4.2*(air-body)*Math.exp(-t/.011);
   const u=t-echoAt;
   const echo=u<0?0:.35*(1-Math.exp(-u/.002))*Math.exp(-u/.031);
   const bark=4.8*(body-bass)*(Math.exp(-t/.032)+echo);
   const fade=Math.min(1,t/.0006,(duration-t)/.018);
   data[i]=.9*fade*Math.tanh(thud+crack+bark);
  }
  return buffer;
 }
 createHeavyGunSound(){
  const c=this.ctx,rate=c.sampleRate,duration=.85,tau=2*Math.PI;
  const buffer=c.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);
  const pole=hz=>1-Math.exp(-tau*hz/rate),noiseScale=Math.sqrt(rate/48000);
  const low=pole(40),mid=pole(215),high=pole(850),edge=pole(3100);
  const bodyHz=65+Math.random()*9,echoAt=.09+.03*Math.random();
  let sub=0,bass=0,body=0,air=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   sub+=low*(n-sub);bass+=mid*(n-bass);body+=high*(n-body);air+=edge*(n-air);
   // 鋭い立ち上がりのあとに低い衝撃と、谷に響く中低音を残す。
   const thud=(.89*Math.sin(tau*bodyHz*t)+.44*Math.sin(tau*151*t))*Math.exp(-t/.063);
   const crack=3.4*(air-body)*Math.exp(-t/.017);
   const u=t-echoAt,echo=u<0?0:.5*(1-Math.exp(-u/.009))*Math.exp(-u/.14);
   const boom=6*(bass-sub)*(Math.exp(-t/.16)+echo)+4*(body-bass)*(Math.exp(-t/.068)+.5*echo);
   const fade=Math.min(1,t/.0008,(duration-t)/.04);
   data[i]=.94*fade*Math.tanh(thud+crack+boom);
  }
  return buffer;
 }
 createBossGunSound(){
  const c=this.ctx,rate=c.sampleRate,duration=1.15,tau=2*Math.PI;
  const buffer=c.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);
  const pole=hz=>1-Math.exp(-tau*hz/rate),noiseScale=Math.sqrt(rate/48000);
  const low=pole(34),mid=pole(185),high=pole(720),edge=pole(3300);
  const bodyHz=49+Math.random()*6,clankAt=.045+.012*Math.random();
  let sub=0,bass=0,body=0,air=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   sub+=low*(n-sub);bass+=mid*(n-bass);body+=high*(n-body);air+=edge*(n-air);
   // 深い一撃に少し遅れて金属が響き、次の一発までに低い余韻だけが残る。
   const thud=(1.1*Math.sin(tau*bodyHz*t)+.58*Math.sin(tau*116*t)+.32*Math.sin(tau*194*t))*Math.exp(-t/.084);
   const crack=3.8*(air-body)*Math.exp(-t/.019);
   const u=t-clankAt;
   const clank=u<0?0:(.3*Math.sin(tau*262*u)+.17*Math.sin(tau*437*u)+1.8*(air-body))*(1-Math.exp(-u/.002))*Math.exp(-u/.047);
   const roar=5.3*(body-bass)*Math.exp(-t/.098)+8.2*(bass-sub)*Math.exp(-t/.235);
   const fade=Math.min(1,t/.0009,(duration-t)/.07);
   data[i]=.94*fade*Math.tanh(thud+crack+clank+roar);
  }
  return buffer;
 }
 createFlakSound(){
  const c=this.ctx,rate=c.sampleRate,duration=.36,tau=2*Math.PI;
  const buffer=c.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);
  const pole=hz=>1-Math.exp(-tau*hz/rate),noiseScale=Math.sqrt(rate/48000);
  const low=pole(50),mid=pole(285),high=pole(1250),edge=pole(4500);
  const bodyHz=77+Math.random()*12;
  let sub=0,bass=0,body=0,air=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   sub+=low*(n-sub);bass+=mid*(n-bass);body+=high*(n-body);air+=edge*(n-air);
   // 近くで弾ける短い破裂と、すぐに引く低い衝撃。煙の振動音は別に鳴らす。
   const snap=4.6*(air-body)*Math.exp(-t/.009);
   const punch=(1.05*Math.sin(tau*bodyHz*t)+.55*Math.sin(tau*178*t))*Math.exp(-t/.038);
   const burst=5.4*(body-bass)*Math.exp(-t/.032)+7.2*(bass-sub)*Math.exp(-t/.072);
   const fade=Math.min(1,t/.0005,(duration-t)/.025);
   data[i]=.95*fade*Math.tanh(snap+punch+burst);
  }
  return buffer;
 }
 createNearMissSound(){
  const c=this.ctx,rate=c.sampleRate,duration=.21,tau=2*Math.PI;
  const buffer=c.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);
  const pole=hz=>1-Math.exp(-tau*hz/rate),noiseScale=Math.sqrt(rate/48000);
  const low=pole(180),mid=pole(980),high=pole(4100),peak=.014+.006*Math.random();
  let bass=0,body=0,air=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   bass+=low*(n-bass);body+=mid*(n-body);air+=high*(n-air);
   // 耳元で一瞬だけ高域が立ち、空気を押す中低音が後に残る。
   const u=t-peak,rise=Math.min(1,t/peak),tail=Math.max(0,u);
   const hiss=3.8*(air-body)*rise*rise*Math.exp(-tail/.019);
   const rush=4.6*(body-bass)*rise*Math.exp(-tail/.048);
   data[i]=.84*Math.min(1,(duration-t)/.024)*Math.tanh(hiss+rush);
  }
  return buffer;
 }
 createHitSound(){
  const c=this.ctx,rate=c.sampleRate,duration=.15,tau=2*Math.PI;
  const buffer=c.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);
  const pitch=.94+.12*Math.random(),noiseScale=Math.sqrt(rate/48000);
  const low=1-Math.exp(-tau*650/rate),high=1-Math.exp(-tau*4200/rate);
  let body=0,edge=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(2*Math.random()-1)*noiseScale,phase=tau*pitch*t;
   body+=low*(n-body);edge+=high*(n-edge);
   // 最初の短い衝撃に、金属板の不揃いな共鳴を重ねる。高い音から先に消す。
   const impact=(3.2*(edge-body)+.7*Math.sin(phase*315))*Math.exp(-t/.009);
   const ring=.52*Math.sin(phase*884)*Math.exp(-t/.034)
    +.37*Math.sin(phase*1472)*Math.exp(-t/.022)+.23*Math.sin(phase*2510)*Math.exp(-t/.012);
   const fade=Math.min(1,t/.0005,(duration-t)/.018);
   data[i]=.9*fade*Math.tanh(impact+ring);
  }
  return buffer;
 }
 createMissileSound(stage){
  const c=this.ctx,rate=c.sampleRate,tau=2*Math.PI,release=stage==='release';
  const duration=release?.16:1.15,buffer=c.createBuffer(1,Math.ceil(duration*rate),rate);
  const data=buffer.getChannelData(0),noiseScale=Math.sqrt(rate/48000);
  const pole=hz=>1-Math.exp(-tau*hz/rate);
  const sub=pole(48),low=pole(310),mid=pole(1450),high=pole(3800);
  let subBass=0,bass=0,body=0,air=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   subBass+=sub*(n-subBass);bass+=low*(n-bass);
   body+=mid*(n-body);air+=high*(n-air);
   let sample;
   if(release){
    // 二つの短い金属音と、機体に響く低い作動音。
    const u=t-.039;
    const latch=Math.exp(-t/.012)+(u<0?0:.65*Math.exp(-u/.009));
    sample=(2.8*(air-bass)+.32*Math.sin(tau*815*t))*latch+.43*Math.sin(tau*142*t)*Math.exp(-t/.035);
   }else{
    // 点火の衝撃に続いて噴射が膨らみ、高域から先に引いていく。
    const thump=(.64*Math.sin(tau*74*t)+3.6*(bass-subBass))*Math.exp(-t/.045);
    const roar=3.8*(bass-subBass)+1.95*(body-bass);
    const rush=1.75*(air-body)*Math.exp(-t/.22);
    const swell=(1-Math.exp(-t/.042))*Math.exp(-t/.32);
    sample=thump+(roar+rush)*swell*(1+.075*Math.sin(tau*12*t)+.05*Math.sin(tau*21*t));
   }
   const fade=Math.min(1,t/.001,(duration-t)/.04);
   data[i]=.9*fade*Math.tanh(sample);
  }
  return buffer;
 }
 createSmallBlastSound(){
  const c=this.ctx,rate=c.sampleRate,duration=.68,tau=2*Math.PI;
  const buffer=c.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);
  const pole=hz=>1-Math.exp(-tau*hz/rate),noiseScale=Math.sqrt(rate/48000);
  const sub=pole(38),low=pole(230),mid=pole(1150),high=pole(4100);
  const bodyHz=63+Math.random()*12,scatterAt=.055+.035*Math.random();
  let subBass=0,bass=0,body=0,air=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   subBass+=sub*(n-subBass);bass+=low*(n-bass);
   body+=mid*(n-body);air+=high*(n-air);
   // 最初の破裂に続き、少し遅れて破片の音が散る。低い響きだけ長く残す。
   const u=t-scatterAt;
   const crack=(air-body)*(4.2*Math.exp(-t/.021)+(u<0?0:1.45*Math.exp(-u/.024)));
   const punch=(.85*Math.sin(tau*bodyHz*t)+.4*Math.sin(tau*137*t))*Math.exp(-t/.052);
   const roar=4.8*(body-bass)*Math.exp(-t/.084)+7*(bass-subBass)*Math.exp(-t/.155);
   const fade=Math.min(1,t/.0008,(duration-t)/.045);
   data[i]=.95*fade*Math.tanh(crack+punch+roar);
  }
  return buffer;
 }
 createGroundBlastSound(){
  const c=this.ctx,rate=c.sampleRate,duration=1.55,tau=2*Math.PI;
  const buffer=c.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);
  const pole=hz=>1-Math.exp(-tau*hz/rate),noiseScale=Math.sqrt(rate/48000);
  const sub=pole(32),low=pole(170),mid=pole(820),high=pole(3200);
  const bodyHz=51+Math.random()*6,dropDecay=Math.exp(-1/(rate*.012));
  let subBass=0,bass=0,body=0,air=0,debris=0,nextDrop=.14;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   subBass+=sub*(n-subBass);bass+=low*(n-bass);
   body+=mid*(n-body);air+=high*(n-air);
   // 最初の衝撃の後に、地面を伝う低い響きと、崩れ落ちる破片を残す。
   const thud=(.95*Math.sin(tau*bodyHz*t)+.52*Math.sin(tau*108*t))*Math.exp(-t/.088);
   const crack=3.1*(air-body)*Math.exp(-t/.034);
   const rumble=8.5*(bass-subBass)*Math.exp(-t/.37)+4.8*(body-bass)*Math.exp(-t/.15);
   if(t>=nextDrop){
    debris=(.9+Math.random()*1.8)*Math.exp(-t/.52);
    nextDrop=t+.014+Math.random()*(.045+t*.12);
   }
   debris*=dropDecay;
   const fade=Math.min(1,t/.0015,(duration-t)/.08);
   data[i]=.95*fade*Math.tanh(thud+crack+rumble+debris*(air-bass));
  }
  return buffer;
 }
 createLargeBlastSound(){
  const c=this.ctx,rate=c.sampleRate,duration=1.85,tau=2*Math.PI;
  const buffer=c.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);
  const pole=hz=>1-Math.exp(-tau*hz/rate),noiseScale=Math.sqrt(rate/48000);
  const sub=pole(33),low=pole(205),mid=pole(970),high=pole(3600);
  const bodyHz=48+Math.random()*7;
  let subBass=0,bass=0,body=0,air=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   subBass+=sub*(n-subBass);bass+=low*(n-bass);
   body+=mid*(n-body);air+=high*(n-air);
   // 主爆発の衝撃と機体が裂ける音。二次爆発の下に太い唸りを残す。
   const punch=(1.05*Math.sin(tau*bodyHz*t)+.56*Math.sin(tau*116*t))*Math.exp(-t/.095);
   const tear=(3.7*(air-body)+.21*Math.sin(tau*386*t)+.14*Math.sin(tau*657*t))*Math.exp(-t/.056);
   const swell=1+.26*Math.sin(tau*4.7*t)+.12*Math.sin(tau*9.3*t);
   const roar=5.8*(body-bass)*Math.exp(-t/.215)+8.3*(bass-subBass)*swell*Math.exp(-t/.43);
   const fade=Math.min(1,t/.001,(duration-t)/.09);
   data[i]=.95*fade*Math.tanh(punch+tear+roar);
  }
  return buffer;
 }
 createBossBlastSound(){
  const c=this.ctx,rate=c.sampleRate,duration=2.85,tau=2*Math.PI;
  const buffer=c.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);
  const pole=hz=>1-Math.exp(-tau*hz/rate),noiseScale=Math.sqrt(rate/48000);
  const sub=pole(30),low=pole(195),mid=pole(850),high=pole(3800);
  let subBass=0,bass=0,body=0,air=0;
  for(let i=0;i<data.length;i++){
   const t=i/rate,n=(Math.random()*2-1)*noiseScale;
   subBass+=sub*(n-subBass);bass+=low*(n-bass);
   body+=mid*(n-body);air+=high*(n-air);
   // 主爆発の低い衝撃に中低域も重ね、小さなスピーカーでも厚みを残す。
   const shock=(1.1*Math.sin(tau*55*t)+.7*Math.sin(tau*124*t)+.34*Math.sin(tau*207*t))*Math.exp(-t/.128);
   const crack=4.3*(air-body)*Math.exp(-t/.067);
   // 破裂音が引いた後にもう一度膨らみ、低い帯域ほどゆっくり消える。
   const swell=1+.28*Math.sin(tau*2.1*t)+.13*Math.sin(tau*5.6*t);
   const roar=6.2*(body-bass)*Math.exp(-t/.36)+9.6*(bass-subBass)*swell*Math.exp(-t/.68);
   const fade=Math.min(1,t/.0015,(duration-t)/.16);
   data[i]=.95*fade*Math.tanh(shock+crack+roar);
  }
  return buffer;
 }
 playBossBlast(distance,right,size,stage,index=0){
  if(!this.canPlayEffect()||!this.levels.bossBlast)return;
  if(stage==='main'){
   this.playBlast(this.bossBlastSounds,this.bossBlast,distance,right,size);
  }else{
   // 連鎖は徐々に強くする。最後の4発は同時なので主爆発を覆わないよう抑える。
   const level=stage==='chain' ? .39+.027*index : .2;
   this.playBlast(this.smallBlastSounds,this.bossBlast,distance,right,size,level);
  }
 }
 playSmallBlast(distance,right,size=1){
  if(!this.canPlayEffect()||!this.levels.smallBlast)return;
  this.playBlast(this.smallBlastSounds,this.smallBlast,distance,right,size);
 }
 playGroundBlast(distance,right,size=1){
  if(!this.canPlayEffect()||!this.levels.groundBlast)return;
  this.playBlast(this.groundBlastSounds,this.groundBlast,distance,right,size);
 }
 playLargeBlast(distance,right,size=1,secondary=false){
  if(!this.canPlayEffect()||!this.levels.largeBlast)return;
  // 二次爆発は短い破裂音を控えめに重ね、音量は主爆発と一緒に調整する。
  this.playBlast(secondary?this.smallBlastSounds:this.largeBlastSounds,this.largeBlast,distance,right,size,secondary?.6:1);
 }
 playBlast(sounds,output,distance,right,size,level=1){
  // 遠い撃墜も連射音に埋もれないよう、距離による減衰は緩やかにする。
  const volume=level*Math.min(1.25,Math.sqrt(size))/Math.hypot(1,distance/430);
  this.playSpatialSound(sounds,output,distance,right,1/Math.pow(size,.15),volume);
 }
 playHit(enemy,distance,right){
  if(!this.canPlayEffect()||!this.levels.hit)return;
  // 左右の弾が同じ機体にほぼ同時に当たったら一つの音にまとめる。
  const now=this.ctx.currentTime;
  if(now-(this.lastHitAt.get(enemy)??-Infinity)<.04)return;
  this.lastHitAt.set(enemy,now);
  const pitch=enemy.kind==='boss' ? .74 : enemy.kind==='large' ? .86 : 1;
  this.playSpatialSound(this.hitSounds,this.hit,distance,right,pitch,1/Math.hypot(1,distance/650));
 }
 playGroundGun(distance,right){
  if(!this.canPlayEffect()||!this.levels.groundGun)return;
  const near=1/Math.hypot(1,distance/420);
  this.playSpatialSound(this.groundGunSounds,this.groundGun,distance,right,1,near,900+3500*near*near);
 }
 playHeavyGun(distance,right){
  if(!this.canPlayEffect()||!this.levels.heavyGun)return;
  const near=1/Math.hypot(1,distance/850);
  this.playSpatialSound(this.heavyGunSounds,this.heavyGun,distance,right,1,near,700+2700*near*near);
 }
 playBossGun(distance,right){
  if(!this.canPlayEffect()||!this.levels.bossGun)return;
  const near=1/Math.hypot(1,distance/700);
  this.playSpatialSound(this.bossGunSounds,this.bossGun,distance,right,1,near,650+2950*near*near);
 }
 playFlak(distance,right){
  if(!this.canPlayEffect()||!this.levels.flak)return;
  const near=1/Math.hypot(1,distance/120);
  this.playSpatialSound(this.flakSounds,this.flak,distance,right,1,near,850+4100*near*near);
 }
 updateNearMisses(aaRounds,bossShots,player,active){
  if(this.paused)return;
  if(!active||!this.canPlayEffect()||!this.levels.nearMiss){this.nearMissTracks=null;return;}
  const tracks=this.nearMissTracks??=new WeakMap();
  for(const group of [aaRounds,bossShots])for(const shot of group){
   const prev=tracks.get(shot);
   if(prev?.played)continue;
   const x=shot.x-player.pos.x,y=shot.y-player.pos.y,z=shot.z-player.pos.z;
   if(!prev){tracks.set(shot,{x,y,z,played:false});continue;}
   // フレームの間に通り過ぎても、自機に最も近づいた位置で一度だけ鳴らす。
   const dx=x-prev.x,dy=y-prev.y,dz=z-prev.z,len2=dx*dx+dy*dy+dz*dz;
   prev.x=x;prev.y=y;prev.z=z;
   if(!len2)continue;
   const back=(x*dx+y*dy+z*dz)/len2;
   if(back<0||back>1)continue;
   const px=x-back*dx,py=y-back*dy,pz=z-back*dz,distance=Math.hypot(px,py,pz);
   prev.played=this.playNearMiss(distance,px*player.R.x+py*player.R.y+pz*player.R.z);
  }
 }
 playNearMiss(distance,right){
  if(distance>=this.nearMissRange||!this.canPlayEffect()||!this.levels.nearMiss)return false;
  const near=1-distance/this.nearMissRange;
  this.playSpatialSound(this.nearMissSounds,this.nearMiss,distance,right,1,near,1100+4200*near);
  return true;
 }
 previewNearMiss(){
  if(this.playNearMiss(7,7*this.nearMissSide))this.nearMissSide*=-1;
 }
 playSpatialSound(sounds,output,distance,right,pitch,volume,cutoff=0){
  const c=this.ctx,source=c.createBufferSource(),gain=c.createGain(),pan=c.createStereoPanner();
  source.buffer=sounds[Math.floor(Math.random()*sounds.length)];
  source.playbackRate.value=(.95+.1*Math.random())*pitch;
  gain.gain.value=volume;
  pan.pan.value=.85*right/Math.max(distance,1);
  if(cutoff){
   const filter=c.createBiquadFilter();filter.type='lowpass';
   filter.frequency.value=Math.min(cutoff,c.sampleRate/2);filter.Q.value=.6;
   source.connect(filter);filter.connect(gain);
  }else source.connect(gain);
  gain.connect(pan);pan.connect(output);source.start();
 }
 canPlayEffect(){
  return this.gateTarget&&this.levels.master>0&&this.ctx.state==='running';
 }
 playMissile(stage,side){
  if(!this.canPlayEffect()||!this.levels.missile)return;
  const source=this.ctx.createBufferSource(),pan=this.ctx.createStereoPanner();
  source.buffer=this.missileSounds[stage];
  source.playbackRate.value=.98+.04*Math.random();
  pan.pan.value=side*(stage==='release'?.42:.2);
  source.connect(pan);pan.connect(this.missile);source.start();
 }
 playGun(){
  if(!this.canPlayEffect()||!this.levels.gun)return;
  const sounds=this.gunSounds;
  this.lastGunSound=(this.lastGunSound+1+Math.floor(Math.random()*(sounds.length-1)))%sounds.length;
  const shot=this.ctx.createBufferSource();
  shot.buffer=sounds[this.lastGunSound];
  shot.playbackRate.value=.97+.06*Math.random();
  shot.connect(this.gun);
  shot.start();
 }
 updateTone(force=false){
  if(!this.ctx)return;const t=this.ctx.currentTime;if(!force&&t-this.lastUpdate<.05)return;this.lastUpdate=t;
  const load=Math.max(0,Math.min(1,(this.speed-60)/260)),shaft=38+load*34;
  for(const v of this.voices){const detune=1+v.side*.008;
   v.carrier.frequency.setTargetAtTime(shaft*detune,t,.3);
   v.rotor.frequency.setTargetAtTime((9+load*9)*detune,t,.3);
   v.mechanical.frequency.setTargetAtTime(shaft*4.1*detune,t,.3);
   v.filter.frequency.setTargetAtTime(520+load*480,t,.3);
  }
  this.noiseBand.frequency.setTargetAtTime(170+load*150,t,.3);
  const turn=Math.min(.65,Math.abs(this.bank)*.35+Math.abs(this.turnRate)*2);
  const gust=1+.06*Math.sin(t*.63)+.035*Math.sin(t*1.31);
  this.windAir.gain.setTargetAtTime((.13+.36*load)*(1+turn)*gust,t,.2);
  this.windRumble.gain.setTargetAtTime((.06+.14*load+turn*.1)*gust,t,.25);
  this.windLow.frequency.setTargetAtTime(1100+load*2300+turn*700,t,.2);
  this.windPan.pan.setTargetAtTime(Math.max(-.2,Math.min(.2,this.bank*.2)),t,.3);
 }
 syncGate(){
  if(!this.ctx)return;const target=this.muted||this.paused||this.hidden?0:1;
  if(target===this.gateTarget)return;this.gateTarget=target;
  if(!target){this.setRumble(0);this.clearFlybys();}
  this.gate.gain.setTargetAtTime(target,this.ctx.currentTime,target?.08:.015);
 }
 async setMuted(value){
  if(value){this.muted=true;this.syncGate();return;}
  try{
   this.create();await this.ctx.resume();
   this.muted=false;this.error='';this.syncGate();
  }catch(error){this.muted=true;this.error=error.message;this.syncGate();throw error;}
 }
 setLevel(channel,value){
  const level=Math.max(0,Math.min(1,Number.isFinite(value)?value:0));
  if(!Object.prototype.hasOwnProperty.call(this.levels,channel))return;
  this.levels[channel]=level;
  if(this.ctx)this[channel].gain.setTargetAtTime(level,this.ctx.currentTime,.03);
 }
 update({speed=this.speed,bank=this.bank,turnRate=this.turnRate,paused=this.paused,hidden=this.hidden}={}){this.bank=Number.isFinite(bank)?bank:0;this.turnRate=Number.isFinite(turnRate)?turnRate:0;this.speed=Number.isFinite(speed)?speed:140;this.paused=!!paused;this.hidden=!!hidden;this.updateTone();this.syncGate();}
};
