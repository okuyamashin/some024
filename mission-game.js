'use strict';
// 惑星にロボットを投下し、敵を見つけてスペックを調べて帰るミッションの進行。
// 画面・音声とは切り離し、各セクターで何が起きるかと撤退の成否だけを決める。
(function(root){
 const ENEMIES=[
  {id:'drone',  name:'Scout Drone', plural:'Scout Drones', size:'small',  armor:'light armor',     weapon:'a pulse laser',     speed:'fast',      max:6},
  {id:'crawler',name:'Crawler',     plural:'Crawlers',     size:'medium', armor:'heavy armor',     weapon:'an acid sprayer',   speed:'slow',      max:5},
  {id:'stalker',name:'Stalker',     plural:'Stalkers',     size:'medium', armor:'medium armor',    weapon:'twin cannons',      speed:'fast',      max:4},
  {id:'walker', name:'Siege Walker',plural:'Siege Walkers',size:'large',  armor:'heavy armor',     weapon:'a plasma mortar',   speed:'slow',      max:3},
  {id:'titan',  name:'Titan',       plural:'Titans',       size:'huge',   armor:'very heavy armor',weapon:'a swarm launcher',  speed:'very slow', max:2},
 ];
 const NUMBER=['zero','one','two','three','four','five','six'];

 // 読み上げ用のスペック説明。
 function describe(enemy,count){
  const who=count===1?'One '+enemy.name:NUMBER[count][0].toUpperCase()+NUMBER[count].slice(1)+' '+enemy.plural;
  return who+'. Size: '+enemy.size+'. '+enemy.armor[0].toUpperCase()+enemy.armor.slice(1)+'. Armed with '+enemy.weapon+'. Speed: '+enemy.speed+'.';
 }

 // 応戦中の撤退成功率。数が多いほど、敵が速いほど逃げにくい。
 function retreatChance(enemy,count){
  const speed={fast:.18,slow:0,'very slow':-.05}[enemy.speed]||0;
  return Math.max(.3,Math.min(.92,.95-.08*count-speed));
 }

 function createMission({random=Math.random,sectors=5}={}){
  let sector=0,state='ready';           // ready → exploring → complete / lost
  const scanned=[];
  const pickInt=(lo,hi)=>lo+Math.floor(random()*(hi-lo+1));

  // 次のセクターへ進む。奥へ行くほど先に見つかりやすい。
  function advance(){
   if(state==='complete'||state==='lost')throw new Error('mission is over');
   if(state==='engaged')throw new Error('engaged: retreat is the only option');
   if(sector>=sectors){state='complete';return {type:'end',sector};}
   sector++;state='exploring';
   const ambush=.15+.08*(sector-1),spot=.6;
   const roll=random();
   if(roll<.15&&sector>1)return {type:'clear',sector};
   const enemy=ENEMIES[pickInt(0,ENEMIES.length-1)];
   const count=pickInt(1,enemy.max);
   scanned.push({enemy,count,sector});
   const type=random()<ambush/(ambush+spot)?'ambush':'spotted';
   if(type==='ambush')state='engaged';
   return {type,sector,enemy,count,text:describe(enemy,count)};
  }
  // 撤退。見つかっていなければ必ず成功、応戦中は確率で失敗して通信が切れる。
  function retreat(){
   if(state!=='engaged'){state='complete';return {ok:true};}
   const last=scanned[scanned.length-1];
   const chance=retreatChance(last.enemy,last.count);
   const ok=random()<chance;
   state=ok?'complete':'lost';
   return {ok,chance};
  }
  return {advance,retreat,
   get sector(){return sector;},get sectors(){return sectors;},get state(){return state;},
   get isLast(){return sector>=sectors;},
   get scanned(){return scanned.slice();}};
 }

 root.MISSION_ENEMIES=ENEMIES;
 root.createMission=createMission;
 root.describeEnemy=describe;
 root.retreatChance=retreatChance;
})(typeof window!=='undefined'?window:globalThis);
