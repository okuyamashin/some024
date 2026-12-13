'use strict';
// ホスト専用。明示的なミュート解除まではAudioContextも音源も作らない。
window.FlightEngineAudio=class FlightEngineAudio{
 constructor({Audio=window.AudioContext||window.webkitAudioContext}={}){
  this.Audio=Audio;this.ctx=null;this.muted=true;this.masterLevel=.55;this.engineLevel=.7;this.windLevel=.55;
  this.speed=140;this.bank=0;this.turnRate=0;this.paused=false;this.hidden=false;this.voices=[];this.lastUpdate=-Infinity;this.gateTarget=null;this.error='';
 }
 create(){
  if(this.ctx)return;
  if(!this.Audio)throw Error('このブラウザでは音声を再生できません');
  const c=this.ctx=new this.Audio();
  this.engine=c.createGain();this.engine.gain.value=this.engineLevel;
  this.wind=c.createGain();this.wind.gain.value=this.windLevel;
  this.master=c.createGain();this.master.gain.value=this.masterLevel;
  this.limiter=c.createDynamicsCompressor();this.limiter.threshold.value=-16;this.limiter.knee.value=18;this.limiter.ratio.value=3.5;this.limiter.attack.value=.01;this.limiter.release.value=.2;
  this.gate=c.createGain();this.gate.gain.value=0;
  this.wind.connect(this.master);this.engine.connect(this.master);this.master.connect(this.limiter);this.limiter.connect(this.gate);this.gate.connect(c.destination);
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
  if(channel==='wind'){this.windLevel=level;if(this.ctx)this.wind.gain.setTargetAtTime(level,this.ctx.currentTime,.03);}
  if(channel==='engine'){this.engineLevel=level;if(this.ctx)this.engine.gain.setTargetAtTime(level,this.ctx.currentTime,.03);}
 }
 update({speed=this.speed,bank=this.bank,turnRate=this.turnRate,paused=this.paused,hidden=this.hidden}={}){this.bank=Number.isFinite(bank)?bank:0;this.turnRate=Number.isFinite(turnRate)?turnRate:0;this.speed=Number.isFinite(speed)?speed:140;this.paused=!!paused;this.hidden=!!hidden;this.updateTone();this.syncGate();}
};
