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
      this.layouts=new Map();
    }
    reset(){}
    newCostumeSeed(){this.costumeSeed=Math.random();this.layouts.clear()}
    ready(){const usable=s=>!!(s&&(s.naturalWidth||s.width)>0&&s.complete!==false);return usable(this.sprite)&&(!this.altSprite||usable(this.altSprite))}
    costumeIndex(count,seconds=5){
      const items=this.choreography(count,seconds).items;
      // Exactly one chain-accessory guest per clip, chosen once. Prefer a near/middle
      // lane with a full passage across the aperture during the final scene.
      const passing=items.filter(p=>p.type==='run'&&p.cue>=0&&p.cue<=.72&&p.exit!==null&&p.exit<=.985);
      const near=passing.filter(p=>p.lane!==0);
      const earlyNear=near.filter(p=>p.cue<=.52&&p.exit<=.89);
      const fallback=items.filter(p=>p.type==='run'&&p.cue<=.65);
      const runners=items.filter(p=>p.type==='run');
      const candidates=earlyNear.length?earlyNear:near.length?near:passing.length?passing:fallback.length?fallback:runners.length?runners:items;
      return candidates[Math.min(candidates.length-1,Math.floor(this.costumeSeed*candidates.length))].i;
    }
    // Only the guest takes a slightly slower pass in the near lane. The
    // continuous time warp adds up to 0.48 seconds, never a frozen pose.
    guestPose(sim,index,reveal){
      const p=sim.items[index];if(!p)return null;
      const span=Math.max(.15,(p.exit??Math.min(1,p.cue+.65))-p.cue);
      const delay=Math.min(.48/sim.seconds,span*.24)*(smooth(p.cue,p.cue+span*.85,reveal));
      const z=sim.at(p,Math.max(0,reveal-delay));
      if(!z||z.x<-.45||z.x>1.45)return null;
      return {...z,ground:Math.max(.90,z.ground),renderW:Math.max(.345,z.renderW||p.w)};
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
        const sim=new Physics(count,dur-SheepEngine.sweepSeconds(dur),Math.floor(this.costumeSeed*4294967295));
        this.layouts.set(key,sim);
        // Avoid retaining simulations for every slider position.
        while(this.layouts.size>4)this.layouts.delete(this.layouts.keys().next().value);
      }
      return this.layouts.get(key);
    }
    layout(count,seconds=5){return this.choreography(count,seconds).items}
    // Each toy keeps one photographic identity for its whole trip. Animate
    // continuous position, rotation and soft-body squash, not morphs between
    // unrelated AI drawings of the sheep.
    lamb(ctx,x,ground,altitude,w,angle,flip,action,phase,opacity=1,scaleY=1,special=false,variant=0){
      if(opacity<=0||w<=0)return;
      const data=root.PlushAtlas||(typeof require!=='undefined'?require('./lamb-plush.js'):null);
      if(!data)return;
      const N=this.size,hero=action==='idle'||action==='sitdown'||action==='sit';
      const useGuest=!!(special&&this.altSprite);
      const frame=data[useGuest?'guest':hero?'front':variant%3===0?'profile':'threeQuarter'];
      const q=clamp(phase),wave=2*Math.PI*phase;
      let r=angle,sy=scaleY,sx=1,lift=altitude;
      if(hero){
        r+=.022*Math.sin(wave);sy*=1+.017*Math.sin(wave);sx*=1-.008*Math.sin(wave);
      }else if(action==='run'){
        // A stuffed toy bounces on its short paws, tilting forward and
        // backward as a single soft mass. The gait is periodic, not a slideshow.
        const bounce=Math.pow(Math.sin(Math.PI*phase),2);
        lift+=w*.105*bounce;sy*=.96+.11*bounce;sx*=1.025-.04*bounce;
        r+=.10*Math.sin(wave)*(flip?-1:1);
      }else if(action==='land'){
        const impact=Math.sin(Math.PI*q);
        sy*=1-.19*impact;sx*=1+.10*impact;
      }else if(action==='roll'){
        r+=(flip?-1:1)*2*Math.PI*smooth(0,1,q);
        lift+=w*.04*Math.sin(Math.PI*q);
      }else if(action==='flop'){
        r+=(flip?-1:1)*1.48*smooth(0,.92,q);
        sy*=1-.08*smooth(.25,.8,q);
      }else if(action==='fall'){
        sy*=1.025;sx*=.99;
      }
      const ww=w*N*sx,hh=w*N*frame.h/frame.w*sy;
      const px=x*N,gy=ground*N,foot=gy-lift*N;
      // Rounded plush-toy contact envelope, so tumbling stays on the ground.
      const support=Math.hypot(Math.sin(r)*ww*.48,Math.cos(r)*hh*.5);
      const shade=w*N*(.84+clamp(lift,0,.4)*.50);
      ctx.save();ctx.globalAlpha=clamp(opacity)*lerp(.70,.11,clamp(lift/.43));
      ctx.drawImage(this.shadow,px-shade*.5,gy-Math.max(2,w*N*.045),shade,Math.max(4,w*N*.19));ctx.restore();
      ctx.save();ctx.globalAlpha=clamp(opacity);ctx.translate(px,foot-support);
      ctx.rotate(r);ctx.scale(flip?-1:1,1);
      ctx.drawImage(useGuest?this.altSprite:this.sprite,frame.x,frame.y,frame.w,frame.h,-ww*.5,-hh*.5,ww,hh);ctx.restore();
    }
    meadow(ctx,reveal,scenePainter=null){
      // The meadow appears only after the snow curtain has fully concealed
      // the original video. A short dissolve through the blowing powder keeps
      // the earlier video background entirely unchanged.
      if(!scenePainter&&(!this.scene||!(this.scene.naturalWidth||this.scene.width)))return;
      ctx.save();ctx.globalAlpha=smooth(0,.27,reveal);if(scenePainter)scenePainter(ctx);else ctx.drawImage(this.scene,0,0,this.size,this.size);ctx.restore()
    }
    draw(target,u,count,seconds=5,sizeFactor=1,scenePainter=null){
      sizeFactor=clamp(sizeFactor,.75,1.45);
      if(!this.ready()||u<=0)return;
      const N=this.size,{age,t,reveal,sweep}=this.timing(u,seconds);
      this.curtain(target,t,age);if(t>=1)this.meadow(target,reveal,scenePainter);
      this.airbornePowder(target,age,t,reveal,false);this.weather(target,age,t,reveal,false);
      // One large photographic stuffed sheep replaces the live video. Other sheep
      // enter the meadow, fall from the sky, bounce, roll, or remain sprawled.
      if(t>=1){
        const sim=this.choreography(count,seconds),{poses}=sim.snapshot(reveal);
        const guest=this.costumeIndex(count,seconds),sec=Math.max(0,age-sweep);
        const guestPose=this.guestPose(sim,guest,reveal);
        const q=clamp(reveal/.20),visible=smooth(0,.65,q),settling=smooth(0,.9,q);
        const leadX=sim.leadX+.018*Math.sin(sec*1.7),leadGround=.835,
          leadAction=reveal<.65?'idle':reveal<.86?'sitdown':'sit',
          leadPhase=leadAction==='idle'?sec*.68:leadAction==='sitdown'?clamp((reveal-.65)/.21):sec*.55;
        let leadDrawn=false;
        const lead=()=>{if(leadDrawn)return;leadDrawn=true;
          this.lamb(target,leadX,leadGround,0,lerp(.49,.59,settling)*sizeFactor,.008*Math.sin(sec*3),false,leadAction,leadPhase,visible,1);
        };
        for(const z of poses){
          if(z.p.i===guest)continue;
          if(z.ground>=leadGround)lead();
          if(z.powder>.01){
            const puff=(z.renderW||z.p.w)*sizeFactor*N*(.85+.36*z.powder),alpha=clamp(z.powder*.52,0,.45);
            target.save();target.globalAlpha=alpha;target.drawImage(this.powder,z.x*N-puff*.62,z.ground*N-puff*.26,puff*1.24,puff*.46);target.restore();
          }
          this.lamb(target,z.x,z.ground,z.altitude,(z.renderW||z.p.w)*sizeFactor,z.a,z.p.flip,z.action,z.phase,1,1,z.p.i===guest,z.p.i);
        }
        lead();
        if(guestPose){const z=guestPose;this.lamb(target,z.x,z.ground,z.altitude,(z.renderW||z.p.w)*sizeFactor,z.a,z.p.flip,z.action,z.phase,1,1,true,z.p.i)}
      }
      this.airbornePowder(target,age,t,reveal,true);this.weather(target,age,t,reveal,true)
    }
  }
  root.SheepEngine=SheepEngine;if(typeof module!=='undefined')module.exports=SheepEngine;
})(typeof globalThis!=='undefined'?globalThis:this);
