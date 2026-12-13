'use strict';
// ホスト専用。明示的なミュート解除まではAudioContextも音源も作らない。
window.FlightEngineAudio=class FlightEngineAudio{
 constructor({Audio=window.AudioContext||window.webkitAudioContext}={}){
  this.Audio=Audio;this.ctx=null;this.muted=true;this.masterLevel=.55;this.engineLevel=.7;
  this.speed=140;this.paused=false;this.hidden=false;this.voices=[];this.lastUpdate=-Infinity;this.gateTarget=null;this.error='';
 }
 create(){
  if(this.ctx)return;
  if(!this.Audio)throw Error('このブラウザでは音声を再生できません');
  const c=this.ctx=new this.Audio();
  this.engine=c.createGain();this.engine.gain.value=this.engineLevel;
  this.master=c.createGain();this.master.gain.value=this.masterLevel;
  this.limiter=c.createDynamicsCompressor();this.limiter.threshold.value=-16;this.limiter.knee.value=18;this.limiter.ratio.value=3.5;this.limiter.attack.value=.01;this.limiter.release.value=.2;
  this.gate=c.createGain();this.gate.gain.value=0;
  this.engine.connect(this.master);this.master.connect(this.limiter);this.limiter.connect(this.gate);this.gate.connect(c.destination);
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
  // 小さな帯域ノイズで機械の擦れを足す。風の音はまだ入れない。
  const buffer=c.createBuffer(1,c.sampleRate,c.sampleRate),data=buffer.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
  const noise=c.createBufferSource();noise.buffer=buffer;noise.loop=true;
  const band=c.createBiquadFilter();band.type='bandpass';band.frequency.value=210;band.Q.value=.7;
  const gain=c.createGain();gain.gain.value=.045;noise.connect(band);band.connect(gain);gain.connect(this.engine);noise.start();this.noise=noise;this.noiseBand=band;
  this.updateTone(true);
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
 }
 syncGate(){
  if(!this.ctx)return;const target=this.muted||this.paused||this.hidden?0:1;
  if(target===this.gateTarget)return;this.gateTarget=target;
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
  if(channel==='master'){this.masterLevel=level;if(this.ctx)this.master.gain.setTargetAtTime(level,this.ctx.currentTime,.03);}
  if(channel==='engine'){this.engineLevel=level;if(this.ctx)this.engine.gain.setTargetAtTime(level,this.ctx.currentTime,.03);}
 }
 update({speed=this.speed,paused=this.paused,hidden=this.hidden}={}){this.speed=Number.isFinite(speed)?speed:140;this.paused=!!paused;this.hidden=!!hidden;this.updateTone();this.syncGate();}
};
