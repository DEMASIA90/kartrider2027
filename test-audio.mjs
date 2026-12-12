import assert from 'node:assert/strict';
import fs from 'node:fs';
import {KartAudio} from './public/audio.mjs';
// Deterministic graph / lifecycle regression test. Actual Web Audio is tested separately in Chromium.
class Param {constructor(v=0){this.value=v;} setValueAtTime(v){this.value=v;} linearRampToValueAtTime(v){this.value=v;} exponentialRampToValueAtTime(v){assert.ok(v>0);this.value=v;} setTargetAtTime(v){this.value=v;}}
class Node {constructor(){for(const name of ['gain','frequency','Q','threshold','knee','ratio','attack','release'])this[name]=new Param();} connect(n){return n;} disconnect(){} start(){} stop(){/* voices finish asynchronously in real Web Audio */}}
class Context {constructor(){this.state='suspended';this.currentTime=0;this.sampleRate=8000;this.destination=new Node();} createGain(){return new Node();} createOscillator(){return new Node();} createBiquadFilter(){return new Node();} createDynamicsCompressor(){return new Node();} createBufferSource(){return new Node();} createBuffer(n,len){const data=new Float32Array(len);return {getChannelData:()=>data};} async resume(){this.state='running';this.onstatechange?.();}}
const a=new KartAudio({Context});
assert.equal(a.enabled,true);assert.equal(a.ctx,undefined);assert.equal(a.effect('go'),false);
a.setHidden(false);assert.equal(a.ctx,undefined); // no autoplay before gesture
assert.equal(await a.unlock(),true);assert.ok(a.timer);assert.ok(a.ready());
a.setScene('race','city');a.drive({speed:35,boost:1,drift:true,finish:null},{gas:1});
assert.ok(a.engine.engineGain.gain.value>0);assert.ok(a.engine.wind.g.gain.value>0);assert.ok(a.engine.tire.g.gain.value>0);assert.ok(a.engine.boost.g.gain.value>0);
const fast=a.engine.cylinders[0].frequency.value;a.drive({speed:0,boost:0,drift:false,finish:null});assert.ok(a.engine.cylinders[0].frequency.value<fast);assert.equal(a.engine.boost.g.gain.value,0);assert.equal(a.engine.tire.g.gain.value,0);
for(const fx of ['count','go','boost','pickup','charge','missile','waterbomb','waterfly','banana','magnet','lightning','cloud','shield','splash','explode','wall','spin','jump','land','fall','respawn','warning','lap','final','finish','victory','noitem','instant','pad','startboost','block','burst','boom','bump','reset','ui']){a.ctx.currentTime+=1;a.voices.clear();assert.ok(a.effect(fx),fx);assert.ok(a.voices.size>0,fx);}
a.setFinal(true);assert.ok(a.final);a.setScene('results');assert.equal(a.final,false);assert.equal(a.engine.engineGain.gain.value,0);
a.setVolume('music',.2);assert.equal(a.musicBus.gain.value,.124);a.setVolume('sfx',0);assert.equal(a.effect('boost'),false);a.setVolume('sfx',.8);
a.setHidden(true);assert.equal(a.timer,null);assert.equal(a.master.gain.value,0);assert.equal(a.voices.size,0);a.setHidden(false);assert.ok(a.timer);
a.setEnabled(false);assert.equal(a.timer,null);assert.equal(a.master.gain.value,0);assert.equal(a.effect('count'),false);
const app=fs.readFileSync(new URL('./public/app.mjs',import.meta.url),'utf8'),html=fs.readFileSync(new URL('./public/index.html',import.meta.url),'utf8'),sw=fs.readFileSync(new URL('./public/sw.js',import.meta.url),'utf8');
assert.match(app,/audio\.mjs\?v=0\.15\.0/);assert.match(app,/pointerup','touchend','click','keydown/);assert.match(app,/tk-audio-enabled/);assert.match(app,/audio\.drive\(r/);assert.match(sw,/'audio\.mjs'/);
for(const id of ['menuSound','audioState','musicVolume','sfxVolume','musicVolumeValue','sfxVolumeValue','sound'])assert.match(html,new RegExp(`id="${id}"`));
console.log('Audio default on, gesture unlock, all 36 FX, speed/boost/drift loops, scene changes, mixer, visibility and cache integration: PASS');
