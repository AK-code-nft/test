/* Local sampled wind and animal sound effects; source-video clock is the
   authority for every cue. No network, music, microphone or original-audio
   routing is required to play these effects. */
(function(root){
  const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));
  function smooth(a,b,t){t=clamp((t-a)/Math.max(.0001,b-a));return t*t*(3-2*t)}
  const BLEAT_COUNT=8;
  function effectWind(t,c){
    let normal=0;
    if(c.snowOnset!==null&&t>=c.snowOnset){
      const age=t-c.snowOnset,front=clamp(c.front),rear=clamp(c.rear),grow=smooth(0,Math.max(1,c.ramp),age);
      normal=(.12*front+.10*rear+.78*rear*grow)*smooth(0,.35,age);
    }
    if(c.finalOn&&t>=c.finalStart){
      const age=t-c.finalStart,sweep=(c.finalSweep??Math.min(1.35,c.finalDuration*.30));
      // The gust masks the change, then recedes under the bleeping flock.
      const rise=smooth(0,Math.max(.06,sweep*.87),age),fade=1-smooth(sweep+.06,Math.max(sweep+.061,Math.min(c.finalDuration,sweep+1.9)),age);
      const blast=rise*(.27+.73*fade);
      normal=Math.max(normal*(1-smooth(0,sweep,age)),blast);
    }
    return clamp(normal)*clamp(c.windVolume)
  }
  function makeBleats(c){
    if(!c.finalOn||!c.layout?.length)return [];
    const sweep=(c.finalSweep??Math.min(1.35,c.finalDuration*.30)),rest=Math.max(.001,c.finalDuration-sweep),begin=c.finalStart+sweep,end=c.finalStart+c.finalDuration;
    const main={id:'big',time:begin+rest*.045,variant:0,rate:.96,pan:0,weight:1.12,end};
    return [main,...c.layout.map((p,i)=>{
      // One and only one call per small toy, timed to its arrival in the image.
      const t=begin+rest*(p.cue??(p.spawn+(p.duration||0)*.29));
      // The voices differ in source performance, not merely pitch; several
      // foreground calls are emphasized so the group retains a recognisable
      // series of bleats rather than a continuous wall of noise.
      const accent=i%4===0||i===c.layout.length-1;
      return {id:'small-'+i,time:t,variant:1+((i*5+2)%(BLEAT_COUNT-1)),rate:.94+((i*37)%19)/130,pan:clamp((p.x-.5)*2.1,-.82,.82),weight:(accent?1:.50)+((i*17)%7)/30,end}
    })].sort((a,b)=>a.time-b.time)
  }
  class SoundEngine{
    constructor(fetcher=path=>fetch(path)){
      this.fetcher=fetcher;this.buffers=null;this.loading=null;this.context=null;this.active=false;this.voices=new Set();this.fired=new Set();this.events=[];this.key='';this.lastTime=null;
    }
    async load(context){
      if(this.buffers)return true;
      if(!this.loading){
        this.loading=Promise.all(['wind.ogg',...Array.from({length:BLEAT_COUNT},(_,i)=>'baa'+(i+1)+'.ogg')].map(async name=>{
          const response=await this.fetcher(name);if(!response.ok)throw Error('Missing audio '+name);
          return context.decodeAudioData(await response.arrayBuffer())
        })).then(([wind,...bleats])=>{if(!wind.duration||bleats.some(b=>!b.duration))throw Error('Empty sound');this.buffers={wind,bleats};return true})
        .catch(()=>{this.loading=null;return false})
      }
      return this.loading
    }
    start(context,destination){
      this.stop();if(!this.buffers)return false;
      this.context=context;this.destination=destination;
      this.windGain=context.createGain();this.windGain.gain.value=0;
      this.sheepGain=context.createGain();this.sheepGain.gain.value=0;
      this.leadGain=context.createGain();this.leadGain.gain.value=0;
      this.bus=context.createDynamicsCompressor();this.bus.threshold.value=-12;this.bus.knee.value=15;this.bus.ratio.value=3.5;this.bus.attack.value=.005;this.bus.release.value=.13;
      this.output=context.createGain();this.output.gain.value=.86;
      this.windGain.connect(this.bus);this.sheepGain.connect(this.bus);this.leadGain.connect(this.bus);this.bus.connect(this.output);this.output.connect(destination);
      this.active=true;return true
    }
    stopVoice(v){try{v.source.stop()}catch{}try{v.source.disconnect();v.gain.disconnect();v.pan?.disconnect()}catch{}this.voices.delete(v)}
    resetClock(){
      if(this.wind){try{this.wind.stop();this.wind.disconnect()}catch{}this.wind=null}
      for(const v of [...this.voices])this.stopVoice(v);
      this.fired.clear();this.lastTime=null
    }
    stop(){
      this.resetClock();this.active=false;this.key='';this.events=[];
      for(const n of [this.windGain,this.sheepGain,this.leadGain,this.bus,this.output])try{n?.disconnect()}catch{}
      this.windGain=this.sheepGain=this.leadGain=this.bus=this.output=null
    }
    startWind(time){
      if(this.wind||!this.active)return;
      const source=this.context.createBufferSource();source.buffer=this.buffers.wind;source.loop=true;source.connect(this.windGain);
      source.start(0,Math.max(0,time)%source.buffer.duration);this.wind=source
    }
    voice(event,time,c){
      if(c.sheepVolume<=0)return;
      const context=this.context,buffer=this.buffers.bleats[event.variant];
      // Preserve the actual animal's vowel and vibrato. Avoid the formerly
      // squeaky 3.8x speed-up for late calls: a short ending uses a soft tail
      // fade and at most a modest increase in speaking rate.
      const available=Math.max(.12,event.end-event.time-.025);
      const rate=clamp(Math.max(event.rate,Math.min(1.28,buffer.duration/available)),.88,1.28);
      const offset=Math.max(0,time-event.time)*rate,remaining=Math.min((buffer.duration-offset)/rate,event.end-time);
      if(remaining<=.025||offset>=buffer.duration)return;
      const source=context.createBufferSource(),gain=context.createGain(),pan=context.createStereoPanner?context.createStereoPanner():null;
      source.buffer=buffer;source.playbackRate.value=rate;
      const now=context.currentTime,amp=event.weight*(event.id==='big'?.92:.74);
      gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(amp,now+Math.min(.018,remaining*.25));
      gain.gain.setValueAtTime(amp,now+Math.max(Math.min(.018,remaining*.25),remaining-.095));
      gain.gain.linearRampToValueAtTime(0,now+remaining);
      const isLead=event.id==='big',bus=isLead?this.leadGain:this.sheepGain;
      source.connect(gain);if(pan){pan.pan.value=event.pan;gain.connect(pan);pan.connect(bus)}else gain.connect(bus);
      const v={source,gain,pan,isLead};this.voices.add(v);
      source.onended=()=>{try{source.disconnect();gain.disconnect();pan?.disconnect()}catch{}this.voices.delete(v)};
      try{source.start(now,offset,remaining*rate)}catch{this.stopVoice(v)}
    }
    update(t,c){
      if(!this.active||!this.buffers||!Number.isFinite(t))return;
      const key=c.finalOn?c.finalStart+'|'+c.finalDuration+'|'+c.layout.length:'off';
      const jumped=this.lastTime!==null&&(t<this.lastTime-.06||t-this.lastTime>.55);
      if(jumped||key!==this.key||(c.finalOn&&this.layoutRef!==c.layout)){this.resetClock();this.key=key;this.layoutRef=c.layout;this.events=makeBleats(c)}
      if(!this.wind)this.startWind(t);
      const now=this.context.currentTime;
      for(const event of this.events){
        if(t+0.001<event.time||this.fired.has(event.id))continue;
        this.fired.add(event.id);this.voice(event,t,c)
      }
      // A flock of dozens should sound lively, not clip. Keep one cue per toy
      // while automatically sharing headroom among simultaneous voices.
      const active=[...this.voices],leadActive=active.some(v=>v.isLead),concurrent=active.filter(v=>!v.isLead).length;
      // Preserve the big sheep's distinct call, slightly duck the flock under
      // it, and reduce wind only while sheep actually call.
      const volume=clamp(c.sheepVolume);
      this.leadGain.gain.setTargetAtTime(volume,now,.035);
      this.sheepGain.gain.setTargetAtTime(volume*(leadActive?.70:1.05)/Math.sqrt(Math.max(1,concurrent*.48)),now,.055);
      this.windGain.gain.setTargetAtTime(effectWind(t,c)*.9*(volume>0&&active.length?.44:1),now,.09);
      this.lastTime=t
    }
  }
  root.SoundEngine=SoundEngine;if(typeof module!=='undefined')module.exports={SoundEngine,makeBleats,effectWind};
})(typeof globalThis!=='undefined'?globalThis:this);
