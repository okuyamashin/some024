const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function load(){const window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../voice-talk.js'),'utf8'),{window});return window;}
const w=load();
test('normalize absorbs katakana, full-width and punctuation from speech recognition',()=>{
 assert.equal(w.voiceTalkNormalize('テキの　フネ、ですか？'),'てきのふねですか');
 assert.equal(w.voiceTalkNormalize('ＡＢＣ'),'abc');
});
test('topics are chosen by keyword, longest match wins',()=>{
 const t=w.createVoiceTalk({random:()=>0});
 assert.equal(t.hear('こんにちは').intent,'greet');
 assert.equal(t.hear('大砲の装填について').intent,'cannon');
 assert.equal(t.hear('天気はどう').intent,'weather');
 assert.equal(t.hear('むにゃむにゃ').intent,'unknown');
 assert.equal(t.hear('  ').ignored,true);
});
test('name is remembered from a sentence and used in later replies',()=>{
 const t=w.createVoiceTalk({random:()=>0});
 const r=t.hear('私は太郎です');assert.equal(r.intent,'name');assert.equal(t.name,'太郎');
 assert.match(t.hear('こんにちは').text,/太郎/);
});
test('a question is followed by a bare answer: name and yes/no',()=>{
 const t=w.createVoiceTalk({random:()=>0});
 assert.equal(t.hear('あなたは誰').intent,'self');assert.equal(t.pending,'name');
 assert.equal(t.hear('花子').intent,'name');assert.equal(t.name,'花子');
 t.hear('敵の船について');assert.equal(t.pending,'tactics');
 assert.equal(t.hear('はい').intent,'tactics');
 t.hear('赤旗の船');assert.equal(t.hear('いいえ').intent,'no');
});
test('the same topic does not repeat the previous line; goodbye ends the talk',()=>{
 const t=w.createVoiceTalk({random:()=>0});
 assert.notEqual(t.hear('天気').text,t.hear('天気').text);
 assert.equal(t.hear('さようなら').end,true);assert.equal(t.ended,true);
 t.reset();assert.equal(t.name,null);
});
