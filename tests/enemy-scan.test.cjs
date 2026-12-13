const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../enemy-scan.js'),'utf8'),{window,Math});
const mission={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../mission-game.js'),'utf8'),{window:mission});
test('every mission enemy has a wireframe and an image file',()=>{
 for(const e of mission.MISSION_ENEMIES){
  assert(window.ENEMY_WIREFRAMES[e.id],'wireframe for '+e.id);
  assert(fs.existsSync(path.join(__dirname,'../assets/enemies/'+e.id+'.jpg')),'image for '+e.id);
 }
});
test('wireframes are finite, fit in a unit sphere and have enough lines to read',()=>{
 for(const [id,m] of Object.entries(window.ENEMY_WIREFRAMES)){
  assert(m.segs.length>=40,id+' has '+m.segs.length+' lines');
  for(const s of m.segs)for(const p of s)for(const v of p){assert(Number.isFinite(v));assert(Math.abs(v)<=1.0001);}
  assert(m.floor<0&&m.floor>=-1,id+' floor');
 }
});
