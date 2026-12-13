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
  if(p.smokeZones!==undefined&&(!Array.isArray(p.smokeZones)||p.smokeZones.length>64||!p.smokeZones.every(z=>validVector(z.pos,3)&&finite(z.radius)&&z.radius>0&&z.radius<=300)))return false;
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
 function validView(v){return v&&validVector(v.q,4)&&Math.hypot(...v.q)>.5&&Math.hypot(...v.q)<1.5&&finite(v.fov)&&v.fov>=5&&v.fov<=170&&finite(v.aspect)&&v.aspect>=.1&&v.aspect<=10&&(v.firing===undefined||typeof v.firing==='boolean');}
 function viewBasis(view){
  const n=Math.hypot(...view.q),[x,y,z,w]=view.q.map(v=>v/n);
  return {right:[1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w)],up:[2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w)],forward:[-2*(x*z+y*w),-2*(y*z-x*w),-(1-2*(x*x+y*y))]};
 }
 function selectViewTarget(view,origin,targets,visible=()=>true){
  if(!validView(view))return null;
  const basis=viewBasis(view),tanY=Math.tan(view.fov*Math.PI/360),tanX=tanY*view.aspect;
  let target=null,best=Infinity;
  for(const candidate of targets){
   if(candidate.hp<=0)continue;
   const d=candidate.pos.map((v,i)=>v-origin[i]),distance=Math.hypot(...d);
   const z=d.reduce((s,v,i)=>s+v*basis.forward[i],0);if(z<=5||distance>800)continue;
   const x=d.reduce((s,v,i)=>s+v*basis.right[i],0),y=d.reduce((s,v,i)=>s+v*basis.up[i],0);
   if(Math.abs(x)>z*tanX||Math.abs(y)>z*tanY||!visible(candidate))continue;
   const score=Math.hypot(x/(z*tanX),y/(z*tanY))+distance/1600;
   if(score<best){best=score;target=candidate;}
  }
  return target;
 }
 // 小数は1/1000単位（位置1mm・時刻1ms）で十分。JSONの桁数を大きく減らす。
 function roundDeep(v){
  if(typeof v==='number')return Number.isInteger(v)?v:Math.round(v*1000)/1000;
  if(Array.isArray(v))return v.map(roundDeep);
  if(v&&typeof v==='object'){const o={};for(const k in v)o[k]=roundDeep(v[k]);return o;}
  return v;
 }
 // 送信側：弾道が決まる弾は発射時に1回だけ、イベントは新しい分だけ、陣地と煙は間引いて送る。
 const SLOW_INTERVAL=200;
 function createEncoder(){
  let shots=new Set(),lastEvent=0,lastDeath=0,sitesAt=-Infinity,smokeAt=-Infinity;
  function reset(){shots=new Set();lastEvent=0;lastDeath=0;sitesAt=-Infinity;smokeAt=-Infinity;}
  function encode(p,now){
   const out={...p,delta:true};delete out.projectiles;delete out.weaponEvents;delete out.deaths;
   if(p.projectiles){
    const alive=[],spawn=[],missiles=[],next=new Set();
    for(const s of p.projectiles){
     if(s.kind==='missile'){missiles.push(s);continue;}
     alive.push(s.id);next.add(s.id);
     // b：経過時間0の時刻。銃座は simTime-b から位置を計算する。
     if(!shots.has(s.id))spawn.push({id:s.id,kind:s.kind,origin:s.origin,iv:s.initialVelocity,b:p.simTime-s.age,g:finite(s.g)?s.g:0,tracer:s.tracer,heavy:s.heavy});
    }
    shots=next;out.shots={alive,spawn,missiles};
   }
   if(p.weaponEvents){out.ev=p.weaponEvents.filter(e=>e.id>lastEvent);for(const e of out.ev)lastEvent=Math.max(lastEvent,e.id);}
   if(p.deaths){out.dz=p.deaths.filter(e=>e.id>lastDeath);for(const e of out.dz)lastDeath=Math.max(lastDeath,e.id);}
   if(p.sites){if(now-sitesAt>=SLOW_INTERVAL||p.paused)sitesAt=now;else delete out.sites;}
   if(p.smokeZones){if(now-smokeAt>=SLOW_INTERVAL||p.paused)smokeAt=now;else delete out.smokeZones;}
   return out;
  }
  return {encode,reset};
 }
 // 受信側：差分パケットを従来と同じ完全な形へ戻す。以降の検証・補間・演出はそのまま使う。
 function createDecoder(){
  let shots=new Map(),events=[],deaths=[],sites,smoke,lastSeq=-1;
  function reset(){shots=new Map();events=[];deaths=[];sites=undefined;smoke=undefined;lastSeq=-1;}
  function validSpawn(s){return s&&Number.isSafeInteger(s.id)&&s.id>0&&['bullet','boss','aa'].includes(s.kind)&&validVector(s.origin,3)&&validVector(s.iv,3)&&finite(s.b)&&finite(s.g)&&typeof s.tracer==='boolean'&&typeof s.heavy==='boolean';}
  function decode(p){
   if(!p.delta)return {pose:p,gap:false};
   const gap=lastSeq>=0&&p.seq!==lastSeq+1;lastSeq=p.seq;
   const out={...p};delete out.delta;delete out.shots;delete out.ev;delete out.dz;
   if(p.shots!==undefined){
    const {alive,spawn,missiles}=p.shots||{};
    if(!Array.isArray(alive)||!Array.isArray(spawn)||!Array.isArray(missiles)||!spawn.every(validSpawn)||!finite(p.simTime))return {pose:null,gap};
    for(const s of spawn)shots.set(s.id,s);
    const next=new Map(),projectiles=[];
    for(const id of alive){
     const s=shots.get(id);if(!s)continue;next.set(id,s);
     const t=Math.max(0,p.simTime-s.b);
     projectiles.push({id,kind:s.kind,pos:[s.origin[0]+s.iv[0]*t,s.origin[1]+s.iv[1]*t-s.g*t*t/2,s.origin[2]+s.iv[2]*t],vel:[s.iv[0],s.iv[1]-s.g*t,s.iv[2]],q:[0,0,0,1],age:t,born:s.b,origin:s.origin,initialVelocity:s.iv,tracer:s.tracer,heavy:s.heavy});
    }
    shots=next;out.projectiles=projectiles.concat(missiles);
   }
   if(p.ev!==undefined){if(!Array.isArray(p.ev))return {pose:null,gap};events=events.concat(p.ev).filter(e=>!(p.simTime-e?.at>2)).slice(-256);out.weaponEvents=events;}
   if(p.dz!==undefined){if(!Array.isArray(p.dz))return {pose:null,gap};deaths=deaths.concat(p.dz).filter(e=>!(p.simTime-e?.at>8)).slice(-128);out.deaths=deaths;}
   if(p.sites!==undefined)sites=p.sites;else if(sites)out.sites=sites;
   if(p.smokeZones!==undefined)smoke=p.smokeZones;else if(smoke)out.smokeZones=smoke;
   return {pose:out,gap};
  }
  return {decode,reset};
 }
 function createHost({getPose,onStatus=()=>{},onUrl=()=>{}}){
  let peer=null,seq=0,lastSent=-Infinity,retry=null,stopped=false,nextClientId=1;
  const clients=new Map(),id=PREFIX+randomId();
  const notify=()=>onStatus(clients.size?'linked':'waiting');
  function drop(c){if(!clients.delete(c))return;try{c.close();}catch{}notify();}
  function getViews(now=performance.now()){
   return [...clients.values()].filter(c=>c.conn.open&&c.view&&now-c.viewAt<=1000).map(c=>({...c.view,id:c.id}));
  }
  function send(now=performance.now(),force=false){
   const ready=[...clients.values()].filter(c=>c.conn.open&&!(c.conn.bufferSize>4));
   if(!ready.length||(!force&&now-lastSent<50))return;
   const pose=getPose();if(!pose)return;
   const packet={...pose,t:'pose',v:VERSION,seq:seq++,gunCount:getViews(now).length,clientCount:clients.size,firingGunCount:getViews(now).filter(v=>v.firing).length};
   if(!validPose(packet)){onStatus('invalid:'+invalidReason(packet));return;}
   lastSent=now;
   for(const entry of ready)try{for(const chunk of encodePacket(roundDeep(entry.encoder.encode(packet,now))))entry.conn.send(chunk);}catch(error){drop(entry.conn);if(!clients.size)onStatus('send-error: '+error.message);}
  }
  function start(){
   if(stopped)return;
   if(!global.Peer){onStatus('unavailable');return;}
   peer=new global.Peer(id,options());onStatus('connecting');
   peer.on('open',()=>{const url=new URL('kurobe-sensor.html',location.href);url.searchParams.set('v','sync11');url.hash='flight='+encodeURIComponent(id);onUrl(url.href);notify();});
   peer.on('connection',c=>{
    c.on('data',msg=>{
     if(!msg||msg.v!==VERSION)return;
     const now=performance.now();
     if(msg.t==='hello'){
      // 銃座は1台だけ。後から来た接続（再接続した同じ端末を含む）を優先し、古い方には交代を伝えて閉じる。
      for(const other of [...clients.keys()])if(other!==c){clients.delete(other);try{other.send({t:'replaced',v:VERSION});}catch{}setTimeout(()=>{try{other.close();}catch{}},500);}
      if(!clients.has(c))clients.set(c,{conn:c,id:'G'+nextClientId++,lastSeen:now,view:null,viewSeq:-1,viewAt:-Infinity,encoder:createEncoder()});
      const entry=clients.get(c);entry.lastSeen=now;
      try{c.send({t:'welcome',v:VERSION,gunId:entry.id});}catch{drop(c);return;}
      notify();send(now,true);return;
     }
     const entry=clients.get(c);if(!entry)return;
     if(msg.t==='ping'){entry.lastSeen=now;try{c.send({t:'pong',v:VERSION,t0:msg.t0});}catch{drop(c);}}
     else if(msg.t==='resync'){entry.lastSeen=now;entry.encoder.reset();send(now,true);}
     else if(msg.t==='view'&&Number.isSafeInteger(msg.seq)&&msg.seq>entry.viewSeq&&validView(msg)){
      entry.lastSeen=now;entry.viewAt=now;entry.viewSeq=msg.seq;entry.view={q:msg.q.slice(),fov:msg.fov,aspect:msg.aspect,firing:msg.firing===true};
     }
    });
    c.on('close',()=>drop(c));c.on('error',()=>drop(c));
    setTimeout(()=>{if(!clients.has(c))try{c.close();}catch{}},10000);
   });
   const reconnect=()=>{if(stopped||retry)return;if(!clients.size)onStatus('connecting');retry=setTimeout(()=>{retry=null;if(peer.destroyed)start();else if(peer.disconnected)peer.reconnect();},2000);};
   peer.on('disconnected',reconnect);peer.on('error',()=>{if(!clients.size)onStatus('error');reconnect();});
  }
  const timer=setInterval(()=>{const now=performance.now();for(const entry of clients.values())if(now-entry.lastSeen>5000)drop(entry.conn);send(now);},50);
  start();return {send,getViews,get clientCount(){return clients.size;},destroy(){stopped=true;clearInterval(timer);clearTimeout(retry);for(const entry of clients.values())try{entry.conn.close();}catch{}clients.clear();peer?.destroy();}};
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
   if(a.pose.smokeZones&&b.pose.smokeZones)out.smokeZones=u<1?a.pose.smokeZones:b.pose.smokeZones;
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
  const buffer=createBuffer(),assembler=createAssembler(),decoder=createDecoder();let peer=null,conn=null,retry=null,retryWait=1000,lastPong=0,stopped=false,replaced=false,linked=false,viewSeq=0,lastViewAt=-Infinity,gunId=null;
  function schedule(){
   if(stopped||replaced||retry)return;
   linked=false;onStatus('connecting');
   retry=setTimeout(()=>{retry=null;connect();},retryWait);retryWait=Math.min(4000,retryWait*2);
  }
  function lost(c){if(c!==conn)return;conn=null;linked=false;try{c.close();}catch{}onStatus('disconnected');schedule();}
  function connect(){
   if(stopped||replaced)return;
   if(!global.Peer){onStatus('unavailable');return;}
   if(!peer||peer.destroyed){
    peer=new global.Peer(options());
    peer.on('open',connect);peer.on('disconnected',schedule);
    // 相手が見つからない接続は待たずに失敗扱いにして再試行する。
    peer.on('error',err=>{if(err.type==='peer-unavailable'&&conn&&!conn.open){lost(conn);return;}if(['network','server-error','socket-error','socket-closed'].includes(err.type))try{peer.destroy();}catch{}schedule();});return;
   }
   if(peer.disconnected){peer.reconnect();schedule();return;}
   if(!peer.id){schedule();return;}
   // 確立途中の接続は打ち切らない（ICEに数秒かかる回線がある）。
   if(conn&&!conn.open)return;
   if(conn)try{conn.close();}catch{}
   const c=peer.connect(id,{reliable:true,serialization:'json'});conn=c;
   c.on('open',()=>{if(conn!==c)return;buffer.clear();assembler.clear();decoder.reset();lastPong=performance.now();retryWait=1000;clearTimeout(retry);retry=null;c.send({t:'hello',v:VERSION});});
   c.on('data',p=>{
    if(c!==conn||!p||p.v!==VERSION)return;
    const now=performance.now();
    if(p.t==='chunk'){p=assembler.push(p,now);if(!p)return;}
    if(p.t==='pong'){lastPong=now;return;}
    if(p.t==='welcome'){gunId=p.gunId;return;}
    if(p.t==='replaced'){replaced=true;linked=false;conn=null;clearTimeout(retry);retry=null;try{c.close();}catch{}onStatus('replaced');return;}
    if(p.t==='pose'){
     let decoded;try{decoded=decoder.decode(p);}catch{decoded={pose:null,gap:true};}
     if(decoded.gap||!decoded.pose)try{c.send({t:'resync',v:VERSION});}catch{}
     if(!decoded.pose){onStatus('invalid:packet');return;}
     p=decoded.pose;
    }
    if(p.t==='pose'&&!validPose(p)){onStatus('invalid:'+invalidReason(p));return;}
    if(buffer.push(p,now)){lastPong=now;linked=true;onStatus(p.paused?'paused':'linked');}
   });
   c.on('close',()=>lost(c));c.on('error',()=>lost(c));
   setTimeout(()=>{if(conn===c&&!c.open)lost(c);},8000);
  }
  const timer=setInterval(()=>{
   if(conn?.open){
    if(performance.now()-lastPong>5000){lost(conn);return;}
    try{conn.send({t:'ping',v:VERSION,t0:performance.now()});}catch{lost(conn);}
   }else if(!conn)schedule();
  },1000);
  const visible=()=>{if(document.visibilityState==='visible'&&!replaced&&!conn?.open){clearTimeout(retry);retry=null;connect();}};
  document.addEventListener('visibilitychange',visible);
  onStatus('connecting');connect();
  function sendView(view,now=performance.now(),force=false){
   if(!conn?.open||(!force&&(now-lastViewAt<50||conn.bufferSize>2))||!validView(view))return false;
   try{conn.send({t:'view',v:VERSION,seq:viewSeq++,q:view.q,fov:view.fov,aspect:view.aspect,firing:view.firing===true});lastViewAt=now;return true;}catch{lost(conn);return false;}
  }
  // 別の端末に交代させられた後、この端末で銃座を取り戻す。
  function rejoin(){if(stopped)return;replaced=false;retryWait=1000;clearTimeout(retry);retry=null;onStatus('connecting');connect();}
  return {sendView,rejoin,get replaced(){return replaced;},get gunId(){return gunId;},sample:buffer.sample,fresh:now=>linked&&buffer.fresh(now),destroy(){stopped=true;clearInterval(timer);clearTimeout(retry);document.removeEventListener('visibilitychange',visible);peer?.destroy();}};
 }
 global.FlightLink={createEncoder,createDecoder,roundDeep,createHost,createClient,createBuffer,validPose,roomFromHash,interpolateEnemies,createDeathTracker,interpolateProjectiles,createWeaponTracker,encodePacket,createAssembler,validView,viewBasis,selectViewTarget};
})(window);
