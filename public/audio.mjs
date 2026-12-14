// TURBO KART v0.9 — original procedural arcade soundtrack and Web Audio mixer.
// No external audio assets, network requests or third-party audio libraries.
const clamp = (v, lo=0, hi=1) => Math.min(hi,Math.max(lo,v));
const midi = n => 440 * 2 ** ((n-69)/12);
const themes = {
  menu:    {bpm:110, key:0,  roots:[48,45,41,43,48,45,41,43], minor:[0,1,0,0,0,1,0,0], lead:'triangle'},
  village: {bpm:144, key:2,  roots:[48,43,45,41,48,43,41,43], minor:[0,0,1,0,0,0,0,0], lead:'triangle'},
  desert:  {bpm:150, key:-2, roots:[45,46,43,45,45,46,43,40], minor:[1,0,1,1,1,0,1,0], lead:'sawtooth'},
  snow: {bpm:154,key:5,roots:[43,45,41,48,43,41,45,43],minor:[0,1,0,0,0,0,1,0],lead:"triangle"},
  ice:     {bpm:142, key:5,  roots:[45,41,48,43,45,41,48,43], minor:[1,0,0,0,1,0,0,0], lead:'sine'},
  city:    {bpm:158, key:0,  roots:[45,45,41,43,45,48,41,40], minor:[1,1,0,0,1,0,0,0], lead:'square'},
  coast:   {bpm:148, key:4,  roots:[48,45,41,43,48,45,41,43], minor:[0,1,0,0,0,1,0,0], lead:'triangle'},
  home:   {bpm:158, key:0,  roots:[45,45,41,43,45,48,41,40], minor:[1,1,0,0,1,0,0,0], lead:'square'},
  gangbyeon: {bpm:150, key:4,  roots:[48,45,41,43,48,45,41,43], minor:[0,1,0,0,0,1,0,0], lead:'triangle'},
  bongcheon: {bpm:144, key:2,  roots:[48,43,45,41,48,43,41,43], minor:[0,0,1,0,0,0,0,0], lead:'triangle'},
  dsr:       {bpm:146, key:5,  roots:[45,41,48,43,45,41,48,43], minor:[1,0,0,0,1,0,0,0], lead:'sine'},
  results: {bpm:108, key:2,  roots:[48,41,43,48,45,41,43,48], minor:[0,0,0,0,1,0,0,0], lead:'sine'},
};
// Each row is a composed one-bar melodic phrase. -1 = rest; intervals are relative to the bar chord.
const phrases = [
 [12,-1,16,19,-1,16,14,-1,12,-1,7,-1,9,12,-1,14],
 [16,-1,19,-1,21,19,16,-1,14,-1,12,14,-1,7,9,-1],
 [12,14,16,-1,19,-1,21,19,16,-1,14,-1,12,9,7,-1],
 [14,-1,16,14,12,-1,7,-1,9,12,14,-1,19,-1,16,-1],
 [19,-1,16,-1,12,14,16,-1,21,-1,19,16,14,-1,12,-1],
 [12,-1,9,12,16,-1,19,-1,21,19,16,-1,14,12,9,-1],
 [16,19,21,-1,19,16,14,-1,12,-1,14,16,19,-1,21,-1],
 [19,-1,16,14,12,-1,9,-1,7,9,12,-1,14,-1,7,-1],
];
export class KartAudio {
  constructor({enabled=true,music=.52,sfx=.8,onChange=()=>{},Context=globalThis.AudioContext||globalThis.webkitAudioContext}={}) {
    this.enabled=enabled; this.music=clamp(music); this.sfx=clamp(sfx); this.onChange=onChange; this.Context=Context;
    this.scene='menu'; this.map='home'; this.final=false; this.hidden=false; this.step=0; this.next=0; this.voices=new Set(); this.lastFx=new Map(); this.engine=null; this.warned=false; this.started=false; this.everUnlocked=false;
  }
  async unlock() {
    if (!this.enabled || this.hidden || !this.Context) return false;
    try {
      if (!this.ctx) this.init();
      if (this.ctx.state!=='running') await this.ctx.resume();
      this.started=this.ctx.state==='running';
      if(this.started){this.everUnlocked=true;this.mix(); this.startTimer();}
      this.onChange(); return this.started;
    } catch(e) {console.warn('Kart audio unavailable:',e); this.onChange();return false;}
  }
  init() {
    const c=this.ctx=new this.Context();
    this.master=c.createGain(); this.musicBus=c.createGain();this.fxBus=c.createGain();this.driveBus=c.createGain();
    const compressor=c.createDynamicsCompressor(); compressor.threshold.value=-14;compressor.knee.value=18;compressor.ratio.value=4;compressor.attack.value=.004;compressor.release.value=.16;
    this.master.gain.value=0;this.musicBus.connect(this.master);this.fxBus.connect(this.master);this.driveBus.connect(this.fxBus);this.master.connect(compressor).connect(c.destination);
    this.musicBus.gain.value=this.music*.62;this.fxBus.gain.value=this.sfx*.8;
    this.noise=c.createBuffer(1,c.sampleRate*2,c.sampleRate);const data=this.noise.getChannelData(0);let seed=21812;
    for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;data[i]=seed/2147483648-1;}
    const engineFilter=c.createBiquadFilter();engineFilter.type='lowpass';engineFilter.frequency.value=350;engineFilter.Q.value=.9;
    const engineGain=c.createGain();engineGain.gain.value=0;engineFilter.connect(engineGain).connect(this.driveBus);
    const cylinders=['sawtooth','triangle','square'].map((type,i)=>{const osc=c.createOscillator(),g=c.createGain();osc.type=type;osc.frequency.value=[34,68,102][i];g.gain.value=[.31,.32,.045][i];osc.connect(g).connect(engineFilter);osc.start();return osc;});
    const noiseLoop=(type,freq,Q)=>{const src=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();src.buffer=this.noise;src.loop=true;f.type=type;f.frequency.value=freq;f.Q.value=Q;g.gain.value=0;src.connect(f).connect(g).connect(this.driveBus);src.start();return {src,f,g};};
    this.engine={cylinders,engineFilter,engineGain,wind:noiseLoop('highpass',800,.5),tire:noiseLoop('bandpass',1700,2.3),boost:noiseLoop('bandpass',620,.65)};
    this.musicGroup=c.createGain();this.musicGroup.connect(this.musicBus);
    c.onstatechange=()=>{this.started=c.state==='running';if(this.started&&this.enabled&&!this.hidden){this.mix();this.startTimer();}else this.stopTimer();this.onChange();};
  }
  target(param,v,tc=.04) {if(this.ctx)param.setTargetAtTime(v,this.ctx.currentTime,tc);}
  mix() {if(!this.ctx)return;this.target(this.master.gain,this.enabled&&!this.hidden?.83:0);this.target(this.musicBus.gain,this.music*.62);this.target(this.fxBus.gain,this.sfx*.8);}
  setEnabled(v) {this.enabled=!!v;this.mix();if(!v){this.stopTimer();this.silenceDrive();this.clearMusic();this.stopEffects();}else this.unlock();this.onChange();}
  setVolume(kind,v) {if(kind==='music'||kind==='sfx')this[kind]=clamp(Number(v)||0);this.mix();this.onChange();}
  setHidden(v) {this.hidden=!!v;this.mix();if(v){this.stopTimer();this.silenceDrive();this.clearMusic();this.stopEffects();}else if(this.enabled&&this.everUnlocked)this.unlock();}
  ready() {return !!(this.ctx&&this.ctx.state==='running'&&this.enabled&&!this.hidden);}
  setScene(scene,map=this.map) {
    if(scene===this.scene&&map===this.map)return;
    this.scene=scene;this.map=map;this.final=false;this.warned=false;this.lastFx.clear();this.clearMusic();if(scene!=='race')this.silenceDrive();if(scene==='menu'||scene==='lobby')this.stopEffects();
  }
  setFinal(v) {if(this.final!==!!v){this.final=!!v;/* tempo changes at the next scheduled subdivision */}}
  startTimer() {if(this.timer||!this.ready())return;this.next=this.ctx.currentTime+.035;this.timer=setInterval(()=>this.schedule(),60);this.schedule();}
  stopTimer() {if(this.timer){clearInterval(this.timer);this.timer=null;} }
  clearMusic() {this.step=0;if(!this.ctx)return;const old=this.musicGroup; if(old){this.target(old.gain,0,.018);setTimeout(()=>{try{old.disconnect()}catch{}},180);}this.musicGroup=this.ctx.createGain();this.musicGroup.connect(this.musicBus);this.next=this.ctx.currentTime+.035;}
  stopEffects(){for(const src of this.voices){try{src.stop()}catch{}}this.voices.clear();}
  // One-shot voices are enveloped and disposed when ended. Bus choice isolates music and SFX.
  voice(src,gain,bus,t,dur,vol,attack=.006,release=.06,cleanup=()=>{}) {
    if(!this.ctx)return; const g=gain||this.ctx.createGain();const end=t+Math.max(.025,dur);const peak=Math.max(.0002,vol);
    g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(peak,t+Math.min(attack,dur*.3));g.gain.setValueAtTime(peak,Math.max(t+Math.min(attack,dur*.3),end-Math.min(release,dur*.6)));g.gain.exponentialRampToValueAtTime(.0001,end);
    g.connect(bus);if(!gain)src.connect(g);const isFx=bus===this.fxBus;if(isFx)this.voices.add(src);src.onended=()=>{this.voices.delete(src);try{src.disconnect();g.disconnect();cleanup()}catch{}};src.start(t);src.stop(end+.008);
  }
  tone(f0,f1,dur,vol,type='sine',t=this.ctx.currentTime,bus=this.fxBus,cut=0) {
    const c=this.ctx,o=c.createOscillator(),g=c.createGain();o.type=type;o.frequency.setValueAtTime(Math.max(15,f0),t);if(f1!==f0)o.frequency.exponentialRampToValueAtTime(Math.max(15,f1),t+dur*.83);
    let filter;if(cut){filter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.value=cut;o.connect(filter).connect(g);}else o.connect(g);
    this.voice(o,g,bus,t,dur,vol,.006,.06,()=>filter?.disconnect());
  }
  hiss(freq,endFreq,dur,vol,type='bandpass',t=this.ctx.currentTime,bus=this.fxBus,Q=.85) {
    const c=this.ctx,src=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();src.buffer=this.noise;src.loop=true;f.type=type;f.Q.value=Q;f.frequency.setValueAtTime(freq,t);f.frequency.exponentialRampToValueAtTime(endFreq,t+dur*.9);src.connect(f).connect(g);this.voice(src,g,bus,t,dur,vol,.006,.06,()=>f.disconnect());
  }
  schedule() {
    if(!this.ready())return;const c=this.ctx; if(this.next<c.currentTime-.1)this.next=c.currentTime+.035;
    const theme=themes[this.scene==='race'?this.map:this.scene==='results'?'results':'menu']||themes.village;
    const bpm=theme.bpm*(this.final&&this.scene==='race'?1.105:1), dt=60/bpm/4, bus=this.musicGroup;
    for(let guard=0;this.next<c.currentTime+.22&&guard<8;guard++){
      const n=this.step++%128,bar=Math.floor(n/16),i=n%16,t=this.next,root=theme.roots[bar]+theme.key,third=theme.minor[bar]?3:4;
      this.next+=dt;
      if(this.music<.001)continue;
      const racing=this.scene==='race';const lead=phrases[(bar+(this.map==='desert'?2:this.map==='ice'?4:0))%8][i];
      if(i%4===0){this.tone(135,44,.16,racing?.22:.14,'sine',t,bus);}
      if(i===4||i===12){this.hiss(2100,1000,.105,.095,'bandpass',t,bus);this.tone(185,95,.09,.075,'triangle',t,bus);}
      if(i%2===0||racing&&(i===7||i===15)){this.hiss(i%4===2?7600:5600,4300,i%4===2?.075:.035,.055,'highpass',t,bus);}
      if(i%2===0){const bass=root-12+(i===6||i===14?7:i===10?12:0);this.tone(midi(bass),midi(bass),dt*1.55,.15,'triangle',t,bus,650);}
      if(i===2||i===10){for(const interval of [0,third,7,12])this.tone(midi(root+interval),midi(root+interval),dt*2.6,.027,'triangle',t,bus);}
      if(lead>=0){const note=root+12+(theme.minor[bar]&&lead%12===4?lead-1:lead);this.tone(midi(note),midi(note),dt*1.5,.059,theme.lead,t,bus,3100);this.tone(midi(note),midi(note),dt*.85,.024,'sine',t+dt*.72,bus);}
    }
  }
  silenceDrive(){if(!this.engine)return;for(const g of [this.engine.engineGain,this.engine.wind.g,this.engine.tire.g,this.engine.boost.g])this.target(g.gain,0,.045);}
  drive(r,{active=true,gas=0,warning=false,paused=false}={}) {
    if(!this.ready()||!active||paused||!r||r.finish!==null||r.fall>0){this.silenceDrive();this.warned=false;return;}
    const e=this.engine, speed=Math.abs(Number(r.speed)||0), sp=clamp(speed/52), gear=Math.min(4,Math.floor(speed/11));
    const rev=clamp((speed-gear*11)/11), base=36+gear*12+rev*28+gas*8+(r.boost?22:0), locked=r.trap||r.stun;
    e.cylinders.forEach((osc,i)=>this.target(osc.frequency,base*(i+1),.075));
    this.target(e.engineFilter.frequency,260+sp*900+gas*340,.075);
    this.target(e.engineGain.gain,locked?.035:.10+sp*.12+gas*.04,.08);
    this.target(e.wind.f.frequency,600+sp*1500,.1);this.target(e.wind.g.gain,sp*sp*.15,.1);
    this.target(e.tire.f.frequency,1200+sp*1550,.09);this.target(e.tire.g.gain,r.drift?(.055+sp*.20):0,.05);
    this.target(e.boost.f.frequency,500+sp*650,.08);this.target(e.boost.g.gain,r.boost?.20:r.magnet?.10:0,.055);
    if(warning&&!this.warned)this.effect('warning');this.warned=!!warning;
  }
  effect(type,volume=1) {
    if(!this.ready()||this.sfx<.001)return false;
    const key=type+(volume<.99?':nearby':':local'),t=this.ctx.currentTime, prev=this.lastFx.get(key)??-Infinity, cooldown=({wall:.24,bump:.18,boom:.2,burst:.16,ui:.045,warning:.7})[type]??.035;
    if(t-prev<cooldown)return false;this.lastFx.set(key,t);volume=clamp(volume,0,1);
    // Limit overlap in busy 8-player races, preserving local important cues.
    if(this.voices.size>96||(this.voices.size>48&&volume<.99))return false;
    const T=(a,b,d,v,w='sine',off=0)=>this.tone(a,b,d,v*volume,w,t+off), N=(a,b,d,v,w='bandpass',off=0,q=.85)=>this.hiss(a,b,d,v*volume,w,t+off,this.fxBus,q);
    const arp=(notes,v=.18,spacing=.085,kind='triangle')=>notes.forEach((n,i)=>T(midi(n),midi(n),.19,v,kind,i*spacing));
    switch(type){
      case 'ui': T(640,870,.065,.075,'sine');break;
      case 'count': T(660,660,.20,.36,'sine');T(1320,1320,.12,.08,'triangle');break;
      case 'go': arp([72,76,79,84],.25,.065);N(700,4800,.38,.14,'highpass');break;
      case 'boost': case 'instant': case 'pad': case 'startboost': T(100,520,.36,.27,'sawtooth');T(300,1250,.38,.14,'triangle');N(420,3700,.58,.34);break;
      case 'pickup': arp([76,79,83,88],.18,.057);break;
      case 'charge': arp([72,76,79,84,88],.19,.065);break;
      case 'missile': T(125,840,.27,.24,'sawtooth');N(750,4200,.32,.25,'bandpass');break;
      case 'waterbomb': case 'waterfly': T(740,220,.20,.24,'sine');T(940,420,.16,.15,'sine',.12);N(1900,700,.26,.18);break;
      case 'banana': T(510,210,.14,.24,'triangle');T(760,410,.13,.13,'sine',.10);break;
      case 'magnet': T(170,780,.35,.20,'triangle');T(420,220,.43,.12,'sine');break;
      case 'lightning': N(6800,230,.40,.36,'bandpass');T(92,35,.38,.30,'sawtooth');break;
      case 'cloud': N(1300,300,.55,.23,'lowpass');T(110,62,.27,.13,'triangle');break;
      case 'shield': case 'block': arp([67,74,79,86],.18,.064,'sine');N(1700,5200,.27,.13);break;
      case 'splash': case 'burst': N(2600,540,.30,.38);T(480,80,.22,.26,'sine');T(780,230,.14,.15,'sine',.10);break;
      case 'explode': case 'boom': N(2200,180,.52,.43,'lowpass');T(96,29,.47,.34,'sine');break;
      case 'wall': case 'bump': N(1500,260,.15,.31);T(120,40,.17,.27,'triangle');break;
      case 'spin': N(2400,850,.34,.28);T(440,190,.25,.15,'triangle');break;
      case 'jump': T(190,660,.22,.18,'triangle');N(600,2500,.23,.12);break;
      case 'land': T(100,45,.18,.25,'triangle');N(650,190,.12,.21);break;
      case 'fall': T(540,65,.60,.21,'triangle');N(1600,350,.43,.13);break;
      case 'respawn': case 'reset': arp([60,67,72],.18,.075);break;
      case 'warning': T(880,880,.12,.26,'triangle');T(1174,1174,.16,.22,'triangle',.17);break;
      case 'lap': arp([72,76,79],.20,.10);break;
      case 'final': arp([72,76,79,84,88],.24,.085);break;
      case 'finish': arp([72,76,79,84,79,84,88],.25,.095);break;
      case 'victory': arp([60,67,72,76,79,84,88,91],.24,.12);break;
      case 'noitem': T(160,100,.11,.19,'triangle');break;
      default: T(480,250,.16,.15,'triangle');
    }return true;
  }
}
