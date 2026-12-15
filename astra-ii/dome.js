const A=Astronomy, matrix=A.Rotation_EQJ_ECT(now)
function vector([a,b,value]){
 const v=A.RotateVector(matrix,A.VectorFromSphere(new A.Spherical(b,a,1),now))
 return [v.x,v.y,v.z,value]
}
const lights=catalog.map(vector),lines=paths.map(path=>path.map(vector)),labels=titles.map(vector)
const stops=bodies.map((o,i)=>({...o,i,lon:(o.a-bodies[1].a+tau)%tau+bodies[1].a})).sort((a,b)=>a.lon-b.lon)
const english=['the Sun','the Moon','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto']
function dome(){
 const clock=t/.65*10,index=Math.min(9,Math.floor(clock)),phase=Math.min(1,clock-index)
 const target=stops[index],prev=stops[index-1]||{lon:target.lon-.48,b:0}
 const ease=smooth(phase/.51),lift=smooth((t-.65)/.21),fade=smooth((t-.79)/.07)
 const yaw=prev.lon+(target.lon-prev.lon)*ease-angle*(1-lift)
 const pitch=(prev.b+(target.b-prev.b)*ease+tilt)*(1-lift)-lift*(Math.PI/2-.94)
 const ca=Math.cos(yaw),sa=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch)
 const focal=Math.min(w*.67,h*.91),scale=focal*(1-lift)+r*lift
 function project([X,Y,Z]){
  let forward=X*ca+Y*sa,depth=(forward*cp+Z*sp)*(1-lift)+lift
  if(depth<.1)return null
  return [(X*sa-Y*ca)*scale/depth,(forward*sp-Z*cp)*scale/depth]
 }
 function at(a,b){return project([Math.cos(a)*Math.cos(b),Math.sin(a)*Math.cos(b),Math.sin(b)])}
 function visible(p){return p&&Math.abs(p[0])<w*.54&&Math.abs(p[1])<h*.59}
 function arc(points,color,width){
  c.beginPath();let active=false
  for(let p of points){if(!p){active=false;continue}
   if(active)c.lineTo(...p);else c.moveTo(...p);active=true}
  c.strokeStyle=color;c.lineWidth=width;c.stroke()
 }
 c.save();c.translate(x,y);c.globalAlpha=1-fade
 for(let j=-5;j<=5;j++)arc(Array.from({length:121},(_,k)=>at(k*3*D,j*15*D)),j?'#9bb9ef20':'#ffd89988',j?.7:1.2)
 for(let j=0;j<24;j++)arc(Array.from({length:61},(_,k)=>at(j*15*D,(k*3-90)*D)),'#9bb9ef20',.7)
 for(let path of lines)arc(path.map(project),'#88c7ff99',1)
 for(let star of lights){
  let p=project(star);if(!visible(p))continue
  let s=Math.max(.4,2.5-star[3]*.36)
  if(s>1.25)glow(...p,s*7,'#78bcff99')
  dot(...p,s,s>.85?'#effaff':'#b1c8eeaa')
 }
 c.globalAlpha=(1-fade)*(1-lift)
 for(let v of labels){
  let p=project(v);if(!visible(p)||Math.hypot(...p)<75)continue
  label(v[3].toUpperCase().split('').join(' '),p,w<600?10:13,'#b1ccec')
 }
 c.globalAlpha=1-fade
 for(let o of [...stops.filter(o=>o!==target),target]){
  let p=at(o.a,o.b);if(!visible(p))continue
  let active=o===target,s=active?13:4
  glow(...p,s*4,o.color+'ac');dot(...p,s,o.color)
  if(active){
   if(o.i===1)dot(p[0]+4,p[1]-2,11,'#263351')
   c.strokeStyle=gold;c.lineWidth=1;c.beginPath();c.arc(...p,25,0,tau);c.stroke()
   for(let d of [-1,1])line([[p[0]+d*31,p[1]],[p[0]+d*41,p[1]]],gold)
  }
 }
 c.restore()
 if(lift<.5&&Math.abs(angle)+Math.abs(tilt)<.01){
  c.save();c.globalAlpha=(1-smooth(lift*2))*(index?smooth((phase-.25)/.24):1)
  let baseline=h*.763
  let shade=c.createRadialGradient(x,baseline,0,x,baseline,Math.min(270,w*.5));shade.addColorStop(0,'#040716fa');shade.addColorStop(.53,'#040716dc');shade.addColorStop(1,'transparent');c.fillStyle=shade;c.fillRect(0,0,w,h)
  c.shadowBlur=12;c.shadowColor='#000'
  label(String(index+1).padStart(2,'0')+'   /   10',[x,baseline-34],12,gold)
  c.font='italic '+Math.min(34,w*.065)+'px Georgia,serif';c.fillStyle='#fff6dd'
  c.fillText('Here is '+english[target.i]+'.',x,baseline);c.restore()
 }
}
