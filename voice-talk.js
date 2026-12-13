'use strict';
// 音声会話の実験用：APIを使わない、キーワードで返事を選ぶ会話エンジン。
// 音声認識の結果は句読点や表記ゆれが多いので、正規化してから部分一致で判定する。
(function(root){
 // カタカナ→ひらがな、全角英数→半角、空白・記号を除去、小文字化。
 function normalize(text){
  return String(text||'')
   .replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60))
   .replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0))
   .toLowerCase()
   .replace(/[\s、。,.!?！？「」『』（）()・…ー〜~]/g,'');
 }

 // 話題ごとのキーワードと返事。{name} はプレイヤーの名前（未登録なら「旅の人」）。
 // ask を持つ返事は、次の「はい／いいえ」をその話題の続きとして受ける。
 const TOPICS=[
  {id:'greet',words:['こんにちは','今日は','こんばんは','今晩は','おはよう','やあ','はじめまして','初めまして','どうも','よろしく'],
   replies:['おう、{name}。こんな時化の日に港へ来るとは物好きだな。','よく来たな、{name}。まあ座れ、潮の匂いでも嗅いでいけ。','ああ、{name}か。今日も海は荒れとるぞ。']},
  {id:'enemy',words:['てき','敵','あかはた','赤旗','赤い旗','ふね','船','せんかん','戦艦','かいぞく','海賊','あいて','相手'],
   replies:[{text:'赤旗の船か。あいつは5秒から9秒おきに撃ってくる。腕は悪くない。勝ち方を聞きたいか？',ask:'tactics'},
    {text:'沖に赤旗が出たら気をつけろ。すれ違いざまに撃ち合いになる。コツを教えてやろうか？',ask:'tactics'}]},
  {id:'tactics',words:['こつ','かちかた','勝ち方','勝つ','かつ','戦い方','たたかいかた','どうすれば','おしえて','教えて','あどばいす','ひけつ','秘訣'],
   replies:['いいか、引きつけて撃て。84メートルまで待てば弾はほとんど逸れん。','射程に入ってすぐ撃つ奴は素人だ。装填に18秒かかる、一番いい距離を逃すぞ。','波で船は揺れる。だが近けりゃ関係ない。怖くても待つんだ。']},
  {id:'cannon',words:['たいほう','大砲','砲','たま','弾','だんがん','弾丸','そうてん','装填','撃つ','うつ','しゃげき','射撃'],
   replies:['片舷の砲は2門、0.55秒ずらして火を噴く。狙いは砲手が勝手に合わせてくれる。','撃ったらその舷は18秒の装填だ。焦るなよ。']},
  {id:'weather',words:['てんき','天気','かぜ','風','なみ','波','しけ','時化','あらし','嵐','あめ','雨','うみ','海'],
   replies:['見ての通りの時化だ。波が高いと船の揺れで弾がばらつく。','風は西から。こういう日は遠くから撃っても当たらんよ。','海はいつだって機嫌が悪い。そのつもりでいろ。']},
  {id:'self',words:['あなたは','だれ','誰','なまえは','名前は','おじいさん','じいさん','爺さん','おやじ','親父','なにもの','何者'],
   replies:[{text:'わしか？ この港で40年、砲手をやっとった老いぼれだ。お前さんの名前は？',ask:'name'},
    {text:'昔は青旗の船で砲を撃っとった。今は酒を飲むのが仕事だ。で、お前さんは誰だい？',ask:'name'}]},
  {id:'thanks',words:['ありがとう','有難う','たすかった','助かった','かんしゃ','感謝','さんきゅー'],
   replies:['礼には及ばん。生きて帰ってこい。','おう。沈むなよ、{name}。']},
  {id:'bye',words:['さようなら','さよなら','またね','じゃあね','いってきます','行ってきます','いってくる','行ってくる','しゅつこう','出航','ではまた'],
   replies:['行ってこい、{name}。引きつけて撃つんだぞ。','達者でな。帰ったら一杯おごれよ。'],end:true},
  {id:'drink',words:['さけ','酒','らむ','のみもの','飲み物','いっぱい','一杯','びーる'],
   replies:['ラムならあるぞ。だが出航前は一杯だけにしとけ。','酒の話か。気が合うな、{name}。']},
 ];
 for(const t of TOPICS)t.words=t.words.map(normalize);
 const YES=['はい','うん','ええ','そう','おねがい','お願い','たのむ','頼む','きかせて','聞かせて','おしえて','教えて','いいよ','もちろん','ぜひ'];
 const NO=['いいえ','いや','いらない','要らない','けっこう','結構','だいじょうぶ','大丈夫','やめとく','べつに','別に','ううん'];
 const FALLBACK=['ん？ 潮風で耳が遠くてな。もう一度言ってくれ。','何の話だ？ 敵の船のことなら教えてやれるぞ。','よくわからんな。天気か、砲か、敵の話でもするか？','ふむ……。まあ、そういう日もある。'];

 // 「私は○○です」「○○と申します」「名前は○○」から名前を取り出す（元の表記のまま）。
 function extractName(raw){
  const t=String(raw||'').replace(/[\s、。,.!?！？]/g,'');
  const m=t.match(/(?:私|わたし|僕|ぼく|俺|おれ|自分)(?:の名前)?は(.{1,10}?)(?:です|だ|といいます|と言います|ですよ)$/)
   ||t.match(/^(.{1,10}?)(?:と申します|といいます|と言います|って呼んで|と呼んで)/)
   ||t.match(/名前は(.{1,10}?)(?:です|だ)?$/);
  return m?m[1]:null;
 }

 function createVoiceTalk({random=Math.random,defaultName='旅の人'}={}){
  let name=null,pending=null,ended=false;
  const used={};
  const fill=s=>s.replace(/\{name\}/g,name||defaultName);
  // 同じ話題では前回と違う返事を選び、繰り返しを避ける。
  function pick(topic){
   const list=topic.replies;let i=Math.floor(random()*list.length)%list.length;
   if(list.length>1&&used[topic.id]===i)i=(i+1)%list.length;
   used[topic.id]=i;const r=list[i];return typeof r==='string'?{text:r}:r;
  }
  function answer(intent,r,extra={}){pending=r.ask||null;return {intent,text:fill(r.text),...extra};}
  function hear(raw){
   const n=normalize(raw);
   if(!n)return {intent:'empty',text:'',ignored:true};
   ended=false;
   const found=extractName(raw);
   if(found){name=found;pending=null;return answer('name',{text:'{name}か、いい名前だ。覚えておこう。'},{name});}
   if(pending==='name'&&n.length<=8&&!TOPICS.some(t=>t.words.some(w=>n.includes(w)))){
    name=String(raw).replace(/[\s、。,.!?！？]/g,'').replace(/(です|だよ|だ)$/,'');pending=null;
    return answer('name',{text:'{name}か。覚えたぞ。'},{name});
   }
   if(pending==='tactics'&&YES.some(w=>n.startsWith(w)||n===w))return answer('tactics',pick(TOPICS.find(t=>t.id==='tactics')));
   if(pending&&NO.some(w=>n.startsWith(w)))return answer('no',{text:'そうか。まあ、困ったらいつでも聞きに来い。'});
   // 最も長いキーワードが一致した話題を選ぶ（「ほう」より「たいほう」を優先）。
   let best=null,len=0;
   for(const t of TOPICS)for(const w of t.words)if(n.includes(w)&&w.length>len){best=t;len=w.length;}
   if(best){const r=answer(best.id,pick(best));if(best.end){ended=true;r.end=true;}return r;}
   return answer('unknown',{text:FALLBACK[Math.floor(random()*FALLBACK.length)%FALLBACK.length]});
  }
  return {hear,get name(){return name;},get pending(){return pending;},get ended(){return ended;},
   reset(){name=null;pending=null;ended=false;for(const k in used)delete used[k];}};
 }

 root.createVoiceTalk=createVoiceTalk;
 root.voiceTalkNormalize=normalize;
 root.voiceTalkExtractName=extractName;
})(typeof window!=='undefined'?window:globalThis);
