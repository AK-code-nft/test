/* A turbulent, gradual snow squall that fully conceals the source scene,
   then clears around a lively plush-sheep pile. Deterministic video-time animation. */
(function(root){
  const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n)),lerp=(a,b,t)=>a+(b-a)*t;
  function smooth(a,b,t){t=clamp((t-a)/(b-a));return t*t*(3-2*t)}
  function rng(seed){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}}
  const mod=(a,b)=>((a%b)+b)%b;
  class SheepEngine {
    constructor(size,sprite,makeCanvas=()=>document.createElement('canvas')){
      this.size=size;this.sprite=sprite;this.costumeSeed=Math.random();
      const make=(w,h=w)=>{const c=makeCanvas();c.width=w;c.height=h;return c};
      const r=rng(9134);
      this.plate=make(384);const g=this.plate.getContext('2d');
      // An OPAQUE snowy whiteout field with subtle depth, no original pixels.
      const sky=g.createLinearGradient(0,0,180,384);
      sky.addColorStop(0,'#c7d7e3');sky.addColorStop(.42,'#e3ecf2');sky.addColorStop(.73,'#f3f6f7');sky.addColorStop(1,'#d7e2eb');
      g.fillStyle=sky;g.fillRect(0,0,384,384);
      for(let i=0;i<45;i++){
        const x=r()*460-38,y=r()*420-18,rx=35+r()*108,ry=12+r()*41;
        g.save();g.translate(x,y);g.rotate(.26);g.scale(rx,ry);
        const grad=g.createRadialGradient(0,0,0,0,0,1);
        grad.addColorStop(0,i%3===0?'rgba(147,171,192,.16)':'rgba(255,255,255,.55)');
        grad.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=grad;g.fillRect(-1,-1,2,2);g.restore()
      }
      // A low snowdrift under the toys gives the falling toys a place to land.
      const bank=g.createLinearGradient(0,270,0,384);bank.addColorStop(0,'#f9fbfc');bank.addColorStop(.42,'#eaf0f4');bank.addColorStop(1,'#b7c9d7');
      g.fillStyle=bank;g.beginPath();g.moveTo(0,307);g.bezierCurveTo(70,278,117,322,198,298);g.bezierCurveTo(270,271,330,310,384,286);g.lineTo(384,384);g.lineTo(0,384);g.closePath();g.fill();
      // Fine snow grain texture in the whiteout; the slight tone variation keeps
      // the result from reading as a flat blank webpage.
      for(let i=0;i<2900;i++){
        const x=r()*384,y=r()*384,s=.3+r()*1.5;
        g.fillStyle=i%4===0?'rgba(133,160,181,.10)':'rgba(255,255,255,.29)';g.fillRect(x,y,s,s)
      }
      this.shadow=make(96,36);const sc=this.shadow.getContext('2d');sc.save();sc.scale(1,36/96);const sh=sc.createRadialGradient(48,48,1,48,48,48);sh.addColorStop(0,'rgba(44,55,67,.37)');sh.addColorStop(.42,'rgba(55,69,85,.22)');sh.addColorStop(1,'rgba(55,69,85,0)');sc.fillStyle=sh;sc.fillRect(0,0,96,96);sc.restore();
      this.powder=make(128);const p=this.powder.getContext('2d');
      for(let i=0;i<23;i++){
        const a=r()*Math.PI*2,d=Math.sqrt(r())*28,x=64+Math.cos(a)*d,y=64+Math.sin(a)*d,s=19+r()*20;
        const grad=p.createRadialGradient(x,y,0,x,y,s);grad.addColorStop(0,'rgba(255,255,255,.93)');grad.addColorStop(.4,'rgba(244,249,255,.79)');grad.addColorStop(.76,'rgba(218,234,248,.24)');grad.addColorStop(1,'rgba(215,232,248,0)');
        p.fillStyle=grad;p.fillRect(x-s,y-s,s*2,s*2)
      }
      const makeFlake=(warm,sharp)=>{const c=make(72,40),h=c.getContext('2d');h.save();h.translate(36,20);h.scale(1,.54);const gr=h.createRadialGradient(0,0,0,0,0,34);
        gr.addColorStop(0,warm?'rgba(255,255,255,.98)':'rgba(131,158,181,.66)');gr.addColorStop(sharp?.25:.45,warm?'rgba(247,252,255,.83)':'rgba(157,181,201,.40)');gr.addColorStop(1,warm?'rgba(255,255,255,0)':'rgba(176,197,213,0)');h.fillStyle=gr;h.fillRect(-36,-36,72,72);h.restore();return c};
      this.whiteFlake=makeFlake(true,true);this.greyFlake=makeFlake(false,false);
      this.flakes=Array.from({length:470},()=>({x:r(),y:r(),vx:.55+r()*1.75,vy:.055+r()*.46,w:.002+r()*.020,depth:r(),phase:r()*6.28,grey:r()<.25}));
      // Two smoothly interpolated, wrapping turbulence fields. The low-resolution
      // alpha mask is enlarged with hardware interpolation; there is no hard
      // leading edge and no per-frame readback of source pixels.
      this.maskSize=112;this.mask=make(this.maskSize);this.maskCtx=this.mask.getContext('2d');
      this.maskImage=this.maskCtx.createImageData(this.maskSize,this.maskSize);
      this.coverLayer=make(384);this.coverCtx=this.coverLayer.getContext('2d');
      this.noiseFields=[{n:9,values:Float32Array.from({length:81},()=>r()*2-1)},
                        {n:23,values:Float32Array.from({length:529},()=>r()*2-1)}];
      this.clouds=Array.from({length:23},()=>({x:r(),y:r(),phase:r()*6.28,scale:.32+r()*.48,speed:.5+r()*.7,opacity:.2+r()*.22}));
      this.layouts=new Map();this.poseTracks=new WeakMap();
    }
    reset(){}
    newCostumeSeed(){this.costumeSeed=Math.random()}
    ready(){const usable=s=>!!(s&&(s.naturalWidth||s.width)>0&&s.complete!==false);return usable(this.sprite)&&(!this.altSprite||usable(this.altSprite))}
    costumeIndex(count,seconds=5){
      const items=this.choreography(count,seconds).items;
      // Exactly one caped guest per clip, chosen once. Prefer a near/middle
      // lane with a full passage across the aperture during the final scene.
      const passing=items.filter(p=>p.type!=='drop'&&p.cue>=.08&&p.cue<=.72&&p.exit<=.985);
      const near=passing.filter(p=>p.lane!==0);
      const fallback=items.filter(p=>p.type!=='drop'&&p.cue<=.65);
      const candidates=near.length?near:passing.length?passing:fallback.length?fallback:items;
      return candidates[Math.min(candidates.length-1,Math.floor(this.costumeSeed*candidates.length))].i;
    }
    // The transition lasts about 1.35 seconds with the default five-second
    // ending, leaving time for the sheep. Short endings scale proportionally.
    static sweepSeconds(seconds){return Math.min(1.35,Math.max(.05,seconds||5)*.30)}
    timing(u,seconds){const dur=Math.max(.05,seconds||5),age=clamp(u)*dur;const sweep=SheepEngine.sweepSeconds(dur);return {age,sweep,t:clamp(age/sweep),reveal:clamp((age-sweep)/Math.max(.001,dur-sweep))}}
    coverage(u,seconds){return this.timing(u,seconds).t>=1}
    noise(field,x,y){
      const n=field.n,v=field.values;const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
      const a=fx*fx*(3-2*fx),b=fy*fy*(3-2*fy),x0=mod(ix,n),y0=mod(iy,n),x1=(x0+1)%n,y1=(y0+1)%n;
      return lerp(lerp(v[y0*n+x0],v[y0*n+x1],a),lerp(v[y1*n+x0],v[y1*n+x1],a),b)
    }
    curtain(ctx,t,age){
      const N=this.size;
      if(t>=1){ctx.drawImage(this.plate,0,0,N,N);return}
      if(t<=0)return;
      // The optically dense snow front rolls across the entire frame; the
      // moving noise creates billowing pockets instead of a white wipe or
      // stretched halo around the face. The original remains fully visible
      // outside those pockets, until the squall has enveloped everything.
      const m=this.maskSize,d=this.maskImage.data,front=-.54+2.18*smooth(0,1,t),fade=smooth(0,.14,t);
      for(let y=0;y<m;y++)for(let x=0;x<m;x++){
        const xx=x/(m-1),yy=y/(m-1),wind=age*2.7;
        const large=this.noise(this.noiseFields[0],xx*3-wind,yy*4+age*.7);
        const small=this.noise(this.noiseFields[1],xx*9-wind*2.7,yy*12+age*1.5);
        const q=front-xx-.24*(yy-.5)+.28*large+.11*small;
        const a=lerp(smooth(-.32,.32,q)*fade,1,smooth(.83,1,t));
        const i=(y*m+x)*4;d[i]=255;d[i+1]=255;d[i+2]=255;d[i+3]=Math.round(255*a);
      }
      this.maskCtx.putImageData(this.maskImage,0,0);
      const g=this.coverCtx;g.clearRect(0,0,384,384);g.drawImage(this.plate,0,0);
      g.globalCompositeOperation='destination-in';g.drawImage(this.mask,0,0,384,384);g.globalCompositeOperation='source-over';
      ctx.drawImage(this.coverLayer,0,0,N,N);
    }
    airbornePowder(ctx,age,t,reveal,foreground){
      // Flying powder and overlapping gusts continue over the whiteout. Their
      // contrast slowly falls once the scene is fully covered, so the first
      // sheep becomes apparent through the moving storm, not a cut.
      const N=this.size,build=smooth(0,.48,t),clear=1-smooth(.015,.68,reveal);
      const amp=build*clear*(foreground?.65:.86);if(amp<.005)return;
      ctx.save();
      for(let i=foreground?12:0;i<(foreground?this.clouds.length:12);i++){
        const p=this.clouds[i],x=mod(p.x+age*p.speed*.78,1.8)-.4,
          y=mod(p.y+age*.13+.11*Math.sin(p.phase+age*2),1.4)-.2,w=N*p.scale;
        ctx.globalAlpha=amp*p.opacity;ctx.save();ctx.translate(x*N,y*N);
        ctx.rotate(.17+.16*Math.sin(p.phase+age));ctx.drawImage(this.powder,-w*.68,-w*.24,w*1.36,w*.48);ctx.restore()
      }
      ctx.restore()
    }
    weather(ctx,age,t,reveal,foreground){
      const N=this.size;
      // The leading gust is strongest for a fraction of a second. It remains
      // visibly snowy after the whiteout, without obscuring the plush toys.
      const blast=smooth(0,.67,t)*(1-smooth(.015,.68,reveal));
      const strength=(foreground?.19+.81*blast:.48+.52*blast)*smooth(0,.13,t);
      const clock=age*(foreground?1.1:1),travel=clock*1.1+.26*(1-Math.exp(-clock/.20));
      const end=foreground?135:this.flakes.length;
      ctx.save();
      for(let i=foreground?0:135;i<end;i++){
        const f=this.flakes[i];
        const x=mod(f.x+f.vx*travel+.035*Math.sin(clock*2.7+f.phase),1.25)-.125;
        const y=mod(f.y+f.vy*clock+.027*Math.sin(clock*1.6+f.phase),1.18)-.09;
        const w=N*(f.w*(foreground?1.8:1))*(1+blast*1.5+f.depth*.6),h=Math.max(1,w*(.28+f.depth*.30));
        const sprite=f.grey&&t>=.60?this.greyFlake:this.whiteFlake;
        ctx.globalAlpha=clamp(strength*(.25+.75*f.depth)*(f.grey?.55:1));
        ctx.save();ctx.translate(x*N,y*N);ctx.rotate(.20+f.vy*.24);ctx.drawImage(sprite,-w*.5,-h*.5,w,h);ctx.restore();
      }
      ctx.restore()
    }
    choreography(count,seconds=5){
      count=Math.round(clamp(count,8,42));
      const dur=Math.max(.05,seconds||5),key=count+'|'+Math.round(dur*1000);
      if(!this.layouts.has(key)){
        const Physics=root.FlockPhysics||(typeof require!=='undefined'?require('./flock-physics.js'):null);
        const sim=new Physics(count,dur-SheepEngine.sweepSeconds(dur));
        this.layouts.set(key,sim);
        // Avoid retaining simulations for every slider position.
        while(this.layouts.size>4)this.layouts.delete(this.layouts.keys().next().value);
      }
      return this.layouts.get(key);
    }
    layout(count,seconds=5){return this.choreography(count,seconds).items}
    // Pose transitions are computed from the exact simulation clock once.
    // Avoid a discontinuous frame change at every step, takeoff, or landing.
    makeTrack(raw,dt){
      const spans=[];
      for(let k=0;k<raw.length;k++){
        const id=raw[k];if(id<0)continue;
        const last=spans[spans.length-1];
        if(last&&last.id===id)last.end=k;
        else spans.push({id,start:k,end:k});
      }
      // A sub-frame collision impulse must not force a one-frame pose flash.
      for(let i=1;i<spans.length-1;){
        if((spans[i].end-spans[i].start+1)*dt<.045){
          spans[i-1].end=spans[i].end;spans.splice(i,1);
          if(spans[i-1].id===spans[i].id){spans[i-1].end=spans[i].end;spans.splice(i,1)}
        }else i++;
      }
      const transitions=[];
      for(let i=1;i<spans.length;i++){
        const a=spans[i-1],b=spans[i],boundary=(a.end+b.start)*.5;
        const lo=Math.max((a.start+a.end)*.5,boundary-.085/dt),
          hi=Math.min((b.start+b.end)*.5,boundary+.085/dt);
        transitions.push({a:a.id,b:b.id,lo,hi});
      }
      return {first:spans[0]?.id??8,transitions};
    }
    sampleTrack(track,t){
      const ts=track.transitions;let lo=0,hi=ts.length;
      while(lo<hi){const m=(lo+hi)>>1;if(ts[m].hi<t)lo=m+1;else hi=m}
      if(lo===ts.length)return {a:ts.length?ts[ts.length-1].b:track.first,b:null,q:0};
      const z=ts[lo];
      if(t<=z.lo)return {a:z.a,b:null,q:0};
      return {a:z.a,b:z.b,q:smooth(z.lo,Math.max(z.lo+.00001,z.hi),t)};
    }
    buildPoseTracks(sim){
      if(this.poseTracks.has(sim))return this.poseTracks.get(sim);
      const tracks=[];
      for(const p of sim.items){
        const raw=new Int8Array(sim.steps+1).fill(-1);
        for(let k=0;k<=sim.steps;k++){
          const i=k*sim.stride+p.i*8,F=sim.frames;
          if(!Number.isFinite(F[i]))continue;
          raw[k]=this.smallPose({altitude:F[i+2],sy:1-F[i+4],gait:F[i+5],vz:F[i+6],landed:F[i+7]>.5});
        }
        tracks.push(this.makeTrack(raw,sim.dt));
      }
      this.poseTracks.set(sim,tracks);return tracks;
    }
    leadTrack(sim){
      if(sim.leadPoseTrack)return sim.leadPoseTrack;
      const raw=new Int8Array(sim.steps+1);
      for(let k=0;k<=sim.steps;k++){
        const u=k/sim.steps,sec=k*sim.dt;
        // The large foreground lamb no longer snaps from a frontal stance
        // to a profile run. It turns first and faces the viewer again at rest.
        raw[k]=u<.57?[0,2,0,2][Math.floor(sec*1.65)%4]:
          u<.635?2:u<.68?8:u<.89?[3,8,5,8][Math.floor(sec*7)%4]:
          u<.94?8:2;
      }
      return sim.leadPoseTrack=this.makeTrack(raw,sim.dt);
    }
    motionFrame(pose){
      const data=root.LambMotion||(typeof require!=='undefined'?require('./lamb-motion.js'):null);
      if(!data)return null;
      const {a,b,q}=typeof pose==='number'?{a:pose,b:null,q:0}:pose;
      let index=a;
      if(b!==null&&a!==b){
        const key=Math.min(a,b)+'-'+Math.max(a,b),seq=data.pairs[key];
        if(seq)index=seq[Math.round((a<b?q:1-q)*(seq.length-1))];
        else index=q<.5?a:b;
      }
      return {index,data};
    }
    lamb(ctx,x,ground,altitude,w,angle,flip,pose,opacity=1,scaleY=1,special=false){
      if(opacity<=0||w<=0)return;
      const alt=special&&this.altSprite,N=this.size;
      const motion=this.motionFrame(pose);
      if(!motion)return;
      const {index,data}=motion,cell=data.cell,scale=w*N/390/data.unit,ww=cell*scale,hh=cell*scale,base=data.base*scale;
      const px=x*N,gy=ground*N,foot=gy-altitude*N;
      const shade=w*N*(.84+clamp(altitude,0,.4)*.50);
      ctx.save();ctx.globalAlpha=clamp(opacity)*lerp(.60,.17,clamp(altitude/.43));
      ctx.drawImage(this.shadow,px-shade*.5,gy-6,shade,Math.max(4,w*N*.19));ctx.restore();
      ctx.save();ctx.globalAlpha=clamp(opacity);ctx.translate(px,foot-base*.51*scaleY);
      ctx.rotate(angle);ctx.scale((flip?-1:1)*(1+(1-scaleY)*.18),scaleY);
      ctx.drawImage(alt||this.sprite,index%data.cols*cell,Math.floor(index/data.cols)*cell,cell,cell,-ww*.5,-base*.49,ww,hh);ctx.restore();
    }
    smallPose(z){
      if(z.altitude>.028){
        if(z.vz>.16)return 6;
        if(z.vz<-.6&&z.altitude<.15)return 8;
        return 7;
      }
      if(z.landed&&z.sy<.96)return 8;
      // Use the anatomically adjacent neutral stride between the two
      // extended poses, rather than flashing the compact airborne photo.
      return [3,8,5,8][Math.floor(z.gait*1.25)%4];
    }
    meadow(ctx,reveal){
      // The meadow appears only after the snow curtain has fully concealed
      // the original video. A short dissolve through the blowing powder keeps
      // the earlier video background entirely unchanged.
      if(!this.scene||!(this.scene.naturalWidth||this.scene.width))return;
      ctx.save();ctx.globalAlpha=smooth(0,.27,reveal);ctx.drawImage(this.scene,0,0,this.size,this.size);ctx.restore()
    }
    draw(target,u,count,seconds=5){
      if(!this.ready()||u<=0)return;
      const N=this.size,{age,t,reveal,sweep}=this.timing(u,seconds);
      this.curtain(target,t,age);if(t>=1)this.meadow(target,reveal);
      this.airbornePowder(target,age,t,reveal,false);this.weather(target,age,t,reveal,false);
      // A living lamb emerges through the squall. Three natural standing
      // poses supply independent head/ear movement; the rest of the troupe
      // runs, jumps and lands using different whole-body photographic poses.
      if(t>=1){
        const sim=this.choreography(count,seconds),{poses}=sim.snapshot(reveal);
        const poseTracks=this.buildPoseTracks(sim),poseTime=reveal*sim.steps;
        const guest=this.costumeIndex(count,seconds);
        const sec=Math.max(0,age-sweep);
        const q=clamp(reveal/.20),visible=smooth(0,.65,q),settling=smooth(0,.9,q);
        const walk=smooth(.66,.93,reveal),leadWalking=reveal>.66&&reveal<.93;
        const leadX=lerp(.48,.73,walk)+.009*Math.sin(sec*2.7),leadGround=.845,
          leadPose=this.sampleTrack(this.leadTrack(sim),poseTime),
          leadStride=smooth(.63,.70,reveal)*(1-smooth(.88,.96,reveal)),
          leadAltitude=lerp(.002*Math.sin(sec*3.7),.009*Math.abs(Math.sin(sec*19)),leadStride);
        let leadDrawn=false;
        const lead=()=>{if(leadDrawn)return;leadDrawn=true;
          this.lamb(target,leadX,leadGround,Math.max(0,leadAltitude),lerp(.365,.455,settling),.018*Math.sin(sec*4),false,leadPose,visible,1+.009*Math.sin(sec*4.8));
        };
        for(const z of poses){
          if(z.ground>=leadGround)lead();
          if(z.landed&&z.sy<.94){
            const puff=z.p.w*N*.90,alpha=clamp((1-z.sy)*2.1,0,.38);
            target.save();target.globalAlpha=alpha;target.drawImage(this.powder,z.x*N-puff*.62,z.ground*N-puff*.24,puff*1.24,puff*.46);target.restore();
          }
          this.lamb(target,z.x,z.ground,z.altitude,z.p.w,z.a,z.p.flip,this.sampleTrack(poseTracks[z.p.i],poseTime),1,z.sy,z.p.i===guest);
        }
        lead();
      }
      this.airbornePowder(target,age,t,reveal,true);this.weather(target,age,t,reveal,true)
    }
  }
  root.SheepEngine=SheepEngine;if(typeof module!=='undefined')module.exports=SheepEngine;
})(typeof globalThis!=='undefined'?globalThis:this);
