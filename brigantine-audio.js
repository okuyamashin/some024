/* Procedural sea and battle audio. All voices share the volume controls and limiter. */
class DuelAudio {
 constructor(){
  this.levels={master:.65,wind:.5,waves:.65,wood:.55,cannon:.8,flyby:.7,impact:.8,splash:.7};
  try{const saved=JSON.parse(localStorage.getItem('brigantine-audio')||'{}');for(const key in this.levels)if(Number.isFinite(saved[key]))this.levels[key]=Math.max(0,Math.min(1,saved[key]))}catch(e){}
  this.ctx=null;this.muted=false;this.voices=new Set();this.clock=0;this.nextWave=1;this.nextCreak=2;
 }
 async start(){
  if(!this.ctx){
   const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error(globalThis.SITE_EN?'This browser cannot play audio':'このブラウザでは音声を再生できません');
   this.ctx=new Audio();const c=this.ctx;
   this.master=c.createGain();this.limiter=c.createDynamicsCompressor();this.limiter.threshold.value=-14;this.limiter.knee.value=14;this.limiter.ratio.value=8;this.limiter.attack.value=.003;this.limiter.release.value=.25;
   this.master.connect(this.limiter);this.limiter.connect(c.destination);
   this.channels={};for(const key in this.levels)if(key!=='master'){const g=c.createGain();g.connect(this.master);this.channels[key]=g}
   this.noise=c.createBuffer(2,c.sampleRate*8,c.sampleRate);
   for(let ch=0;ch<2;ch++){const a=this.noise.getChannelData(ch);for(let i=0;i<a.length;i++)a[i]=Math.random()*2-1}
   this.wind=this.loop('wind','bandpass',700,.65,.12);
   this.surf=this.loop('waves','lowpass',480,.7,.09);
   this.applyLevels();
  }
  await this.ctx.resume();return this;
 }
 applyLevels(){if(!this.ctx)return;const t=this.ctx.currentTime;this.master.gain.setTargetAtTime(this.muted?0:this.levels.master,t,.04);for(const key in this.channels)this.channels[key].gain.setTargetAtTime(this.levels[key],t,.04)}
 setLevel(key,value){if(!(key in this.levels))return;this.levels[key]=Math.max(0,Math.min(1,value));this.applyLevels();try{localStorage.setItem('brigantine-audio',JSON.stringify(this.levels))}catch(e){}}
 setMuted(value){this.muted=value;this.applyLevels()}
 loop(channel,type,frequency,q,level){
  const c=this.ctx,source=c.createBufferSource(),filter=c.createBiquadFilter(),gain=c.createGain();source.buffer=this.noise;source.loop=true;filter.type=type;filter.frequency.value=frequency;filter.Q.value=q;gain.gain.value=level;source.connect(filter);filter.connect(gain);gain.connect(this.channels[channel]);source.start();return{source,filter,gain};
 }
 // Event voices disconnect and leave the pool when their source ends; reset stops them immediately.
 voice(channel,duration,level,pan=0,distance=0){
  const c=this.ctx,t=c.currentTime,gain=c.createGain(),panner=c.createStereoPanner();
  const volume=level/(1+distance/70);gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(volume,t+.012);gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
  panner.pan.value=Math.max(-1,Math.min(1,pan));gain.connect(panner);panner.connect(this.channels[channel]);
  const voice={gain,panner,sources:[],remaining:0};this.voices.add(voice);
  voice.add=source=>{voice.sources.push(source);voice.remaining++;source.onended=()=>{source.disconnect();if(--voice.remaining===0){gain.disconnect();panner.disconnect();this.voices.delete(voice)}};source.start(t);source.stop(t+duration)};
  return voice;
 }
 noiseVoice(channel,duration,level,frequency,type='lowpass',pan=0,distance=0,endFrequency=frequency){
  const c=this.ctx,t=c.currentTime,v=this.voice(channel,duration,level,pan,distance),source=c.createBufferSource(),filter=c.createBiquadFilter();source.buffer=this.noise;source.loop=true;filter.type=type;filter.Q.value=type==='bandpass'?1.8:.7;filter.frequency.setValueAtTime(frequency,t);filter.frequency.exponentialRampToValueAtTime(Math.max(30,endFrequency),t+duration);source.connect(filter);filter.connect(v.gain);source.onended=null;
  v.add(source);const cleanup=source.onended;source.onended=()=>{filter.disconnect();cleanup()};return v;
 }
 tone(channel,duration,level,start,end,type='sine',pan=0,distance=0){const c=this.ctx,v=this.voice(channel,duration,level,pan,distance),o=c.createOscillator();o.type=type;o.frequency.setValueAtTime(start,c.currentTime);o.frequency.exponentialRampToValueAtTime(end,c.currentTime+duration);o.connect(v.gain);v.add(o)}
 event(kind,{pan=0,distance=0}={}){
  if(!this.ctx||this.ctx.state!=='running'||this.muted)return;
  if(kind==='cannon'){this.noiseVoice('cannon',1.8,.95,1100,'lowpass',pan,distance,110);this.tone('cannon',1.1,.75,100,28,'sine',pan,distance);this.noiseVoice('cannon',.16,.45,2800,'highpass',pan,distance)}
  if(kind==='flyby'){this.noiseVoice('flyby',.85,.35,2200,'bandpass',pan,distance,250);this.tone('flyby',.65,.035,380,95,'triangle',pan,distance)}
  if(kind==='impact'){this.noiseVoice('impact',1.4,1,2400,'lowpass',pan,distance,220);this.tone('impact',.6,.5,150,38,'triangle',pan,distance);this.noiseVoice('impact',.32,.4,1700,'bandpass',-pan*.5,distance,400)}
  if(kind==='splash'){this.noiseVoice('splash',1.8,.7,2300,'lowpass',pan,distance,180);this.tone('splash',.35,.18,100,40,'sine',pan,distance)}
 }
 update(dt,{heave=0,roll=0,sinking=false}={}){
  if(!this.ctx||this.ctx.state!=='running')return;
  this.clock+=dt;const t=this.ctx.currentTime,wind=.11+.055*Math.sin(this.clock*.31)+.025*Math.sin(this.clock*.83);
  this.wind.gain.gain.setTargetAtTime(Math.max(.025,wind),t,.3);this.wind.filter.frequency.setTargetAtTime(650+220*Math.sin(this.clock*.2),t,.5);
  this.surf.gain.gain.setTargetAtTime(.07+Math.min(.12,Math.abs(heave)*.035),t,.15);
  if(this.clock>this.nextWave){this.nextWave=this.clock+1.4+Math.random()*2.3;this.noiseVoice('waves',1.8,.18+Math.min(.22,Math.abs(heave)*.08),700,'lowpass',Math.sin(this.clock)*.65,0,130);this.tone('waves',.8,.08,62,28)}
  if(this.clock>this.nextCreak){this.nextCreak=this.clock+1.5+Math.random()*3;const level=sinking?.16:.055+Math.min(.08,Math.abs(roll)*.3);this.tone('wood',1.1,level,115+Math.random()*55,65+Math.random()*35,'triangle',Math.sin(this.clock*.7)*.6);this.noiseVoice('wood',.8,level*.5,370,'bandpass',0,0,150)}
 }
 reset(){for(const v of [...this.voices])for(const source of v.sources){try{source.stop()}catch(e){}}this.nextWave=this.clock+1;this.nextCreak=this.clock+2}
}
