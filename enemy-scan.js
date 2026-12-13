'use strict';
// 敵のスキャン受信パネル：ロボットから届いた「モノクロでぼけた／一部だけの画像」と、
// 回転するワイヤーフレームを描く。three.js は使わず、線分を自前で透視投影する。
(function(root){
 // ===== ワイヤーフレームの部品（線分の配列 [[x,y,z],[x,y,z]]、y が上、x が前） =====
 function box(w,h,d){
  const x=w/2,y=h/2,z=d/2,c=[[-x,-y,-z],[x,-y,-z],[x,y,-z],[-x,y,-z],[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]];
  return [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]].map(([a,b])=>[c[a],c[b]]);
 }
 // x 方向に伸びる、後ろ(w1×h1)から前(w2×h2)へ細くなる箱
 function taper(len,w1,h1,w2,h2){
  const b=-len/2,f=len/2,c=[[b,-h1/2,-w1/2],[b,h1/2,-w1/2],[b,h1/2,w1/2],[b,-h1/2,w1/2],[f,-h2/2,-w2/2],[f,h2/2,-w2/2],[f,h2/2,w2/2],[f,-h2/2,w2/2]];
  return [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]].map(([a,b])=>[c[a],c[b]]);
 }
 // x 方向の円柱
 function cyl(r,len,n=8){
  const s=[],ring=x=>Array.from({length:n},(_,i)=>{const a=i/n*Math.PI*2;return [x,Math.cos(a)*r,Math.sin(a)*r];});
  const a=ring(-len/2),b=ring(len/2);
  for(let i=0;i<n;i++){s.push([a[i],a[(i+1)%n]],[b[i],b[(i+1)%n]]);if(i%2===0)s.push([a[i],b[i]]);}
  return s;
 }
 // 上半分の楕円体（甲羅）
 function dome(rx,ry,rz,rings=4,n=12){
  const s=[],p=(t,a)=>[Math.cos(a)*Math.cos(t)*rx,Math.sin(t)*ry,Math.sin(a)*Math.cos(t)*rz];
  for(let k=0;k<rings;k++){const t=k/rings*Math.PI/2;for(let i=0;i<n;i++)s.push([p(t,i/n*Math.PI*2),p(t,(i+1)/n*Math.PI*2)]);}
  for(let i=0;i<n;i+=2)for(let k=0;k<rings;k++)s.push([p(k/rings*Math.PI/2,i/n*Math.PI*2),p((k+1)/rings*Math.PI/2,i/n*Math.PI*2)]);
  return s;
 }
 // 拡大→ z 軸回り→ x 軸回り→ y 軸回りに回して移動
 function T(segs,{x=0,y=0,z=0,rx=0,ry=0,rz=0,s=1}={}){
  const f=([a,b,c])=>{a*=s;b*=s;c*=s;
   let t=a*Math.cos(rz)-b*Math.sin(rz);b=a*Math.sin(rz)+b*Math.cos(rz);a=t;
   t=b*Math.cos(rx)-c*Math.sin(rx);c=b*Math.sin(rx)+c*Math.cos(rx);b=t;
   t=a*Math.cos(ry)+c*Math.sin(ry);c=-a*Math.sin(ry)+c*Math.cos(ry);a=t;
   return [a+x,b+y,c+z];};
  return segs.map(([p,q])=>[f(p),f(q)]);
 }
 const both=fn=>[...fn(1),...fn(-1)];

 const MODELS={
  drone:()=>[
   ...taper(2,.9,.5,.35,.3),
   ...T(cyl(.15,.06,10),{x:1.02}),
   ...both(k=>T(box(.8,.04,1.7),{x:-.2,y:.05,z:k*1.0,rx:k*.22})),
   ...both(k=>T(box(.6,.55,.04),{x:-.65,y:.42,z:k*.25,rz:-.45})),
   ...both(k=>T(box(.5,.04,.9),{x:-.55,y:-.22,z:k*.6,rx:-k*.6})),
   ...T(cyl(.06,.7,6),{x:.65,y:-.36}),
  ],
  crawler:()=>[
   ...T(dome(1.3,.8,1.1),{y:.3}),
   ...[-1,0,1].flatMap(i=>both(k=>[
    ...T(box(.26,.55,.26),{x:i*.75,y:.3,z:k*1.2,rx:k*.6}),
    ...T(box(.3,.65,.3),{x:i*.75,y:-.15,z:k*1.5}),
   ])),
   ...T(cyl(.2,.75,8),{y:1.2,ry:.3}),
   ...T(box(.35,.2,.35),{y:1.0}),
  ],
  stalker:()=>[
   ...T(taper(1.4,.7,.7,.6,.6),{y:.95}),
   ...T(taper(.85,.45,.42,.18,.2),{x:1.05,y:1.15,rz:-.12}),
   ...[0,1,2,3].flatMap(i=>T(taper(.5,.42-i*.09,.42-i*.09,.33-i*.09,.33-i*.09),{x:-.95-i*.48,y:.95+i*.06,rz:.08})),
   ...both(k=>[
    ...T(box(.26,.75,.26),{x:-.15,y:.5,z:k*.38,rz:.4}),
    ...T(box(.18,.65,.18),{x:.05,y:-.05,z:k*.38,rz:-.35}),
    ...T(box(.45,.06,.22),{x:.15,y:-.38,z:k*.38}),
    ...T(box(.12,.42,.12),{x:.6,y:.62,z:k*.3,rz:-.5}),
    ...T(box(.28,.28,.28),{x:-.1,y:1.42,z:k*.3}),
    ...T(cyl(.07,.95,6),{x:.25,y:1.62,z:k*.3,rz:.25}),
   ]),
  ],
  walker:()=>[
   ...T(box(2.2,.9,1.4),{y:1.6}),
   ...T(taper(.7,1.1,.8,.8,.5),{x:1.45,y:1.55}),
   ...T(box(.6,.35,.6),{x:-.1,y:2.2}),
   ...T(cyl(.22,1.7,10),{x:.35,y:2.5,rz:.45}),
   ...[-1,1].flatMap(i=>both(k=>[
    ...T(box(.36,.95,.36),{x:i*.75,y:.95,z:k*.6}),
    ...T(cyl(.2,.4,8),{x:i*.75,y:.45,z:k*.6,ry:Math.PI/2}),
    ...T(box(.3,.9,.3),{x:i*.75,y:.0,z:k*.6}),
    ...T(box(.6,.12,.6),{x:i*.75,y:-.48,z:k*.6}),
   ])),
  ],
  titan:()=>{
   const s=[...T(box(3.4,1.1,1.6),{y:1.9}),...T(taper(.7,1.3,1.0,.9,.7),{x:2.05,y:1.8})];
   for(let x=-1.4;x<=1.3;x+=.45)s.push(...both(k=>T(cyl(.09,.4,6),{x,y:2.65,z:k*.42,rz:Math.PI/2})));
   s.push(...[-1,1].flatMap(i=>both(k=>[...T(box(.6,1.45,.6),{x:i*1.15,y:.72,z:k*.62}),...T(box(.9,.15,.9),{x:i*1.15,y:-.05,z:k*.62})])));
   // 背中から飛び立つ小さなドローンの群れ（固定の乱数で配置）
   let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
   for(let i=0;i<26;i++){const x=(rnd()-.5)*3.4,y=2.9+rnd()*1.3,z=(rnd()-.5)*2,d=.05;s.push([[x-d,y,z],[x+d,y,z]],[[x,y-d,z],[x,y+d,z]]);}
   return s;
  },
 };

 // 全体を原点中心・半径 1 に収める
 function normalize(segs){
  let lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const s of segs)for(const p of s)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i]);}
  const c=lo.map((v,i)=>(v+hi[i])/2);let r=0;
  for(const s of segs)for(const p of s)r=Math.max(r,Math.hypot(p[0]-c[0],p[1]-c[1],p[2]-c[2]));
  return {segs:segs.map(s=>s.map(p=>p.map((v,i)=>(v-c[i])/r))),floor:(lo[1]-c[1])/r};
 }
 const WIREFRAMES={};
 for(const id in MODELS)WIREFRAMES[id]=normalize(MODELS[id]());

 // ===== 描画 =====
 const CYAN='#5fe3f5',DIM='rgba(95,227,245,.18)';

 function drawWire(g,W,H,model,angle,progress,mode,t){
  g.clearRect(0,0,W,H);g.fillStyle='#02080b';g.fillRect(0,0,W,H);
  const D=3.2,f=W*1.45,tilt=.38,cx=W/2,cy=H*.52;
  const proj=([x,y,z])=>{
   let a=x*Math.cos(angle)+z*Math.sin(angle),c=-x*Math.sin(angle)+z*Math.cos(angle),b=y;
   const b2=b*Math.cos(tilt)-c*Math.sin(tilt),c2=b*Math.sin(tilt)+c*Math.cos(tilt);
   const k=f/(c2+D);return [cx+a*k,cy-b2*k];};
  // 床の同心円
  g.strokeStyle=DIM;g.lineWidth=1;
  for(const r of [.5,1,1.4]){g.beginPath();for(let i=0;i<=40;i++){const a=i/40*Math.PI*2,[sx,sy]=proj([Math.cos(a)*r,model.floor,Math.sin(a)*r]);i?g.lineTo(sx,sy):g.moveTo(sx,sy);}g.stroke();}
  // 本体：progress に応じて線を描き足す
  const n=model.segs.length,shown=progress*n,glitch=mode==='ambush';
  g.strokeStyle=CYAN;g.lineWidth=Math.max(1,W/320);g.shadowColor=CYAN;g.shadowBlur=W/80;
  g.beginPath();
  for(let i=0;i<n&&i<shown;i++){
   if(glitch&&Math.random()<.08)continue;   // 応戦中は受信が乱れて線が抜ける
   const [p,q]=model.segs[i],u=Math.min(1,shown-i);
   const a=proj(p),b=proj([p[0]+(q[0]-p[0])*u,p[1]+(q[1]-p[1])*u,p[2]+(q[2]-p[2])*u]);
   const j=glitch&&Math.random()<.05?(Math.random()-.5)*W*.04:0;
   g.moveTo(a[0]+j,a[1]);g.lineTo(b[0]+j,b[1]);
  }
  g.stroke();g.shadowBlur=0;
  // スキャン中の走査線
  if(progress<1){const y=H*(.1+.8*((t*.9)%1));g.fillStyle='rgba(95,227,245,.15)';g.fillRect(0,y-W/60,W,W/30);}
  label(g,W,H,'3D SCAN',progress<1?'RECEIVING '+Math.floor(progress*100)+'%':'MODEL LOCKED');
 }

 function label(g,W,H,left,right){
  g.font=Math.round(W/22)+'px ui-monospace,Menlo,monospace';g.fillStyle=CYAN;g.textBaseline='top';
  g.fillText(left,W*.04,W*.035);const w=g.measureText(right).width;g.fillText(right,W*.96-w,H-W*.035-W/22);
 }

 // 届いた画像：切り抜き→縮小拡大でぼかす→白黒・コントラスト・ノイズ→帯状の欠け
 function processImage(img,mode,S){
  const heavy=mode==='ambush',out=document.createElement('canvas');out.width=out.height=S;
  const g=out.getContext('2d');
  const zoom=heavy?1.7+Math.random()*.7:1.12+Math.random()*.3;
  const cw=img.width/zoom,ch=img.height/zoom;
  const sx=Math.random()*(img.width-cw),sy=(.15+Math.random()*.7)*(img.height-ch);
  const px=heavy?10:6,small=document.createElement('canvas');small.width=small.height=Math.round(S/px);
  const sg=small.getContext('2d');sg.imageSmoothingEnabled=true;sg.drawImage(img,sx,sy,cw,ch,0,0,small.width,small.height);
  g.imageSmoothingEnabled=true;g.drawImage(small,0,0,S,S);
  const d=g.getImageData(0,0,S,S),p=d.data,noise=heavy?70:34;
  for(let i=0;i<p.length;i+=4){
   let v=p[i]*.3+p[i+1]*.59+p[i+2]*.11;v=(v-90)*1.6+110+(Math.random()-.5)*noise;
   v=Math.max(0,Math.min(255,v));p[i]=v*.86;p[i+1]=v;p[i+2]=v*.9;
  }
  g.putImageData(d,0,0);
  // 受信できなかった帯（黒）と、ずれた帯
  const bands=heavy?7:2;
  for(let b=0;b<bands;b++){
   const y=Math.random()*S,h=S*(.01+Math.random()*(heavy?.07:.03));
   if(Math.random()<.5){g.fillStyle='#000';g.fillRect(0,y,S,h);}
   else g.drawImage(out,0,y,S,h,(Math.random()-.5)*S*.15,y,S,h);
  }
  return out;
 }

 function noiseTile(S){
  const c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d'),d=g.createImageData(S,S);
  for(let i=0;i<d.data.length;i+=4){const v=Math.random()*255;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255;}
  g.putImageData(d,0,0);return c;
 }

 function drawImage(g,W,H,processed,noise,progress,mode,t){
  g.fillStyle='#000';g.fillRect(0,0,W,H);
  const rows=Math.floor(progress*H);
  if(processed&&rows>0)g.drawImage(processed,0,0,processed.width,processed.height*rows/H,0,0,W,rows);
  // まだ届いていない部分は砂嵐
  if(rows<H){g.globalAlpha=.35;g.drawImage(noise,Math.random()*-W*.5,Math.random()*-H*.5,W*1.5,H*1.5);g.globalAlpha=1;
   g.fillStyle='#000';g.globalAlpha=.6;g.fillRect(0,0,W,rows);g.globalAlpha=1;
   if(processed&&rows>0)g.drawImage(processed,0,0,processed.width,processed.height*rows/H,0,0,W,rows);
   g.fillStyle='rgba(200,255,220,.6)';g.fillRect(0,rows,W,Math.max(1,H/160));}
  // 常にかかる軽いノイズと走査線
  g.globalAlpha=mode==='ambush'?.16:.08;g.drawImage(noise,Math.random()*-W*.5,Math.random()*-H*.5,W*1.5,H*1.5);g.globalAlpha=1;
  g.fillStyle='rgba(0,0,0,.25)';for(let y=0;y<H;y+=Math.max(2,H/120))g.fillRect(0,y,W,Math.max(1,H/360));
  // 応戦中はときどき横にぶれる
  if(mode==='ambush'&&progress>=1&&Math.random()<.12){const y=Math.random()*H,h=H*.08;g.drawImage(g.canvas,0,y,W,h,(Math.random()-.5)*W*.12,y,W,h);}
  if(!processed&&progress>=1){g.fillStyle='#ff9a86';g.font=Math.round(W/14)+'px ui-monospace,Menlo,monospace';g.textAlign='center';g.fillText('NO IMAGE',W/2,H/2);g.textAlign='left';}
  label(g,W,H,'RX IMAGE · MONO',progress<1?'RECEIVING '+Math.floor(progress*100)+'%':(mode==='ambush'?'SIGNAL WEAK':'SIGNAL OK'));
 }

 // ===== パネル =====
 function createScanPanel({image,wire,base='assets/enemies/',imageTime=2400,wireTime=3000}){
  const gi=image.getContext('2d'),gw=wire.getContext('2d');
  let raf=0,job=0;
  const noise=noiseTile(128);
  function stop(){cancelAnimationFrame(raf);raf=0;job++;}
  function show(id,mode='spotted'){
   stop();const my=job,model=WIREFRAMES[id];
   let processed=null,failed=false,start=performance.now(),resolve;const done=new Promise(r=>resolve=r);
   const img=new Image();img.onload=()=>{if(my===job)processed=processImage(img,mode,Math.min(512,image.width));};img.onerror=()=>{failed=true;};img.src=base+id+'.jpg';
   let finished=false,last=start,angle=Math.random()*Math.PI*2;
   const frame=now=>{
    if(my!==job)return;
    const t=(now-start)/1000,dt=Math.min(.05,(now-last)/1000);last=now;angle+=dt*.55;
    const pi=Math.min(1,(now-start)/imageTime),pw=Math.min(1,(now-start)/wireTime);
    drawImage(gi,image.width,image.height,processed,noise,processed||failed?pi:Math.min(pi,.02),mode,t);
    drawWire(gw,wire.width,wire.height,model,angle,pw,mode,t);
    if(!finished&&pw>=1&&pi>=1&&(processed||failed)){finished=true;resolve();}
    raf=requestAnimationFrame(frame);
   };
   raf=requestAnimationFrame(frame);
   // 画像の読み込みに失敗しても進行は止めない
   setTimeout(()=>{if(!finished){finished=true;resolve();}},Math.max(imageTime,wireTime)+800);
   return done;
  }
  return {show,stop};
 }

 root.ENEMY_WIREFRAMES=WIREFRAMES;
 root.createScanPanel=createScanPanel;
})(typeof window!=='undefined'?window:globalThis);
