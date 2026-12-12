const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

class Param {
 constructor(value = 0) { this.value = value; }
 setValueAtTime(value) { assert(Number.isFinite(value)); this.value = value; }
 setTargetAtTime(value) { this.setValueAtTime(value); }
 linearRampToValueAtTime(value) { this.setValueAtTime(value); this.peak = value; }
 exponentialRampToValueAtTime(value) { assert(value > 0); this.setValueAtTime(value); }
}
class Node {
 constructor(context) {
  this.context = context;
  for (const key of ['gain', 'pan', 'frequency', 'Q', 'threshold', 'knee', 'ratio', 'attack', 'release']) this[key] = new Param();
 }
 connect(target) { assert(target); }
 disconnect() { this.disconnected = true; }
 start() { this.started = true; this.context.sources.push(this); }
 stop() { this.stopped = true; }
 end() { this.onended?.(); }
}
class Context {
 constructor() { this.sampleRate = 8000; this.currentTime = 0; this.state = 'suspended'; this.sources = []; this.destination = {}; }
 createGain() { return new Node(this); }
 createDynamicsCompressor() { return new Node(this); }
 createBiquadFilter() { return new Node(this); }
 createBufferSource() { return new Node(this); }
 createStereoPanner() { return new Node(this); }
 createOscillator() { return new Node(this); }
 createBuffer(channels, length) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { getChannelData: i => data[i] }; }
 async resume() { this.state = 'running'; }
}
const saved = {};
const scope = {
 window: { AudioContext: Context },
 localStorage: { getItem: key => saved[key] || null, setItem: (key, value) => { saved[key] = value; } },
};
vm.createContext(scope);
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname, '../brigantine-audio.js'), 'utf8') + '\nthis.DuelAudio = DuelAudio;', scope);

(async () => {
 const audio = new scope.DuelAudio();
 audio.event('cannon'); // Events before the user's audio gesture are harmless.
 await audio.start();
 assert.equal(audio.ctx.sources.length, 2, 'one wind loop and one sea loop');
 await audio.start();
 assert.equal(audio.ctx.sources.length, 2, 'repeated gestures must not duplicate ambience');
 for (const kind of ['cannon', 'flyby', 'impact', 'splash']) {
  const before = audio.voices.size;
  audio.event(kind, { pan: -0.7, distance: 90 });
  assert(audio.voices.size > before, `${kind} creates event audio`);
 }
 const before = audio.voices.size;
 audio.update(5, { heave: 3, roll: 0.2, sinking: true });
 assert(audio.voices.size > before, 'wave strikes and wood creaks');
 const near = audio.voice('cannon', 1, 1, 0, 0);
 const distant = audio.voice('cannon', 1, 1, 0, 70);
 assert.equal(distant.gain.gain.peak, near.gain.gain.peak / 2, 'distance attenuation');
 audio.setMuted(true);
 assert.equal(audio.master.gain.value, 0);
 const count = audio.voices.size;
 audio.event('impact');
 assert.equal(audio.voices.size, count, 'muted events do not allocate voices');
 audio.setMuted(false);
 audio.setLevel('master', 0);
 assert.equal(audio.master.gain.value, 0, 'zero master volume');
 audio.setLevel('master', 0.45);
 audio.setLevel('wind', 0.2);
 assert.equal(new scope.DuelAudio().levels.wind, 0.2, 'volume persistence');
 assert.equal(audio.channels.wind.gain.value, 0.2);
 const nodes = [...audio.voices].flatMap(v => v.sources);
 audio.reset();
 assert(nodes.every(node => node.stopped), 'restart stops transient sounds');
 for (const node of nodes) node.end();
 assert.equal(audio.voices.size, 2, 'only manually-created empty test voices remain');
 assert(nodes.every(node => node.disconnected), 'ended voices disconnect');
 assert.equal(audio.ctx.sources.filter(s => s.loop && !s.stopped).length, 2, 'ambience survives restart');
 console.log('PASS: ambience, all events, wave/wood, volume, mute, distance, persistence, cleanup and restart');
})().catch(error => { console.error(error); process.exitCode = 1; });
