/* 砲撃決闘の爆発・煙・水しぶき（3D 爆発ラボの描き方を移植）。
   火と閃光は加算合成のビルボード、煙としぶきは奥から順に並べ替えた通常合成のビルボード、
   火花と木片の軌跡は速度方向に伸ばした板で描く。爆発の光は点光源を使い回す。 */
function createDuelFX(THREE,scene,opt){
 const V3=THREE.Vector3;
 const rand=(a,b)=>a+Math.random()*(b-a);
 const easeOut=t=>1-(1-t)*(1-t),easeOutCubic=t=>1-Math.pow(1-t,3);
 const waterAt=opt.waterAt,sunDir=opt.sunDir.clone().normalize();

 /* ---------- テクスチャ（2×2 のアトラス。タイル0は左下） ---------- */
 function atlas(draw){const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');
  for(let i=0;i<4;i++){x.save();x.translate((i%2)*128,(1-Math.floor(i/2))*128);draw(x,i);x.restore()}
  return new THREE.CanvasTexture(c)}
 function blob(x,cx,cy,r,a){const g=x.createRadialGradient(cx,cy,0,cx,cy,r);g.addColorStop(0,`rgba(255,255,255,${a})`);g.addColorStop(.45,`rgba(255,255,255,${a*.5})`);g.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=g;x.beginPath();x.arc(cx,cy,r,0,7);x.fill()}
 let seed=7;const srnd=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
 const glowAtlas=atlas((x,i)=>{
  if(i===0)blob(x,64,64,62,1);
  else if(i===1){for(let k=0;k<3;k++){x.strokeStyle=`rgba(255,255,255,${.35-k*.1})`;x.lineWidth=7+k*8;x.beginPath();x.arc(64,64,52,0,7);x.stroke()}}
  else if(i===2){for(let k=0;k<10;k++){const a=srnd()*7,d=srnd()*22;blob(x,64+Math.cos(a)*d,64+Math.sin(a)*d,22+srnd()*20,.55)}}
  else{blob(x,64,64,62,1);x.globalCompositeOperation='lighter';for(const [w,h] of[[124,5],[5,124]]){const g=x.createLinearGradient(64-w/2,64-h/2,64+w/2,64+h/2);g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(.5,'rgba(255,255,255,.9)');g.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=g;x.fillRect(64-w/2,64-h/2,w,h)}}
 });
 const smokeAtlas=atlas((x,i)=>{
  seed=1000+i*97;
  for(let k=0;k<12;k++){const a=srnd()*7,d=srnd()*26,r=18+srnd()*18,cx=64+Math.cos(a)*d,cy=64+Math.sin(a)*d;const g=x.createRadialGradient(cx,cy,0,cx,cy,r);
   const v=200+srnd()*55|0;g.addColorStop(0,`rgba(${v},${v},${v},.5)`);g.addColorStop(.6,`rgba(${v},${v},${v},.25)`);g.addColorStop(1,`rgba(${v},${v},${v},0)`);x.fillStyle=g;x.beginPath();x.arc(cx,cy,r,0,7);x.fill()}
 });

 /* ---------- 板ポリを大量に描く仕組み ---------- */
 function instanced(attrs,cap){
  const base=new THREE.PlaneGeometry(1,1),g=new THREE.InstancedBufferGeometry();
  g.index=base.index;g.setAttribute('position',base.attributes.position);g.setAttribute('uv',base.attributes.uv);
  const b={};for(const [name,size] of attrs){const a=new THREE.InstancedBufferAttribute(new Float32Array(cap*size),size);a.setUsage(THREE.DynamicDrawUsage);g.setAttribute(name,a);b[name]=a.array}
  g.instanceCount=0;return{g,b,cap,n:0,attrs};
 }
 function finish(sys){sys.g.instanceCount=sys.n;for(const [name] of sys.attrs)sys.g.attributes[name].needsUpdate=true}
 const BILL_VS=`
 attribute vec3 iPos;attribute float iSize;attribute float iRot;attribute vec4 iColor;attribute float iTile;
 uniform vec3 uLP[4];uniform vec3 uLC[4];
 varying vec2 vUv;varying vec4 vColor;varying float vDepth;varying vec2 vQ;varying float vSize;varying vec3 vLit;
 void main(){
  vec4 mv=modelViewMatrix*vec4(iPos,1.);
  float c=cos(iRot),s=sin(iRot);vec2 q=position.xy;vec2 r=vec2(c*q.x-s*q.y,s*q.x+c*q.y);
  mv.xy+=r*iSize;vDepth=-mv.z;vSize=iSize;vQ=r*2.;
  vUv=(uv+vec2(mod(iTile,2.),floor(iTile/2.)))*.5;vColor=iColor;
  vec3 lit=vec3(0.);for(int i=0;i<4;i++){vec3 d=uLP[i]-iPos;lit+=uLC[i]/(1.+dot(d,d)/900.);}vLit=lit;
  gl_Position=projectionMatrix*mv;
 }`;
 const lightU={uLP:{value:[0,1,2,3].map(()=>new V3(0,-999,0))},uLC:{value:[0,1,2,3].map(()=>new V3())}};
 const fogU={uFogColor:{value:new THREE.Color()},uFogNear:{value:300},uFogFar:{value:1500}};
 const glowSys=instanced([['iPos',3],['iSize',1],['iRot',1],['iColor',4],['iTile',1]],4000);
 const glowMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{map:{value:glowAtlas},...lightU,...fogU},vertexShader:BILL_VS,
  fragmentShader:`uniform sampler2D map;uniform float uFogNear,uFogFar;varying vec2 vUv;varying vec4 vColor;varying float vDepth;varying float vSize;
  void main(){vec4 t=texture2D(map,vUv);float near=smoothstep(.3,.3+vSize*.5,vDepth);float fog=1.-.8*smoothstep(uFogNear,uFogFar,vDepth);
   gl_FragColor=vec4(vColor.rgb*t.rgb,t.a*vColor.a*near*fog);}`});
 const smokeSys=instanced([['iPos',3],['iSize',1],['iRot',1],['iColor',4],['iTile',1]],3500);
 const smokeMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{map:{value:smokeAtlas},uLight:{value:new THREE.Vector2(0,1)},uAmb:{value:new V3(1.02,1.02,1.04)},...lightU,...fogU},vertexShader:BILL_VS,
  fragmentShader:`uniform sampler2D map;uniform vec2 uLight;uniform vec3 uAmb;uniform vec3 uFogColor;uniform float uFogNear,uFogFar;
  varying vec2 vUv;varying vec4 vColor;varying float vDepth;varying vec2 vQ;varying float vSize;varying vec3 vLit;
  void main(){vec4 t=texture2D(map,vUv);float shade=.62+.38*clamp(dot(vQ,uLight),-1.,1.);
   vec3 col=vColor.rgb*t.r*uAmb*shade+vLit*.5*t.r;
   col=mix(col,uFogColor,smoothstep(uFogNear,uFogFar,vDepth));
   gl_FragColor=vec4(col,t.a*vColor.a*smoothstep(.2,.2+vSize*.45,vDepth));}`});
 const streakSys=instanced([['iPos',3],['iTail',3],['iWidth',1],['iColor',4]],1500);
 const streakMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  vertexShader:`attribute vec3 iPos;attribute vec3 iTail;attribute float iWidth;attribute vec4 iColor;varying vec2 vP;varying vec4 vColor;varying float vDepth;
  void main(){vec4 h=modelViewMatrix*vec4(iPos,1.),t=modelViewMatrix*vec4(iTail,1.);vec3 d=h.xyz-t.xyz;
   vec3 cr=cross(d,normalize(h.xyz));float cl=length(cr);vec3 side=cl>1e-5?cr/cl:vec3(1.,0.,0.);
   float f=position.y+.5;vec3 p=mix(t.xyz,h.xyz,f)+side*position.x*iWidth;vP=vec2(position.x*2.,f);vColor=iColor;vDepth=-p.z;gl_Position=projectionMatrix*vec4(p,1.);}`,
  fragmentShader:`varying vec2 vP;varying vec4 vColor;varying float vDepth;void main(){float a=(1.-vP.x*vP.x)*(.25+.75*vP.y)*vColor.a*smoothstep(.2,1.5,vDepth);gl_FragColor=vec4(vColor.rgb,a);}`});
 const objs=[[smokeSys,smokeMat,2],[glowSys,glowMat,3],[streakSys,streakMat,4]].map(([sys,mat,order])=>{const o=new THREE.Mesh(sys.g,mat);o.frustumCulled=false;o.renderOrder=order;scene.add(o);return o});

 /* ---------- 色 ---------- */
 const RAMP=24;
 const FIRE=(()=>{const stops=[[0,255,255,240],[.12,255,236,140],[.35,255,150,45],[.65,200,55,20],[1,70,20,14]],out=[];
  for(let i=0;i<RAMP;i++){const t=i/(RAMP-1);let k=0;while(k<stops.length-2&&t>stops[k+1][0])k++;const a=stops[k],b=stops[k+1],u=(t-a[0])/(b[0]-a[0]);out.push([0,1,2].map(j=>(a[j+1]+(b[j+1]-a[j+1])*u)/255))}return out})();
 const fireAt=t=>FIRE[Math.min(RAMP-1,Math.max(0,Math.floor(t*(RAMP-1))))];

 /* ---------- 粒子 ---------- */
 const parts=[],pieces=[];const MAX=8000;
 function add(p){if(parts.length<MAX){p.age=0;p.delay=p.delay||0;parts.push(p)}}
 function randDir(){const u=rand(-1,1),a=rand(0,Math.PI*2),r=Math.sqrt(1-u*u);return[Math.cos(a)*r,u,Math.sin(a)*r]}
 const lights=[0,1,2].map(()=>{const l=new THREE.PointLight('#ffb070',0,140,2);scene.add(l);return{l,peak:0,t:9}});
 function pulse(p,power){const L=lights.reduce((a,b)=>a.l.intensity<=b.l.intensity?a:b);L.l.position.copy(p);L.peak=power;L.t=0}
 const woodGeo=new THREE.BoxGeometry(1,1,1),woodMat=new THREE.MeshStandardMaterial({color:'#6b4a2a',roughness:.85});
 let wind=new V3();

 // 砲口：閃光・火の舌・火花、そして黒色火薬の白い煙
 function muzzle(origin,dir,vel){
  const o=origin,d=dir.clone().normalize();
  add({kind:'flash',x:o.x+d.x,y:o.y+d.y,z:o.z+d.z,life:.16,size:12});pulse(o,3.5);
  for(let i=0;i<9;i++){const sp=rand(8,26),j=randDir();add({kind:'fire',x:o.x,y:o.y,z:o.z,vx:d.x*sp+j[0]*3,vy:d.y*sp+j[1]*3,vz:d.z*sp+j[2]*3,drag:6,life:rand(.15,.35),r0:.5,r1:rand(1.2,2),heat:rand(.3,.7),rot:rand(0,7),vr:0})}
  for(let i=0;i<8;i++){const j=randDir(),sp=rand(20,45);add({kind:'spark',x:o.x,y:o.y,z:o.z,vx:d.x*sp+j[0]*10,vy:d.y*sp+j[1]*10+4,vz:d.z*sp+j[2]*10,drag:2.5,life:rand(.25,.6),w:.12})}
  for(let i=0;i<22;i++){const k=i/22,sp=rand(4,26)*(1-k*.5),j=randDir();
   add({kind:'smoke',x:o.x+d.x*k*3,y:o.y+d.y*k*3,z:o.z+d.z*k*3,vx:d.x*sp+j[0]*2+vel.x,vy:d.y*sp+j[1]*2+.5,vz:d.z*sp+j[2]*2+vel.z,drag:rand(1.4,2.2),life:rand(6,9),r0:rand(1,1.8),r1:rand(6,11),rot:rand(0,7),vr:rand(-.2,.2),tile:Math.random()*4|0,peak:rand(.65,.85),g0:1.18,g1:1.08,windK:1,delay:Math.random()*.06})}
 }
 // 命中：火球・閃光・衝撃波・木片・黒煙
 function impact(p,vel){
  const s=1.4;
  add({kind:'flash',x:p.x,y:p.y,z:p.z,life:.24,size:30*s});pulse(p,8);
  add({kind:'ring',x:p.x,y:p.y,z:p.z,life:.55,r0:2,r1:34*s});
  for(let i=0;i<46;i++){const d=randDir(),sp=Math.sqrt(Math.random())*22*s,r=rand(2,4)*s;
   add({kind:'fire',x:p.x+d[0],y:p.y+d[1]+1,z:p.z+d[2],vx:d[0]*sp+vel.x,vy:Math.abs(d[1])*sp*.8+3,vz:d[2]*sp+vel.z,drag:rand(3,4.5),life:rand(.6,1.2),r0:r*.6,r1:r*rand(1.6,2.3),heat:rand(.85,1.1),rot:rand(0,7),vr:rand(-1.5,1.5),delay:Math.random()<.25?rand(0,.1):0})}
  add({kind:'fire',x:p.x,y:p.y+1,z:p.z,vx:vel.x,vy:2,vz:vel.z,drag:3,life:.9,r0:6,r1:13,heat:.9,rot:0,vr:.5});
  for(let i=0;i<60;i++){const d=randDir(),sp=rand(35,110);add({kind:'spark',x:p.x,y:p.y,z:p.z,vx:d[0]*sp,vy:Math.abs(d[1])*sp,vz:d[2]*sp,drag:rand(1.6,2.6),life:rand(.4,1),w:rand(.15,.3)})}
  for(let i=0;i<16&&pieces.length<120;i++){const d=randDir(),sp=rand(10,32);
   const m=new THREE.Mesh(woodGeo,woodMat);m.scale.set(rand(.15,.4),rand(.1,.25),rand(.6,2.2));m.position.copy(p);scene.add(m);
   const q={kind:'wood',x:p.x,y:p.y,z:p.z,vx:d[0]*sp+vel.x,vy:Math.abs(d[1])*sp+6,vz:d[2]*sp+vel.z,drag:.4,life:rand(2.5,4),mesh:m,spin:[rand(-9,9),rand(-9,9),rand(-9,9)],trail:0};
   pieces.push(q);add(q)}
  for(let i=0;i<26;i++){const d=randDir(),sp=Math.sqrt(Math.random())*9;
   add({kind:'smoke',x:p.x+d[0]*2,y:p.y+Math.abs(d[1])*2+1,z:p.z+d[2]*2,vx:d[0]*sp+vel.x*.3,vy:Math.abs(d[1])*sp+1.5,vz:d[2]*sp+vel.z*.3,drag:rand(1,1.5),life:rand(5,9),r0:rand(2.5,4),r1:rand(9,16),rot:rand(0,7),vr:rand(-.25,.25),tile:Math.random()*4|0,peak:rand(.6,.85),g0:.1,g1:.32,windK:1,delay:rand(.05,.3)})}
  for(let i=0;i<18;i++){const d=randDir(),sp=rand(3,16);add({kind:'ember',x:p.x,y:p.y,z:p.z,vx:d[0]*sp,vy:Math.abs(d[1])*sp+2,vz:d[2]*sp,drag:rand(.8,1.4),life:rand(1.2,2.8),r:rand(.25,.45),ph:rand(0,7),delay:rand(.05,.3)})}
 }
 // 着水：ほぼ真上に立つ細い水柱、根元の王冠、飛び散る水滴、残る霧
 function splash(p){
  for(let i=0;i<56;i++){const a=rand(0,Math.PI*2),o=rand(0,.9),k=Math.random();
   add({kind:'spray',x:p.x+Math.cos(a)*o,y:p.y,z:p.z+Math.sin(a)*o,vx:Math.cos(a)*rand(0,.5),vy:10+k*14,vz:Math.sin(a)*rand(0,.5),drag:.12,life:rand(2,3.2),r0:rand(.8,1.2),r1:rand(1.8,2.8)+k*.8,rot:rand(0,7),vr:rand(-1,1),tile:Math.random()*4|0,peak:1,delay:k*.12})}
  for(let i=0;i<14;i++){const a=i/14*Math.PI*2+rand(-.2,.2),sp=rand(2.5,5);
   add({kind:'spray',x:p.x+Math.cos(a)*.8,y:p.y,z:p.z+Math.sin(a)*.8,vx:Math.cos(a)*sp,vy:rand(3,6),vz:Math.sin(a)*sp,drag:.6,life:rand(.9,1.4),r0:.4,r1:rand(.9,1.4),rot:rand(0,7),vr:0,tile:Math.random()*4|0,peak:.75})}
  for(let i=0;i<16;i++){const a=rand(0,Math.PI*2),sp=rand(.5,2.5);
   add({kind:'spark',white:1,x:p.x,y:p.y+1,z:p.z,vx:Math.cos(a)*sp,vy:rand(12,24),vz:Math.sin(a)*sp,drag:.1,life:rand(1.4,2.4),w:.12})}
  for(let i=0;i<8;i++){const a=rand(0,Math.PI*2),sp=rand(1,2.5);
   add({kind:'smoke',x:p.x,y:p.y+rand(1,6),z:p.z,vx:Math.cos(a)*sp,vy:rand(.2,1),vz:Math.sin(a)*sp,drag:1.5,life:rand(2,3.2),r0:1,r1:rand(3,5),rot:rand(0,7),vr:0,tile:Math.random()*4|0,peak:.35,g0:.98,g1:.95,windK:.6,delay:rand(.3,.8)})}
 }
 // 炎上：毎フレーム呼ぶ。炎と、風下へ流れる黒煙の柱
 const burnClock=new WeakMap();
 function burn(key,p,dt,strength=1){
  let c=(burnClock.get(key)||0)+dt;
  while(c>.03){c-=.03;
   const j=randDir();add({kind:'fire',x:p.x+j[0]*1.5,y:p.y+rand(0,1),z:p.z+j[2]*1.5,vx:j[0]*1.5,vy:rand(3,7),vz:j[2]*1.5,drag:1.2,life:rand(.5,.9),r0:rand(.8,1.4)*strength,r1:rand(2.2,3.4)*strength,heat:rand(.25,.6),rot:rand(0,7),vr:rand(-2,2)});
   if(Math.random()<.45)add({kind:'smoke',x:p.x+j[0],y:p.y+2.5,z:p.z+j[2],vx:j[0],vy:rand(4,7),vz:j[2],drag:.35,life:rand(5,8),r0:rand(1.2,2),r1:rand(7,12)*strength,rot:rand(0,7),vr:rand(-.2,.2),tile:Math.random()*4|0,peak:rand(.6,.85),g0:.08,g1:.28,windK:1});
   if(Math.random()<.12)add({kind:'ember',x:p.x,y:p.y+1,z:p.z,vx:j[0]*3,vy:rand(4,9),vz:j[2]*3,drag:.8,life:rand(1,2.2),r:rand(.2,.4),ph:rand(0,7)});
  }
  burnClock.set(key,c);
  pulseSteady(p,strength);
 }
 const steady={l:new THREE.PointLight('#ff8a3a',0,90,2),on:0};scene.add(steady.l);
 function pulseSteady(p,strength){steady.l.position.set(p.x,p.y+3,p.z);steady.on=strength}
 function bubbles(p){add({kind:'smoke',x:p.x,y:p.y+.15,z:p.z,vx:0,vy:.4,vz:0,drag:0,life:rand(.8,1.4),r0:.3,r1:rand(1.2,2),rot:rand(0,7),vr:0,tile:Math.random()*4|0,peak:.5,g0:.95,g1:.9,windK:0})}

 function update(dt,camera,windVec){
  wind.copy(windVec);
  for(let i=parts.length-1;i>=0;i--){
   const p=parts[i];
   if(p.delay>0){p.delay-=dt;continue}
   p.age+=dt;
   if(p.age>=p.life){if(p.mesh){scene.remove(p.mesh);pieces.splice(pieces.indexOf(p),1)}parts.splice(i,1);continue}
   const k=Math.exp(-(p.drag||0)*dt);p.vx*=k;p.vy*=k;p.vz*=k;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;
   if(p.vr)p.rot+=p.vr*dt;
   switch(p.kind){
    case'smoke':{const w=p.windK*Math.min(1,p.age/1.5);p.x+=wind.x*w*dt;p.z+=wind.z*w*dt;p.y+=.6*dt;break}
    case'fire':p.y+=2*dt*(p.age/p.life);break;
    case'spark':p.vy-=9.8*dt;break;
    case'spray':{p.vy-=9.8*dt;const w=waterAt(p.x,p.z);if(p.y<w&&p.vy<0){p.y=w;p.vy=0;p.vx*=.3;p.vz*=.3}break}
    case'ember':p.vy+=(.8-p.vy*.2)*dt;p.x+=wind.x*.4*dt;p.z+=wind.z*.4*dt;break;
    case'wood':{p.vy-=9.8*dt;const w=waterAt(p.x,p.z);
     if(p.y<w){if(!p.wet){p.wet=1;bubbles({x:p.x,y:w,z:p.z})}p.y=w-.05;p.vx*=.9;p.vz*=.9;p.vy=0;p.spin=p.spin.map(v=>v*.9)}
     const m=p.mesh;m.position.set(p.x,p.y,p.z);m.rotation.x+=p.spin[0]*dt;m.rotation.y+=p.spin[1]*dt;m.rotation.z+=p.spin[2]*dt;
     p.trail-=dt;if(p.trail<=0&&!p.wet&&p.age<1.4){p.trail=.05;add({kind:'smoke',x:p.x,y:p.y,z:p.z,vx:0,vy:0,vz:0,drag:0,life:rand(1,1.8),r0:.3,r1:rand(1.2,2),rot:rand(0,7),vr:0,tile:Math.random()*4|0,peak:.5,g0:.15,g1:.35,windK:.8})}
     break}
   }
  }
  for(const L of lights){L.t+=dt;L.l.intensity=L.peak*Math.exp(-L.t*6)}
  steady.l.intensity=steady.on?2.2*steady.on*(.8+Math.random()*.4):0;steady.on=0;
  build(camera);
 }
 const camFwd=new V3(),tmp=new V3();
 function build(camera){
  glowSys.n=smokeSys.n=streakSys.n=0;
  const G=glowSys.b,S=smokeSys.b,K=streakSys.b;
  const glow=(x,y,z,size,rot,c,a,tile)=>{if(glowSys.n>=glowSys.cap)return;const n=glowSys.n++;G.iPos[n*3]=x;G.iPos[n*3+1]=y;G.iPos[n*3+2]=z;G.iSize[n]=size;G.iRot[n]=rot;G.iColor[n*4]=c[0];G.iColor[n*4+1]=c[1];G.iColor[n*4+2]=c[2];G.iColor[n*4+3]=a;G.iTile[n]=tile};
  camera.getWorldDirection(camFwd);
  const cx=camera.position.x,cy=camera.position.y,cz=camera.position.z,smokes=[];
  for(const p of parts){
   if(p.delay>0)continue;const t=p.age/p.life;
   switch(p.kind){
    case'fire':{const r=p.r0+(p.r1-p.r0)*easeOut(t);glow(p.x,p.y,p.z,r*2,p.rot,fireAt(Math.pow(t,.8)*p.heat),Math.pow(1-t,1.3),2);break}
    case'flash':glow(p.x,p.y,p.z,p.size*(.5+t*.9),0,fireAt(.02),Math.pow(1-t,2),3);break;
    case'ring':{const r=p.r0+(p.r1-p.r0)*easeOutCubic(t);glow(p.x,p.y,p.z,r*2,0,fireAt(.15),Math.pow(1-t,1.5)*.6,1);break}
    case'ember':glow(p.x,p.y,p.z,p.r*4,0,fireAt(.3),(1-t)*(.6+.4*Math.sin(p.age*25+p.ph)),0);break;
    case'spark':{if(streakSys.n>=streakSys.cap)break;const c=p.white?[.75,.82,.9]:fireAt(t*.6),n=streakSys.n++;K.iPos.set([p.x,p.y,p.z],n*3);K.iTail.set([p.x-p.vx*.03,p.y-p.vy*.03,p.z-p.vz*.03],n*3);K.iWidth[n]=p.w*(1-t*.5);K.iColor.set([c[0],c[1],c[2],(1-t)*(p.white?.6:1)],n*4);break}
    case'smoke':case'spray':{
     const r=p.r0+(p.r1-p.r0)*easeOutCubic(t),a=p.kind==='spray'?Math.min(1,t/.04)*(1-Math.pow(t,2.5))*p.peak:Math.min(1,t/.06)*Math.pow(1-t,1.3)*p.peak;
     smokes.push({p,r,a,t,d:(p.x-cx)*camFwd.x+(p.y-cy)*camFwd.y+(p.z-cz)*camFwd.z});break}
   }
  }
  smokes.sort((a,b)=>b.d-a.d);
  for(const s of smokes){
   if(smokeSys.n>=smokeSys.cap)break;
   const p=s.p,n=smokeSys.n++,g=p.kind==='spray'?1.3:p.g0+(p.g1-p.g0)*Math.min(1,s.t*1.6);
   S.iPos[n*3]=p.x;S.iPos[n*3+1]=p.y;S.iPos[n*3+2]=p.z;S.iSize[n]=s.r*2.6;S.iRot[n]=p.rot;
   S.iColor[n*4]=g;S.iColor[n*4+1]=g;S.iColor[n*4+2]=p.kind==='spray'?1.06*g:g*.98;S.iColor[n*4+3]=s.a;S.iTile[n]=p.tile;
  }
  finish(glowSys);finish(smokeSys);finish(streakSys);
  for(let i=0;i<4;i++){const l=i<3?lights[i].l:steady.l;lightU.uLP.value[i].copy(l.position);const k=l.intensity*.3;lightU.uLC.value[i].set(l.color.r*k,l.color.g*k,l.color.b*k)}
  tmp.copy(sunDir).transformDirection(camera.matrixWorldInverse);smokeMat.uniforms.uLight.value.set(tmp.x,tmp.y).normalize();
  if(scene.fog){fogU.uFogColor.value.copy(scene.fog.color);fogU.uFogNear.value=scene.fog.near;fogU.uFogFar.value=scene.fog.far}
 }
 function reset(){for(const p of parts)if(p.mesh)scene.remove(p.mesh);parts.length=pieces.length=0;for(const L of lights){L.peak=0;L.l.intensity=0}steady.on=0;steady.l.intensity=0}
 return{muzzle,impact,splash,burn,bubbles,update,reset,count:()=>parts.length};
}
