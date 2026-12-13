'use strict';
// 銃座だけで使う爆風の触覚フィードバック。発射・通常の命中では振動させない。
window.createBlastHaptics=function({device=navigator,page=document,clock=()=>performance.now(),onStatus=()=>{},onBlast=()=>{}}={}){
 const supported=typeof device.vibrate==='function';
 let enabled=true,activated=false,lastDeath=0,lastWeapon=0,lastPulse=-Infinity,playingUntil=0;
 function stop(){if(supported&&playingUntil>clock())try{device.vibrate(0);}catch{}playingUntil=0;}
 function pulse(ms){
  if(!supported){onStatus('このブラウザは振動に非対応です');return false;}
  if(!enabled){onStatus('振動がオフになっています');return false;}
  if(!activated){onStatus('振動テストまたはセンサー開始を押してください');return false;}
  if(page.hidden){onStatus('ページが非表示のため振動しません');return false;}
  try{if(device.vibrate(ms)===false){onStatus('ブラウザが振動要求を拒否しました');return false;}}
  catch{onStatus('この環境では振動を利用できません');return false;}
  lastPulse=clock();playingUntil=lastPulse+ms;onStatus('振動要求を送信：'+ms+'ms（実際の振動は端末設定に依存）');return true;
 }
 function activate(){activated=true;}
 const gesture=e=>{if(e.isTrusted)activate();};
 page.addEventListener('pointerdown',gesture,{capture:true});page.addEventListener('keydown',gesture,{capture:true});
 page.addEventListener('visibilitychange',()=>{if(page.hidden)stop();});
 function process(pose,position,fresh=true){
  let duration=0,smokeDuration=0,nearest=null;
  function consider(event,death=false){
   if(!death&&!['explode','blast','flak'].includes(event.kind))return;
   const age=pose.simTime-event.at;if(!Number.isFinite(age)||age<0||age>.3)return;
   if(!Array.isArray(event.pos)||event.pos.length!==3||!event.pos.every(Number.isFinite))return;
   const radius=(event.kind==='flak'?50:80)*Math.sqrt(Math.max(.2,Math.min(3,event.scale||1)));
   const distance=Math.hypot(...event.pos.map((v,i)=>v-position[i]));if(!nearest||distance<nearest.distance)nearest={distance,radius,kind:'blast'};if(distance>=radius)return;
   duration=Math.max(duration,Math.round(10+45*(1-distance/radius)));
  }
  // 停止・非表示・通信待ちでも既読にし、再開時に古い爆風を再生しない。
  for(const event of pose.deaths||[])if(event.id>lastDeath){lastDeath=event.id;consider(event,true);}
  for(const event of pose.weaponEvents||[])if(event.id>lastWeapon){lastWeapon=event.id;consider(event);}
  // 新しい爆発通知がなくても、残った煙の縁や内部に近づいたら反応する。
  for(const zone of pose.smokeZones||[]){
   if(!Array.isArray(zone.pos)||zone.pos.length!==3||!zone.pos.every(Number.isFinite)||!Number.isFinite(zone.radius)||zone.radius<=0)continue;
   const distance=Math.max(0,Math.hypot(...zone.pos.map((v,i)=>v-position[i]))-zone.radius),radius=35;
   if(!nearest||distance<nearest.distance)nearest={distance,radius,kind:'smoke'};
   if(distance<radius)smokeDuration=Math.max(smokeDuration,Math.round(25+40*(1-distance/radius)));
  }
  if(nearest)onBlast(nearest);
  if(pose.paused||!fresh||page.hidden||!enabled){stop();return false;}
  const interval=duration?350:700;
  duration=Math.max(duration,smokeDuration);
  if(!duration||clock()-lastPulse<interval)return false;
  return pulse(duration);
 }
 onStatus(supported?'近い爆風・爆発の煙で短く振動（端末操作後に有効）':'このブラウザは振動に非対応です');
 return {supported,process,stop,activate,setEnabled(value){enabled=!!value;if(!enabled)stop();},test(){activate();return pulse(200);}};
};
