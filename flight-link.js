'use strict';
// 黒部峡谷ホスト → 銃座。敵・弾は送らず、飛行座標と姿勢だけを送る。
(function(global){
 const VERSION=1,PREFIX='some024-flight-';
 const finite=Number.isFinite;
 function validVector(a,n){return Array.isArray(a)&&a.length===n&&a.every(finite);}
 function validPose(p){return p&&p.t==='pose'&&p.v===VERSION&&Number.isSafeInteger(p.seq)&&p.seq>=0&&typeof p.paused==='boolean'&&finite(p.s)&&finite(p.speed)&&finite(p.bank)&&finite(p.vx)&&finite(p.vy)&&validVector(p.pos,3)&&validVector(p.q,4)&&['T','Ts','R','U'].every(k=>validVector(p[k],3));}
 function roomFromHash(hash=location.hash){const id=new URLSearchParams(hash.slice(1)).get('flight');return id&&/^[a-zA-Z0-9-]{1,128}$/.test(id)?id:null;}
 function randomId(){return Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,'0')).join('');}
 // 認証情報をコードへ含めないSTUN直接接続。
 const options=()=>({config:{iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun.relay.metered.ca:80'}]}});
 function createHost({getPose,onStatus=()=>{},onUrl=()=>{}}){
  let peer=null,conn=null,seq=0,lastSent=-Infinity,lastSeen=0,retry=null,stopped=false;
  const id=PREFIX+randomId();
  function drop(c){if(conn!==c)return;conn=null;try{c.close();}catch{}onStatus('waiting');}
  function send(now=performance.now(),force=false){
   if(!conn?.open||(!force&&now-lastSent<50)||conn.bufferSize>4)return;
   const pose=getPose();if(!pose)return;
   try{conn.send({...pose,t:'pose',v:VERSION,seq:seq++});lastSent=now;}catch{drop(conn);}
  }
  function start(){
   if(stopped)return;
   if(!global.Peer){onStatus('unavailable');return;}
   peer=new global.Peer(id,options());onStatus('connecting');
   peer.on('open',()=>{const url=new URL('kurobe-sensor.html',location.href);url.hash='flight='+encodeURIComponent(id);onUrl(url.href);onStatus(conn?.open?'linked':'waiting');});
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
   // Quaternionの同値表現q/-qを揃えてから正規化線形補間。
   const sign=a.pose.q.reduce((sum,v,i)=>sum+v*b.pose.q[i],0)<0?-1:1;
   const q=a.pose.q.map((v,i)=>v+(sign*b.pose.q[i]-v)*u),norm=Math.hypot(...q);
   out.q=norm>1e-8?q.map(v=>v/norm):b.pose.q.slice();
   out.bank=a.pose.bank+Math.atan2(Math.sin(b.pose.bank-a.pose.bank),Math.cos(b.pose.bank-a.pose.bank))*u;
   for(const key of ['s','speed','vx','vy'])out[key]=a.pose[key]+(b.pose[key]-a.pose[key])*u;
   return out;
  }
  return {push,sample,clear(){frames=[];lastSeq=-1;lastAt=-Infinity;},fresh:now=>now-lastAt<=1500};
 }
 function createClient(id,{onStatus=()=>{}}={}){
  const buffer=createBuffer();let peer=null,conn=null,retry=null,retryWait=1000,lastPong=0,stopped=false,linked=false;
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
   c.on('open',()=>{if(conn!==c)return;buffer.clear();lastPong=performance.now();retryWait=1000;clearTimeout(retry);retry=null;c.send({t:'hello',v:VERSION});});
   c.on('data',p=>{
    if(c!==conn||!p||p.v!==VERSION)return;
    const now=performance.now();
    if(p.t==='pong'){lastPong=now;return;}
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
 global.FlightLink={createHost,createClient,createBuffer,validPose,roomFromHash};
})(window);
