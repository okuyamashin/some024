'use strict';
// 黒部峡谷ホスト → 銃座。飛行座標・姿勢、敵機・ボス、撃墜・発射・命中イベントと弾道を送る。
(function(global){
 const VERSION=1,PREFIX='some024-flight-';
 const finite=Number.isFinite;
 function validVector(a,n){return Array.isArray(a)&&a.length===n&&a.every(finite);}
 function validEnemy(e){return e&&Number.isSafeInteger(e.id)&&e.id>0&&['small','large','boss'].includes(e.kind)&&validVector(e.pos,3)&&validVector(e.q,4)&&validVector(e.T,3)&&['hp','max','r','s','v','time','hit'].every(k=>finite(e[k]))&&e.max>0&&e.r>0&&(!e.spots||(Array.isArray(e.spots)&&e.spots.length<=16&&e.spots.every(p=>validVector(p,3))));}
 function validDeath(d){return d&&Number.isSafeInteger(d.id)&&d.id>0&&Number.isSafeInteger(d.enemyId)&&['small','large','chain'].includes(d.kind)&&['fire','plasma','toxic'].includes(d.pal)&&finite(d.at)&&finite(d.scale)&&d.scale>0&&validVector(d.pos,3)&&validVector(d.velocity,3);}
 function validShot(s){return s&&Number.isSafeInteger(s.id)&&s.id>0&&['bullet','boss','aa','missile'].includes(s.kind)&&validVector(s.pos,3)&&validVector(s.vel,3)&&validVector(s.q,4)&&validVector(s.origin,3)&&validVector(s.initialVelocity,3)&&finite(s.age)&&finite(s.born)&&typeof s.tracer==='boolean'&&typeof s.heavy==='boolean';}
 function validWeaponEvent(e){return e&&Number.isSafeInteger(e.id)&&e.id>0&&['flash','hit','explode','blast','flak','trace'].includes(e.kind)&&finite(e.at)&&finite(e.scale)&&e.scale>0&&validVector(e.pos,3)&&validVector(e.velocity,3)&&['fire','plasma','toxic'].includes(e.pal);}
 function validSite(a){return a&&Number.isSafeInteger(a.id)&&a.id>0&&typeof a.heavy==='boolean'&&finite(a.dead)&&validVector(a.pos,3)&&validVector(a.q,4)&&finite(a.yaw)&&finite(a.pitch);}
 function validPose(p){
  const base=p&&p.t==='pose'&&p.v===VERSION&&Number.isSafeInteger(p.seq)&&p.seq>=0&&typeof p.paused==='boolean'&&finite(p.s)&&finite(p.speed)&&finite(p.bank)&&finite(p.vx)&&finite(p.vy)&&validVector(p.pos,3)&&validVector(p.q,4)&&['T','Ts','R','U'].every(k=>validVector(p[k],3));
  if(!base)return false;
  if(p.enemies!==undefined&&(!Array.isArray(p.enemies)||p.enemies.length>96||!p.enemies.every(validEnemy)||new Set(p.enemies.map(e=>e.id)).size!==p.enemies.length||!finite(p.simTime)))return false;
  if(p.deaths!==undefined&&(!Array.isArray(p.deaths)||p.deaths.length>128||!p.deaths.every(validDeath)||!finite(p.simTime)))return false;
  for(const [key,limit,validator] of [['projectiles',512,validShot],['weaponEvents',256,validWeaponEvent],['sites',96,validSite]]){
   if(p[key]!==undefined&&(!Array.isArray(p[key])||p[key].length>limit||!p[key].every(validator)||new Set(p[key].map(x=>x.id)).size!==p[key].length||!finite(p.simTime)))return false;
  }
  return true;
 }
 function invalidReason(p){
  const bad=[];
  for(const [key,validator] of [['projectiles',validShot],['weaponEvents',validWeaponEvent],['sites',validSite],['enemies',validEnemy],['deaths',validDeath]]){
   if(p[key]!==undefined){if(!Array.isArray(p[key]))bad.push(key);else{const item=p[key].findIndex(x=>!validator(x));if(item>=0)bad.push(key+'['+item+']');}}
  }
  return bad.join(', ')||'packet';
 }
 function interpolateQuaternion(a,b,u){
  const sign=a.reduce((sum,v,i)=>sum+v*b[i],0)<0?-1:1;
  const q=a.map((v,i)=>v+(sign*b[i]-v)*u),norm=Math.hypot(...q);
  return norm>1e-8?q.map(v=>v/norm):b.slice();
 }
 function interpolateEnemies(a,b,u){
  if(u>=1)return b;
  const next=new Map(b.map(e=>[e.id,e]));
  return a.map(e=>{
   const f=next.get(e.id);if(!f||f.kind!==e.kind)return e;
   return {...e,pos:e.pos.map((v,i)=>v+(f.pos[i]-v)*u),q:interpolateQuaternion(e.q,f.q,u),T:e.T.map((v,i)=>v+(f.T[i]-v)*u),s:e.s+(f.s-e.s)*u,time:e.time+(f.time-e.time)*u};
  });
 }
 function interpolateProjectiles(a,b,u){
  if(u>=1)return b;
  const next=new Map(b.map(s=>[s.id,s]));
  return a.map(s=>{const t=next.get(s.id);if(!t||s.kind!==t.kind)return s;
   return {...s,pos:s.pos.map((v,i)=>v+(t.pos[i]-v)*u),vel:s.vel.map((v,i)=>v+(t.vel[i]-v)*u),q:interpolateQuaternion(s.q,t.q,u),age:s.age+(t.age-s.age)*u};});
 }
 function createWeaponTracker(){
  let lastId=0;
  return {consume(p,play){for(const event of p.weaponEvents||[]){if(event.id<=lastId)continue;lastId=event.id;if(p.simTime-event.at<=.8&&p.simTime>=event.at)play(event);}},get lastId(){return lastId;}};
 }
 // 再送・補間・再接続で同じ撃墜イベントを繰り返し再生しない。
 function createDeathTracker(){
  let lastId=0;
  return {consume(p,play){for(const event of p.deaths||[]){if(event.id<=lastId)continue;lastId=event.id;if(p.simTime-event.at<=.8&&p.simTime>=event.at)play(event);}},get lastId(){return lastId;}};
 }
 function roomFromHash(hash=location.hash){const id=new URLSearchParams(hash.slice(1)).get('flight');return id&&/^[a-zA-Z0-9-]{1,128}$/.test(id)?id:null;}
 function randomId(){return Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,'0')).join('');}
 // 認証情報をコードへ含めないSTUN直接接続。
 const options=()=>({config:{iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun.relay.metered.ca:80'}]}});
 // WebRTC実装による1メッセージの上限を超えないよう小さく分割する。
 function encodePacket(packet){const json=JSON.stringify(packet),size=4000;if(json.length<=size)return [packet];const total=Math.ceil(json.length/size);return Array.from({length:total},(_,index)=>({t:'chunk',v:VERSION,group:packet.seq,index,total,data:json.slice(index*size,(index+1)*size)}));}
 function createAssembler(){
  let current=null,lastGroup=-1;
  function clear(){current=null;lastGroup=-1;}
  function push(chunk,now){
   if(chunk.v!==VERSION||!Number.isSafeInteger(chunk.group)||chunk.group<0||!Number.isInteger(chunk.index)||!Number.isInteger(chunk.total)||chunk.total<1||chunk.total>256||chunk.index<0||chunk.index>=chunk.total||typeof chunk.data!=='string'||chunk.data.length>4000||chunk.group<=lastGroup)return null;
   if(current&&now-current.at>2000)current=null;
   if(!current||chunk.group>current.group)current={group:chunk.group,total:chunk.total,parts:new Map(),at:now};
   if(chunk.group!==current.group||chunk.total!==current.total)return null;
   current.parts.set(chunk.index,chunk.data);if(current.parts.size!==current.total)return null;
   const json=Array.from({length:current.total},(_,i)=>current.parts.get(i)).join('');lastGroup=current.group;current=null;
   try{const packet=JSON.parse(json);return packet.seq===lastGroup?packet:null;}catch{return null;}
  }
  return {push,clear};
 }
 function createHost({getPose,onStatus=()=>{},onUrl=()=>{}}){
  let peer=null,conn=null,seq=0,lastSent=-Infinity,lastSeen=0,retry=null,stopped=false;
  const id=PREFIX+randomId();
  function drop(c){if(conn!==c)return;conn=null;try{c.close();}catch{}onStatus('waiting');}
  function send(now=performance.now(),force=false){
   if(!conn?.open||(!force&&now-lastSent<50)||conn.bufferSize>4)return;
   const pose=getPose();if(!pose)return;
   const packet={...pose,t:'pose',v:VERSION,seq:seq++};
   if(!validPose(packet)){onStatus('invalid:'+invalidReason(packet));return;}
   try{for(const chunk of encodePacket(packet))conn.send(chunk);lastSent=now;}catch(error){drop(conn);onStatus('send-error: '+error.message);}
  }
  function start(){
   if(stopped)return;
   if(!global.Peer){onStatus('unavailable');return;}
   peer=new global.Peer(id,options());onStatus('connecting');
   peer.on('open',()=>{const url=new URL('kurobe-sensor.html',location.href);url.searchParams.set('v','sync4c');url.hash='flight='+encodeURIComponent(id);onUrl(url.href);onStatus(conn?.open?'linked':'waiting');});
   peer.on('connection',c=>{
    let accepted=false;
    c.on('data',msg=>{
     if(!msg||msg.v!==VERSION)return;
     if(msg.t==='hello'){
      if(conn&&conn!==c)drop(conn);conn=c;accepted=true;lastSeen=performance.now();onStatus('linked');send(lastSeen,true);
     }else if(accepted&&conn===c&&msg.t==='ping'){
      lastSeen=performance.now();try{c.send({t:'pong',v:VERSION,t0:msg.t0});}catch{drop(c);}
     }
    });
    c.on('close',()=>drop(c));c.on('error',()=>drop(c));
    setTimeout(()=>{if(!accepted)try{c.close();}catch{}},10000);
   });
   const reconnect=()=>{
    if(stopped||retry)return;
    if(!conn?.open)onStatus('connecting');
    retry=setTimeout(()=>{retry=null;if(peer.destroyed)start();else if(peer.disconnected)peer.reconnect();},2000);
   };
   peer.on('disconnected',reconnect);peer.on('error',()=>{if(!conn?.open)onStatus('error');reconnect();});
  }
  const timer=setInterval(()=>{if(conn&&performance.now()-lastSeen>5000)drop(conn);send();},50);
  start();return {send,destroy(){stopped=true;clearInterval(timer);clearTimeout(retry);peer?.destroy();}};
 }
 // 受信時刻基準の補間。未来へ外挿せず、ポーズ・切断時は最後の座標に固定する。
 function createBuffer(){
  let frames=[],lastSeq=-1,lastAt=-Infinity;
  function push(p,now){
   if(!validPose(p)||p.seq<=lastSeq)return false;
   lastSeq=p.seq;lastAt=now;
   if(p.paused||frames.at(-1)?.pose.paused)frames=[];
   frames.push({at:now,pose:p});if(frames.length>8)frames.shift();return true;
  }
  function sample(now){
   if(!frames.length)return null;
   const latest=frames.at(-1).pose;
   if(latest.paused||now-lastAt>500)return latest;
   const target=now-80;
   while(frames.length>2&&frames[1].at<=target)frames.shift();
   const a=frames[0],b=frames[1];if(!b||target>=b.at)return frames.at(-1).pose;
   const u=Math.max(0,Math.min(1,(target-a.at)/(b.at-a.at||1)));
   const out={...b.pose};
   for(const key of ['pos','T','Ts','R','U'])out[key]=a.pose[key].map((v,i)=>v+(b.pose[key][i]-v)*u);
   out.q=interpolateQuaternion(a.pose.q,b.pose.q,u);
   if(a.pose.enemies&&b.pose.enemies)out.enemies=interpolateEnemies(a.pose.enemies,b.pose.enemies,u);
   if(a.pose.projectiles&&b.pose.projectiles)out.projectiles=interpolateProjectiles(a.pose.projectiles,b.pose.projectiles,u);
   if(a.pose.weaponEvents&&b.pose.weaponEvents)out.weaponEvents=u<1?a.pose.weaponEvents:b.pose.weaponEvents;
   if(a.pose.sites&&b.pose.sites)out.sites=u<1?a.pose.sites:b.pose.sites;
   if(a.pose.deaths&&b.pose.deaths)out.deaths=u<1?a.pose.deaths:b.pose.deaths;
   if(finite(a.pose.simTime)&&finite(b.pose.simTime))out.simTime=a.pose.simTime+(b.pose.simTime-a.pose.simTime)*u;
   out.bank=a.pose.bank+Math.atan2(Math.sin(b.pose.bank-a.pose.bank),Math.cos(b.pose.bank-a.pose.bank))*u;
   for(const key of ['s','speed','vx','vy'])out[key]=a.pose[key]+(b.pose[key]-a.pose[key])*u;
   return out;
  }
  return {push,sample,clear(){frames=[];lastSeq=-1;lastAt=-Infinity;},fresh:now=>now-lastAt<=1500};
 }
 function createClient(id,{onStatus=()=>{}}={}){
  const buffer=createBuffer(),assembler=createAssembler();let peer=null,conn=null,retry=null,retryWait=1000,lastPong=0,stopped=false,linked=false;
  function schedule(){
   if(stopped||retry)return;
   linked=false;onStatus('connecting');
   retry=setTimeout(()=>{retry=null;connect();},retryWait);retryWait=Math.min(4000,retryWait*2);
  }
  function lost(c){if(c!==conn)return;conn=null;linked=false;try{c.close();}catch{}onStatus('disconnected');schedule();}
  function connect(){
   if(stopped)return;
   if(!global.Peer){onStatus('unavailable');return;}
   if(!peer||peer.destroyed){
    peer=new global.Peer(options());
    peer.on('open',connect);peer.on('disconnected',schedule);
    peer.on('error',err=>{if(['network','server-error','socket-error','socket-closed'].includes(err.type))try{peer.destroy();}catch{}schedule();});return;
   }
   if(peer.disconnected){peer.reconnect();schedule();return;}
   if(!peer.id){schedule();return;}
   if(conn)try{conn.close();}catch{}
   const c=peer.connect(id,{reliable:true,serialization:'json'});conn=c;
   c.on('open',()=>{if(conn!==c)return;buffer.clear();assembler.clear();lastPong=performance.now();retryWait=1000;clearTimeout(retry);retry=null;c.send({t:'hello',v:VERSION});});
   c.on('data',p=>{
    if(c!==conn||!p||p.v!==VERSION)return;
    const now=performance.now();
    if(p.t==='chunk'){p=assembler.push(p,now);if(!p)return;}
    if(p.t==='pong'){lastPong=now;return;}
    if(p.t==='pose'&&!validPose(p)){onStatus('invalid:'+invalidReason(p));return;}
    if(buffer.push(p,now)){lastPong=now;linked=true;onStatus(p.paused?'paused':'linked');}
   });
   c.on('close',()=>lost(c));c.on('error',()=>lost(c));
   setTimeout(()=>{if(conn===c&&!c.open)lost(c);},15000);
  }
  const timer=setInterval(()=>{
   if(conn?.open){
    if(performance.now()-lastPong>5000){lost(conn);return;}
    try{conn.send({t:'ping',v:VERSION,t0:performance.now()});}catch{lost(conn);}
   }else schedule();
  },1000);
  const visible=()=>{if(document.visibilityState==='visible'&&!conn?.open){clearTimeout(retry);retry=null;connect();}};
  document.addEventListener('visibilitychange',visible);
  onStatus('connecting');connect();
  return {sample:buffer.sample,fresh:now=>linked&&buffer.fresh(now),destroy(){stopped=true;clearInterval(timer);clearTimeout(retry);document.removeEventListener('visibilitychange',visible);peer?.destroy();}};
 }
 global.FlightLink={createHost,createClient,createBuffer,validPose,roomFromHash,interpolateEnemies,createDeathTracker,interpolateProjectiles,createWeaponTracker,encodePacket,createAssembler};
})(window);
