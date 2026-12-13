const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../mission-game.js'),'utf8'),{window});
const seq=a=>{let i=0;return ()=>a[i++%a.length];};
test('five enemy types, each with a spoken spec line',()=>{
 assert.equal(window.MISSION_ENEMIES.length,5);
 assert.equal(window.describeEnemy(window.MISSION_ENEMIES[1],3),'Three Crawlers. Size: medium. Heavy armor. Armed with an acid sprayer. Speed: slow.');
 assert.match(window.describeEnemy(window.MISSION_ENEMIES[4],1),/^One Titan\./);
});
test('spotting first lets you advance; retreat always succeeds when unseen',()=>{
 // 1回目：敵を選ぶ(0)・数(0)・見つかるか(0.99=先に見つける)
 const m=window.createMission({random:seq([.5,0,0,.99])});
 const e=m.advance();assert.equal(e.type,'spotted');assert.equal(e.sector,1);assert.equal(e.count,1);
 assert.equal(m.state,'exploring');assert.equal(m.retreat().ok,true);assert.equal(m.state,'complete');
 assert.equal(m.scanned.length,1);
});
test('ambush forbids advancing; retreat can fail and lose the robot',()=>{
 const m=window.createMission({random:seq([.5,.99,.99,0,.99])});   // Titan、数2、見つかる、撤退の判定で失敗
 const e=m.advance();assert.equal(e.type,'ambush');assert.equal(m.state,'engaged');
 assert.throws(()=>m.advance(),/retreat/);
 const r=m.retreat();assert.equal(r.ok,false);assert.equal(m.state,'lost');
 assert.throws(()=>m.advance(),/over/);
});
test('ambush retreat succeeds when the roll is under the chance',()=>{
 const m=window.createMission({random:seq([.5,0,0,0,0])});
 m.advance();const r=m.retreat();assert.equal(r.ok,true);assert.equal(m.state,'complete');
});
test('more and faster enemies make retreat harder, within limits',()=>{
 const [drone,,, ,titan]=window.MISSION_ENEMIES;
 assert(window.retreatChance(drone,6)<window.retreatChance(drone,1));
 assert(window.retreatChance(drone,2)<window.retreatChance(titan,2));
 for(const en of window.MISSION_ENEMIES)for(let c=1;c<=en.max;c++){const p=window.retreatChance(en,c);assert(p>=.3&&p<=.92);}
});
test('clear sectors happen after the first, and the mission ends after the last sector',()=>{
 const m=window.createMission({random:seq([.5,0,0,.99, .1]),sectors:2});
 assert.equal(m.advance().type,'spotted');
 assert.equal(m.advance().type,'clear');assert.equal(m.isLast,true);
 assert.equal(m.advance().type,'end');assert.equal(m.state,'complete');
});
