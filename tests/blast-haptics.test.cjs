const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function setup(supported=true,accepted=true){let now=0;const statuses=[],blasts=[],calls=[],listeners={},page={hidden:false,addEventListener:(k,f)=>listeners[k]=f},window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../blast-haptics.js'),'utf8'),{window});const h=window.createBlastHaptics({device:supported?{vibrate:v=>{calls.push(v);return accepted;}}:{},page,clock:()=>now,onStatus:s=>statuses.push(s),onBlast:b=>blasts.push(b)});return {h,calls,statuses,blasts,page,listeners,at:t=>now=t};}
const event=(id,kind='explode',distance=0,at=1)=>({id,kind,pos:[distance,0,0],at,scale:1});
const pose=(events,extra={})=>({simTime:1,paused:false,weaponEvents:events,deaths:[],...extra});
test('nearby explosion vibrates after user activation, distant blast and firing do not',()=>{
 const s=setup();assert.equal(s.h.process(pose([event(1)]),[0,0,0]),false);s.h.activate();
 s.h.process(pose([event(2,'flash'),event(3,'hit'),event(4,'trace'),event(5,'explode',500)]),[0,0,0]);assert.equal(s.calls.length,0);
 assert(s.h.process(pose([event(6,'explode',20)]),[0,0,0]));assert(s.calls[0]>=10&&s.calls[0]<=55);
});
test('closer explosion produces a longer pulse, events deduplicate and cooldown prevents continuous vibration',()=>{
 const s=setup();s.h.activate();s.h.process(pose([event(1,'explode',60)]),[0,0,0]);const far=s.calls[0];
 s.at(100);s.h.process(pose([event(2)]),[0,0,0]);assert.equal(s.calls.length,1);
 s.at(400);s.h.process(pose([event(2)]),[0,0,0]);assert.equal(s.calls.length,1);
 s.h.process(pose([event(3)]),[0,0,0]);assert(s.calls[1]>far);
});
test('pause, stale link and hidden page suppress events and never replay them on resume',()=>{
 const s=setup();s.h.activate();const p=pose([event(1)],{paused:true});s.h.process(p,[0,0,0]);p.paused=false;s.h.process(p,[0,0,0]);assert.equal(s.calls.length,0);
 const stale=pose([event(2)]);s.h.process(stale,[0,0,0],false);s.h.process(stale,[0,0,0],true);assert.equal(s.calls.length,0);
 s.page.hidden=true;s.h.process(pose([event(3)]),[0,0,0]);s.page.hidden=false;s.h.process(pose([event(3)]),[0,0,0]);assert.equal(s.calls.length,0);
});
test('death and flak events vibrate; old and repeated events do not',()=>{
 const s=setup();s.h.activate();s.h.process(pose([],{deaths:[event(1,'chain')]}),[0,0,0]);assert.equal(s.calls.length,1);
 s.at(400);s.h.process(pose([event(1,'flak',10)]),[0,0,0]);assert.equal(s.calls.length,2);
 s.at(800);s.h.process(pose([event(2,'explode',0,0)]),[0,0,0]);assert.equal(s.calls.length,2);
});
test('off and hidden transitions cancel an active vibration; unsupported browser remains functional',()=>{
 const s=setup();s.h.activate();s.h.process(pose([event(1)]),[0,0,0]);s.h.setEnabled(false);assert.equal(s.calls.at(-1),0);
 s.at(400);s.h.process(pose([event(2)]),[0,0,0]);assert.equal(s.calls.length,2);
 const u=setup(false);u.h.activate();assert.equal(u.h.process(pose([event(1)]),[0,0,0]),false);assert.equal(u.h.supported,false);
 s.h.setEnabled(true);s.h.test();s.page.hidden=true;s.listeners.visibilitychange();assert.equal(s.calls.at(-1),0);
});

test('diagnostic test lasts 200ms and distinguishes browser rejection from a sent request',()=>{
 const s=setup();assert(s.h.test());assert.equal(s.calls[0],200);assert(s.statuses.at(-1).includes('送信：200ms'));assert(s.statuses.at(-1).includes('端末設定に依存'));
 const denied=setup(true,false);assert.equal(denied.h.test(),false);assert(denied.statuses.at(-1).includes('拒否'));
});
test('distance diagnostic reports a remote blast even when it is outside vibration range',()=>{
 const s=setup();s.h.activate();s.h.process(pose([event(1,'explode',300)]),[0,0,0]);assert.equal(s.calls.length,0);assert.equal(s.blasts[0].distance,300);assert.equal(s.blasts[0].radius,80);
});
test('distant explosion reacts later when the client approaches its remaining smoke',()=>{
 const s=setup();s.h.activate();const p=pose([event(1,'explode',300)],{smokeZones:[{pos:[300,0,0],radius:20}]});
 s.h.process(p,[0,0,0]);assert.equal(s.calls.length,0);
 s.at(1000);p.simTime=3;p.weaponEvents=[];s.h.process(p,[270,0,0]);assert.equal(s.calls.length,1);assert(s.calls[0]>=25&&s.calls[0]<=65);assert.equal(s.blasts.at(-1).kind,'smoke');
 s.at(1200);s.h.process(p,[280,0,0]);assert.equal(s.calls.length,1);
 s.at(1800);s.h.process(p,[280,0,0]);assert.equal(s.calls.length,2);
 s.at(2600);p.smokeZones=[];s.h.process(p,[300,0,0]);assert.equal(s.calls.length,2);
});
test('smoke cannot vibrate while paused, stale, hidden or disabled',()=>{
 const s=setup();s.h.activate();const p=pose([],{paused:true,smokeZones:[{pos:[0,0,0],radius:20}]});
 s.h.process(p,[0,0,0]);assert.equal(s.calls.length,0);p.paused=false;
 s.h.process(p,[0,0,0],false);assert.equal(s.calls.length,0);s.page.hidden=true;s.h.process(p,[0,0,0]);assert.equal(s.calls.length,0);s.page.hidden=false;
 s.h.setEnabled(false);s.h.process(p,[0,0,0]);assert.equal(s.calls.length,0);
});
