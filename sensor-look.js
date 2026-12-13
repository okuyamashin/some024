'use strict';
// センサー見回しテストで確認した回転速度方式を3Dカメラへ渡す。
window.createSensorLook=function(canvas,root,{onRecenter=()=>{}}={}){
const status=root.querySelector('#status'),diagnostic=root.querySelector('#diagnostic');
let pitch=0,targetPitchSpeed=0,pitchSpeed=0,pitchDirection=1;
const pitchAxis=root.querySelector('#pitchAxis');
const clampPitch=p=>Math.max(0,Math.min(Math.PI/4,p));
let yaw=0,sensor=false,lastEvent=-Infinity,drag=null;
let targetSpeed=0,viewSpeed=0,lastFrame=null,motionReady=false;
const axis=root.querySelector('#axis');
let direction=1,raw={alpha:null,beta:null,gamma:null},calibration=null;
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
function resetMotion(){targetPitchSpeed=0;pitchSpeed=0;targetSpeed=0;viewSpeed=0;lastFrame=null;lastEvent=-Infinity;motionReady=false;}
function motion(e){
 if(!sensor)return;
 raw={alpha:e.rotationRate?.alpha,beta:e.rotationRate?.beta,gamma:e.rotationRate?.gamma};
 const now=performance.now();
 if(calibration){
  const dt=Math.min(.1,Math.max(0,(now-calibration.last)/1000));calibration.last=now;
  for(const key of ['alpha','beta','gamma'])if(Number.isFinite(raw[key])){calibration.sum[key]+=raw[key]*dt;calibration.energy[key]+=Math.abs(raw[key])*dt;}
  if(now-calibration.start>=2500){
   const key=['alpha','beta','gamma'].sort((a,b)=>calibration.energy[b]-calibration.energy[a])[0];
   if(calibration.energy[key]>.5&&Math.abs(calibration.sum[key])>.3){
    if(calibration.kind==='pitch'){
     if(key===axis.value){status.textContent='左右と同じ軸です。上下だけへ動かして、もう一度合わせてください。';}
     else{pitchAxis.value=key;pitchDirection=Math.sign(calibration.sum[key]);status.textContent='上下軸を設定しました。';}
    }else{axis.value=key;direction=Math.sign(calibration.sum[key]);pitchAxis.value=key==='gamma'?'beta':'alpha';pitchDirection=1;status.textContent='左右軸を設定しました。必要なら上下軸も合わせてください。';}
   }
   else status.textContent='回転を検出できませんでした。もう一度、指定方向だけへゆっくり回してください。';
   calibration=null;resetMotion();
  }
  return;
 }
 const rate=raw[axis.value];
 if(!Number.isFinite(rate)){targetPitchSpeed=0;targetSpeed=0;motionReady=false;return;}
 const gap=now-lastEvent;
 if(gap>250){pitchSpeed=0;targetPitchSpeed=0;viewSpeed=0;targetSpeed=0;lastFrame=now;}
 lastEvent=now;motionReady=true;
 // 方位角を使わず、選択・実機校正した軸の角速度だけを使用する。
 const speed=rate*direction;
 // ごく小さいノイズは連続的なデッドゾーンで落とす。
 const effective=Math.sign(speed)*Math.max(0,Math.abs(speed)-.12);
 targetSpeed=Math.max(-720,Math.min(720,effective*6))*Math.PI/180;
 const vertical=raw[pitchAxis.value];
 const ps=Number.isFinite(vertical)&&pitchAxis.value!==axis.value?vertical*pitchDirection:0;
 // 上下は細かく合わせやすい等倍。左右の感度は維持する。
 targetPitchSpeed=Math.sign(ps)*Math.max(0,Math.abs(ps)-.12)*Math.PI/180;
}
function advance(now){
 diagnostic.textContent=['alpha','beta','gamma'].map(k=>k[0]+' '+(Number.isFinite(raw[k])?raw[k].toFixed(2):'—')).join(' / ')+' °/s · 出力 '+(viewSpeed*180/Math.PI).toFixed(1)+' °/s · FLIGHT v1';
 if(calibration){lastFrame=now;return;}
 if(lastFrame===null){lastFrame=now;return;}
 const elapsed=(now-lastFrame)/1000;lastFrame=now;
 if(elapsed<=0)return;
 if(elapsed>.25){pitchSpeed=0;targetPitchSpeed=0;viewSpeed=0;targetSpeed=0;return;}
 if(!sensor||!motionReady||now-lastEvent>250){targetSpeed=0;targetPitchSpeed=0;}
 // 速度を約90msで目標へ近づける。積分も解析式で行い描画間隔に依存させない。
 const tau=.09,decay=Math.exp(-elapsed/tau),previous=viewSpeed;
 viewSpeed=targetSpeed+(previous-targetSpeed)*decay;
 yaw=wrap(yaw+targetSpeed*elapsed+(previous-targetSpeed)*tau*(1-decay));
 const previousPitchSpeed=pitchSpeed;
 pitchSpeed=targetPitchSpeed+(previousPitchSpeed-targetPitchSpeed)*decay;
 pitch=clampPitch(pitch+targetPitchSpeed*elapsed+(previousPitchSpeed-targetPitchSpeed)*tau*(1-decay));
 if((pitch===0&&pitchSpeed<0)||(pitch===Math.PI/4&&pitchSpeed>0))pitchSpeed=0;
 if(Math.abs(pitchSpeed)<.0001&&targetPitchSpeed===0)pitchSpeed=0;
 if(Math.abs(viewSpeed)<.0001&&targetSpeed===0)viewSpeed=0;
 if(sensor)status.textContent=!motionReady||now-lastEvent>500?'回転速度を受信できていません。センサー許可を確認してください。':Math.abs(viewSpeed)<.005&&Math.abs(pitchSpeed)<.005?'停止中 · 回転速度で操作':'旋回中 · 回す速さで加速・減速';
}
axis.onchange=()=>{direction=1;calibration=null;if(pitchAxis.value===axis.value)pitchAxis.value=axis.value==='gamma'?'beta':'alpha';resetMotion();};
pitchAxis.onchange=()=>{pitchDirection=1;calibration=null;resetMotion();};
function beginCalibration(kind){
 if(!sensor){status.textContent='先に「センサー開始」を押してください。';return;}
 resetMotion();const now=performance.now();calibration={kind,start:now,last:now,sum:{alpha:0,beta:0,gamma:0},energy:{alpha:0,beta:0,gamma:0}};
 status.textContent=kind==='pitch'?'2.5秒間、スマホの背面を上だけへゆっくり向けてください。':'2.5秒間、スマホを右だけへゆっくり回してください。';
}
root.querySelector('#calibrate').onclick=()=>beginCalibration('yaw');
root.querySelector('#calibratePitch').onclick=()=>beginCalibration('pitch');
 window.addEventListener('devicemotion',motion);
root.querySelector('#start').onclick=async()=>{
 const button=root.querySelector('#start');button.disabled=true;
 try{
  if(!window.isSecureContext)throw Error('センサーにはHTTPSまたはlocalhostでの接続が必要です。');
  if(!window.DeviceMotionEvent)throw Error('このブラウザでは回転速度を利用できません。ドラッグで確認できます。');
  const result=typeof DeviceMotionEvent.requestPermission==='function'?await DeviceMotionEvent.requestPermission():'granted';
  if(result!=='granted')throw Error('動作センサーが許可されませんでした。ブラウザの設定を確認してください。');
  sensor=true;resetMotion();status.textContent='回転速度の受信を待っています…';button.textContent='センサー再接続';
 }catch(e){status.textContent=e.message;}finally{button.disabled=false;}
};
root.querySelector('#reset').onclick=()=>{pitch=0;yaw=0;calibration=null;resetMotion();onRecenter();};
window.addEventListener('orientationchange',()=>{calibration=null;resetMotion();});
document.addEventListener('visibilitychange',()=>{calibration=null;resetMotion();});
canvas.onpointerdown=e=>{drag={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{if(drag&&drag.id===e.pointerId){yaw=wrap(yaw-(e.clientX-drag.x)/canvas.clientWidth*Math.PI);pitch=clampPitch(pitch+(e.clientY-drag.y)/canvas.clientHeight*Math.PI/3);drag.x=e.clientX;drag.y=e.clientY;}};
canvas.onpointerup=canvas.onpointercancel=()=>{drag=null;};
window.addEventListener('keydown',e=>{if(/INPUT|SELECT|BUTTON/.test(e.target?.tagName))return;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();if(e.key==='ArrowUp'||e.key==='ArrowDown')pitch=clampPitch(pitch+(e.key==='ArrowUp'?1:-1)*Math.PI/90);else yaw=wrap(yaw+(e.key==='ArrowRight'?1:-1)*Math.PI/90);}});

return {advance,resetMotion,get yaw(){return yaw;},get pitch(){return pitch;}};
};
