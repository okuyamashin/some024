const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../flight-link.js'),'utf8');
function pose(seq=0,paused=false,x=0){return {t:'pose',v:1,seq,paused,pos:[x,100,200],q:[0,0,0,1],T:[0,0,-1],Ts:[0,0,-1],R:[1,0,0],U:[0,1,0],bank:0,s:x,speed:140,vx:0,vy:0};}
function setup(){
 let clock=0,number=0;const queue=[],timers=new Map(),peers=new Map();
 class Events{constructor(){this.handlers={};}on(event,fn){(this.handlers[event]??=[]).push(fn);return this;}emit(event,value){for(const fn of this.handlers[event]||[])fn(value);}}
 class Conn extends Events{constructor(){super();this.open=false;this.bufferSize=0;}send(data){if(JSON.stringify(data).length>8192)throw Error('message size limit');if(!this.open)throw Error('closed');const copy=structuredClone(data);queue.push(()=>{if(this.other.open)this.other.emit('data',copy);});}close(){if(!this.open)return;this.open=false;this.other.open=false;queue.push(()=>{this.emit('close');this.other.emit('close');});}}
 class Peer extends Events{
  constructor(id){super();this.id=typeof id==='string'?id:'guest-'+(++number);this.destroyed=false;this.disconnected=false;this.links=[];peers.set(this.id,this);queue.push(()=>this.emit('open',this.id));}
  connect(id){const a=new Conn(),b=new Conn();a.other=b;b.other=a;queue.push(()=>{const host=peers.get(id);if(!host){this.emit('error',{type:'peer-unavailable'});return;}this.links.push(a);host.links.push(b);host.emit('connection',b);a.open=b.open=true;a.emit('open');b.emit('open');});return a;}
  reconnect(){this.disconnected=false;queue.push(()=>this.emit('open',this.id));}
  destroy(){this.destroyed=true;for(const c of this.links)c.close();peers.delete(this.id);}
 }
 function addTimer(fn,ms,repeat){const id=++number;timers.set(id,{fn,ms,next:clock+ms,repeat});return id;}
 const location={href:'https://example.test/kurobe3d.html',search:'',hash:''};
 const window={Peer};vm.runInNewContext(source,{window,location,URL,URLSearchParams,crypto:{getRandomValues:a=>{for(let i=0;i<a.length;i++)a[i]=i+1;return a;}},performance:{now:()=>clock},setInterval:(fn,ms)=>addTimer(fn,ms,true),clearInterval:id=>timers.delete(id),setTimeout:(fn,ms)=>addTimer(fn,ms,false),clearTimeout:id=>timers.delete(id),document:{visibilityState:'visible',addEventListener(){},removeEventListener(){}}});
 function flush(){let n=0;while(queue.length){queue.shift()();if(++n>1000)throw Error('event loop runaway');}}
 function tick(ms){const end=clock+ms;while(true){const entries=[...timers].filter(([,v])=>v.next<=end).sort((a,b)=>a[1].next-b[1].next);if(!entries.length)break;const [id,timer]=entries[0];clock=timer.next;if(timer.repeat)timer.next+=timer.ms;else timers.delete(id);timer.fn();flush();}clock=end;flush();}
 return {api:window.FlightLink,flush,tick,location,now:()=>clock};
}
test('validates protocol, sequence, finite positions, and QR room IDs',()=>{
 const {api}=setup();assert(api.validPose(pose()));assert(!api.validPose({...pose(),pos:[NaN,0,0]}));assert(!api.validPose({...pose(),v:2}));
 assert.equal(api.roomFromHash('#flight=some024-flight-abc'),'some024-flight-abc');assert.equal(api.roomFromHash('#flight=bad%3Fid'),null);
});
test('interpolates translation and orientation; rejects old packets; freezes immediately on pause and stale data',()=>{
 const {api}=setup(),buffer=api.createBuffer();buffer.push(pose(0,false,0),0);buffer.push({...pose(1,false,10),q:[0,1,0,0]},100);
 const middle=buffer.sample(130);assert.equal(middle.pos[0],5);assert(Math.abs(Math.hypot(...middle.q)-1)<1e-8);assert(Math.abs(middle.q[1]-Math.SQRT1_2)<1e-8);
 assert.equal(buffer.push(pose(0,false,999),140),false);
 buffer.push(pose(2,true,20),150);assert.equal(buffer.sample(150).pos[0],20);assert.equal(buffer.sample(150).paused,true);
 buffer.push(pose(3,false,21),200);assert.equal(buffer.sample(200).pos[0],21);assert.equal(buffer.sample(5000).pos[0],21);assert.equal(buffer.fresh(5000),false);
});
test('host/client handshake, pose stream, pause/resume and disconnect freeze work together',()=>{
 const s=setup();let current=pose(0,false,10),url;const states=[];
 const host=s.api.createHost({getPose:()=>current,onUrl:u=>url=u});s.flush();
 assert(url.includes('kurobe-sensor.html?v=sync10#flight=some024-flight-'));
 const client=s.api.createClient(new URL(url).hash.slice(8),{onStatus:state=>states.push(state)});s.flush();
 assert.equal(client.sample(s.now()).pos[0],10);assert(client.fresh(s.now()));
 current=pose(0,false,30);s.tick(100);assert.equal(client.sample(s.now()+80).pos[0],30);
 current=pose(0,true,40);host.send(s.now(),true);s.flush();assert.equal(client.sample(s.now()).pos[0],40);assert.equal(client.sample(s.now()).paused,true);assert(states.includes('paused'));
 s.tick(1000);assert.equal(client.sample(s.now()).pos[0],40);
 current=pose(0,false,50);host.send(s.now(),true);s.flush();assert.equal(client.sample(s.now()).pos[0],50);assert.equal(client.sample(s.now()).paused,false);
 host.destroy();s.tick(2000);assert.equal(client.sample(s.now()).pos[0],50);assert.equal(client.fresh(s.now()),false);client.destroy();
});
test('remote page never runs independent steering and cannot locally override host pause',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../kurobe-sensor.html'),'utf8');
 assert(html.includes('if(!remoteMode)steer(dt)'));assert(html.includes('if(!remoteMode)steer(0)'));
 assert(html.includes('if(remoteMode){if(updateRemote(now))update(dt);}'));
 assert(html.includes('function setPause(v){if(remoteMode)return;'));
 assert(html.includes('player.obj.quaternion.fromArray(pose.q)'));
});
function enemy(id,x=0,hp=3,kind='small'){return {id,kind,pos:[x,50,100],q:[0,0,0,1],T:[0,0,-1],hp,max:kind==='boss'?160:3,r:kind==='boss'?26:2.6,s:200,v:20,time:1,hit:0};}
function death(id,at=1){return {id,enemyId:id,at,kind:'small',pos:[0,50,100],velocity:[0,0,20],scale:1,pal:'fire'};}
test('enemy packets reject invalid shapes, duplicate IDs and non-finite state',()=>{
 const {api}=setup();const p={...pose(),simTime:1,enemies:[enemy(1)],deaths:[death(1)]};assert(api.validPose(p));
 assert(!api.validPose({...p,enemies:[enemy(1),enemy(1)]}));
 assert(!api.validPose({...p,enemies:[{...enemy(1),hp:NaN}]}));
 assert(!api.validPose({...p,deaths:[{...death(1),pos:[NaN,0,0]}]}));
});
test('enemy interpolation preserves identity, spawn/despawn timing, HP and shortest quaternion path',()=>{
 const {api}=setup();const a=[enemy(1,0),enemy(2,0)],b=[{...enemy(1,10,1),q:[0,0,0,-1]},enemy(3,10)];
 const mid=api.interpolateEnemies(a,b,.5);assert.equal(mid.length,2);assert.equal(mid[0].id,1);assert.equal(mid[0].pos[0],5);assert.equal(mid[0].hp,3);assert.equal(mid[1].id,2);assert.equal(mid[0].q[3],1);
 const end=api.interpolateEnemies(a,b,1);assert.equal(end[0].hp,1);assert.equal(end[1].id,3);
});
test('pause freezes enemy positions immediately and does not interpolate away host HP',()=>{
 const {api}=setup(),buffer=api.createBuffer();buffer.push({...pose(0),simTime:1,enemies:[enemy(1,0)]},0);
 buffer.push({...pose(1),simTime:1.1,enemies:[enemy(1,10)]},100);assert.equal(buffer.sample(130).enemies[0].pos[0],5);
 buffer.push({...pose(2,true),simTime:1.2,enemies:[enemy(1,20,1)]},150);
 assert.equal(buffer.sample(150).enemies[0].pos[0],20);assert.equal(buffer.sample(800).enemies[0].hp,1);
});
test('death events play once across repeated snapshots and ignore historical deaths on late join',()=>{
 const {api}=setup(),tracker=api.createDeathTracker(),played=[];
 tracker.consume({simTime:5,deaths:[death(1,1),death(2,4.9)]},d=>played.push(d.id));
 tracker.consume({simTime:5.1,deaths:[death(1,1),death(2,4.9)]},d=>played.push(d.id));
 tracker.consume({simTime:5.2,deaths:[death(2,4.9),death(3,5.15)]},d=>played.push(d.id));
 assert.deepEqual(played,[2,3]);assert.equal(tracker.lastId,3);
});
function shot(id,kind='bullet',x=0){return {id,kind,pos:[x,30,40],vel:[500,0,0],q:[0,0,0,1],age:.1,born:1,origin:[0,30,40],initialVelocity:[500,0,0],tracer:true,heavy:false};}
function weaponEvent(id,kind='hit',at=1){return {id,kind,at,pos:[100,30,40],velocity:[0,0,0],scale:1,pal:'fire'};}
test('validates all four projectile types, AA sites, effects and duplicate IDs',()=>{
 const {api}=setup(),p={...pose(),simTime:1,projectiles:['bullet','boss','aa','missile'].map((kind,i)=>shot(i+1,kind)),weaponEvents:[weaponEvent(1)],sites:[{id:1,heavy:true,dead:0,pos:[0,0,0],q:[0,0,0,1],yaw:0,pitch:0}]};
 assert(api.validPose(p));assert(!api.validPose({...p,projectiles:[shot(1),shot(1)]}));assert(!api.validPose({...p,projectiles:[{...shot(1),vel:[NaN,0,0]}]}));assert(!api.validPose({...p,weaponEvents:[weaponEvent(1,'unknown')]}));
});
test('interpolates bullet and missile trajectories, spawn/removal and missile quaternion',()=>{
 const {api}=setup(),buffer=api.createBuffer();
 buffer.push({...pose(0),simTime:1,projectiles:[shot(1),shot(2,'missile')],weaponEvents:[]},0);
 buffer.push({...pose(1),simTime:1.1,projectiles:[shot(1,'bullet',10),{...shot(2,'missile',20),q:[0,1,0,0]},shot(3)],weaponEvents:[weaponEvent(1)]},100);
 const mid=buffer.sample(130);assert.equal(mid.projectiles[0].pos[0],5);assert.equal(mid.projectiles[1].pos[0],10);assert(Math.abs(mid.projectiles[1].q[1]-Math.SQRT1_2)<1e-8);assert.equal(mid.projectiles.length,2);assert.equal(mid.weaponEvents.length,0);
 buffer.push({...pose(2,true),simTime:1.2,projectiles:[shot(3,'aa',30)],weaponEvents:[]},150);
 assert.equal(buffer.sample(150).projectiles.length,1);assert.equal(buffer.sample(150).projectiles[0].pos[0],30);assert.equal(buffer.sample(5000).projectiles[0].pos[0],30);
});
test('weapon effects replay once and a short-lived projectile can still flash and impact between snapshots',()=>{
 const {api}=setup(),tracker=api.createWeaponTracker(),played=[];
 const p={simTime:1.1,projectiles:[],weaponEvents:[weaponEvent(1,'flash',1),weaponEvent(2,'hit',1.02),weaponEvent(3,'trace',1.02)]};
 tracker.consume(p,e=>played.push(e.kind));tracker.consume(p,e=>played.push(e.kind));assert.deepEqual(played,['flash','hit','trace']);
 tracker.consume({simTime:5,weaponEvents:[weaponEvent(4,'explode',1)]},e=>played.push(e.kind));assert.equal(played.length,3);
});
test('large projectile snapshots are chunked under channel limit and reassembled across host/client',()=>{
 const s=setup();let current={...pose(),simTime:1,projectiles:Array.from({length:150},(_,i)=>shot(i+1)),weaponEvents:Array.from({length:100},(_,i)=>weaponEvent(i+1))};let url;
 const encoded=s.api.encodePacket(current);assert(encoded.length>1);assert(encoded.every(c=>JSON.stringify(c).length<8192));
 const host=s.api.createHost({getPose:()=>current,onUrl:u=>url=u});s.flush();const client=s.api.createClient(new URL(url).hash.slice(8));s.flush();
 assert.equal(client.sample(s.now()).projectiles.length,150);assert.equal(client.sample(s.now()).weaponEvents.length,100);
 current={...current,paused:true};host.send(s.now(),true);s.flush();assert.equal(client.sample(s.now()).paused,true);host.destroy();client.destroy();
});
test('chunk assembler ignores incomplete, invalid and old groups without emitting partial scenes',()=>{
 const {api}=setup(),assembler=api.createAssembler(),packet={...pose(10),simTime:1,projectiles:Array.from({length:80},(_,i)=>shot(i+1))},chunks=api.encodePacket(packet);
 assert.equal(assembler.push({...chunks[0],total:9999},0),null);assert.equal(assembler.push(chunks[0],0),null);
 let result;for(const chunk of chunks.slice(1).reverse())result=assembler.push(chunk,10)||result;assert.equal(result.projectiles.length,80);assert.equal(assembler.push(chunks[0],20),null);
});
function view(q=[0,0,0,1],fov=60,aspect=1){return {q,fov,aspect};}
test('multiple viewers receive the scene and report independent sights with TTL and disconnect cleanup',()=>{
 const s=setup();let url;const host=s.api.createHost({getPose:()=>pose(),onUrl:u=>url=u});s.flush();const room=new URL(url).hash.slice(8);
 const a=s.api.createClient(room),b=s.api.createClient(room);s.flush();assert.equal(host.clientCount,2);assert.notEqual(a.gunId,b.gunId);
 assert(a.sendView(view(),s.now()));assert(b.sendView(view([0,1,0,0]),s.now()));s.flush();assert.equal(host.getViews(s.now()).length,2);
 assert.equal(host.getViews(s.now())[1].q[1],1);assert.equal(b.sample(s.now()).pos[0],0);
 s.tick(500);a.sendView(view(),s.now());s.flush();s.tick(700);
 assert.equal(host.clientCount,2);assert.equal(host.getViews(s.now()).length,1);assert.equal(host.getViews(s.now())[0].id,a.gunId);
 a.destroy();s.flush();assert.equal(host.clientCount,1);assert.equal(host.getViews(s.now()).length,0);
 assert(b.sendView(view(),s.now()));s.flush();assert.equal(host.getViews(s.now()).length,1);
 b.destroy();s.flush();assert.equal(host.clientCount,0);host.destroy();
});
test('view input rejects invalid quaternions and throttles redundant updates',()=>{
 const s=setup();assert(!s.api.validView(view([0,0,0,0])));assert(!s.api.validView(view(undefined,NaN)));assert(!s.api.validView(view(undefined,60,0)));
 let url;const host=s.api.createHost({getPose:()=>pose(),onUrl:u=>url=u});s.flush();const c=s.api.createClient(new URL(url).hash.slice(8));s.flush();
 assert(c.sendView(view(),0));assert.equal(c.sendView(view(),0),false);s.flush();s.tick(50);assert(c.sendView(view(),50));c.destroy();host.destroy();
});
test('aim selection honors portrait/landscape FOV, roll, rear view, dead targets and terrain occlusion',()=>{
 const {api}=setup(),origin=[0,0,0],target=(id,pos,hp=3)=>({id,pos,hp});
 const center=target(1,[0,0,-100]),side=target(2,[80,0,-100]),rear=target(3,[0,0,100]);
 assert.equal(api.selectViewTarget(view(),origin,[center,rear]).id,1);
 assert.equal(api.selectViewTarget(view(undefined,60,.5),origin,[side]),null);
 assert.equal(api.selectViewTarget(view(undefined,60,2),origin,[side]).id,2);
 assert.equal(api.selectViewTarget(view([0,1,0,0]),origin,[center,rear]).id,3);
 const high=target(4,[0,80,-100]);assert.equal(api.selectViewTarget(view(undefined,60,2),origin,[high]),null);
 assert.equal(api.selectViewTarget(view([0,0,Math.SQRT1_2,Math.SQRT1_2],60,2),origin,[high]).id,4);
 assert.equal(api.selectViewTarget(view(),origin,[center],()=>false),null);
 assert.equal(api.selectViewTarget(view(),origin,[target(5,[0,0,-100],0)]),null);
});
test('smoke proximity zones validate bounds and remain synchronized when paused',()=>{
 const {api}=setup(),p={...pose(1),simTime:1,smokeZones:[{pos:[1,2,3],radius:20}]};assert(api.validPose(p));assert(!api.validPose({...p,smokeZones:[{pos:[1,2,3],radius:NaN}]}));
 assert(!api.validPose({...p,smokeZones:Array.from({length:65},()=>({pos:[0,0,0],radius:20}))}));
 const buffer=api.createBuffer();buffer.push(p,0);buffer.push({...p,seq:2,paused:true,smokeZones:[{pos:[10,20,30],radius:25}]},100);assert.equal(buffer.sample(100).smokeZones[0].pos[0],10);
});
test('gun switch starts OFF and sends explicit ON/OFF immediately, independently per client',()=>{
 const s=setup();let url;const host=s.api.createHost({getPose:()=>pose(),onUrl:u=>url=u});s.flush();const room=new URL(url).hash.slice(8),a=s.api.createClient(room),b=s.api.createClient(room);s.flush();
 a.sendView(view(),0);b.sendView(view(),0);s.flush();assert(host.getViews(0).every(v=>v.firing===false));
 assert(a.sendView({...view(),firing:true},0,true));s.flush();assert.equal(host.getViews(0).filter(v=>v.firing).length,1);assert.equal(host.getViews(0).find(v=>v.id===a.gunId).firing,true);
 assert(a.sendView({...view(),firing:false},0,true));s.flush();assert.equal(host.getViews(0).filter(v=>v.firing).length,0);assert.equal(host.getViews(0).length,2);
 assert.equal(s.api.validView({...view(),firing:'on'}),false);a.destroy();b.destroy();host.destroy();
});
