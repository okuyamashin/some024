const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../brigantine.html'),'utf8');
const begin=html.indexOf('function isFireKey('),end=html.indexOf("$('introSkip').addEventListener",begin);
assert(begin>=0&&end>begin);
let fired=0,paused=0;const listeners={};
const scope={fire:()=>fired++,togglePause:()=>paused++,addEventListener:(type,handler,options)=>{assert.equal(options.capture,true);listeners[type]=handler}};
vm.runInNewContext(html.slice(begin,end),scope);
function event(target,code='Space',key=' ',repeat=false){return{code,key,repeat,target:{id:target,tagName:'BUTTON'},preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true}}}
for(const target of ['restart','again','pause','introSkip','fire']){
 const down=event(target);listeners.keydown(down);assert(down.prevented&&down.stopped,'block native button activation on keydown');
 const up=event(target);listeners.keyup(up);assert(up.prevented&&up.stopped,'block native button activation on keyup');
}
assert.equal(fired,5);assert.equal(paused,0,'Space does not toggle pause');
listeners.keydown(event('restart','Space',' ',true));assert.equal(fired,5,'holding Space does not fire repeatedly');
listeners.keydown(event('restart','',' '));assert.equal(fired,6,'key fallback works when code is absent');
listeners.keydown(event('pause','KeyP','p'));assert.equal(paused,1);
const enter=event('restart','Enter','Enter');listeners.keydown(enter);assert(!enter.prevented,'Enter remains available for button activation');
console.log('PASS: Space keydown/keyup captured for every game button, repeat guard, key fallback and P/Enter');
