/* SnowCircle: particle-only optical snowfall. The source frame is never altered.
 * The person mask is applied exclusively to the transparent rear-snow layer.
 */
(function(root){
  'use strict';
  function rng(seed){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}}
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
  const TAU=Math.PI*2;
  const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)};
  // Fine snow stays fine at low intensity; the top range is a distinct
  // wind-driven blizzard rather than just a slightly larger particle count.
  const stormLevel=d=>smooth(.48,1,d);
  const population=d=>.18*d+.82*Math.pow(d,2.4);
  const specs=[
    // counts, diameter, fall speed, lateral drift, optical opacity, focus.
    {count:1390,diam:[4.8,11.0],fall:[33,97],drift:[-32,32],opacity:[.36,.91],focus:0,depth:.48},
    {count:495,diam:[8.0,18.5],fall:[50,145],drift:[-48,48],opacity:[.40,.95],focus:1,depth:.83},
    {count:345,diam:[8.0,21.0],fall:[75,187],drift:[-65,65],opacity:[.33,.92],focus:1,depth:1.04},
    {count:100,diam:[15,36],fall:[122,285],drift:[-80,80],opacity:[.26,.68],focus:2,depth:1.47},
    {count:21,diam:[28,60],fall:[170,370],drift:[-120,80],opacity:[.14,.36],focus:3,depth:2.05}
  ];
  class SnowEngine{
    constructor(size,makeCanvas=()=>document.createElement('canvas')){
      this.size=size;
      this.random=rng(3652711);
      const canvas=(w,h)=>{const c=makeCanvas();c.width=w;c.height=h;return c};
      this.rear=canvas(size,size);
      this.rearCtx=this.rear.getContext('2d');
      this.atlas=Array.from({length:4},(_,focus)=>Array.from({length:14},()=>this.flakeTexture(canvas,focus)));
      this.groups=specs.map((s,group)=>Array.from({length:s.count},()=>this.particle(s,group)));
      this.rearFields=[
        this.makeField(canvas,{size:791,count:3000,diam:[5,10.5],focus:0,vx:168,vy:58,opacity:[.36,.83],phase:.4}),
        this.makeField(canvas,{size:947,count:1760,diam:[8,17.5],focus:1,vx:256,vy:105,opacity:[.37,.91],phase:2.1}),
        this.makeField(canvas,{size:829,count:860,diam:[12,23],focus:1,vx:340,vy:143,opacity:[.32,.82],phase:4.7})
      ];
    }
    makeField(canvas,spec){
      // A dense background-only field pre-rendered once as individual optical
      // snow sprites. Seamless edges permit inexpensive continuous gusts.
      const r=this.random,n=spec.size,c=canvas(n,n),g=c.getContext('2d');
      for(let i=0;i<spec.count;i++){
        const x=r()*n,y=r()*n,d=spec.diam[0]+r()*(spec.diam[1]-spec.diam[0]);
        const w=d*(.92+r()*.59),h=d*(.72+r()*.38);
        const sprite=this.atlas[spec.focus][Math.floor(r()*14)];
        g.globalAlpha=spec.opacity[0]+r()*(spec.opacity[1]-spec.opacity[0]);
        const xs=[x],ys=[y];
        if(x-w/2<0)xs.push(x+n);else if(x+w/2>n)xs.push(x-n);
        if(y-h/2<0)ys.push(y+n);else if(y+h/2>n)ys.push(y-n);
        for(const px of xs)for(const py of ys)g.drawImage(sprite,px-w/2,py-h/2,w,h);
      }
      g.globalAlpha=1;
      return {...spec,canvas:c,offsetX:r()*n,offsetY:r()*n};
    }
    paintField(g,field,sec,density,progress){
      // Each plane has its own wind, fall rate, gust period and tile size.
      // No source pixels are tinted; the tile contains nothing but flakes.
      const strength=smooth(.33,1,density)*progress;
      if(strength<=.001)return;
      const n=field.size,wrap=v=>((v%n)+n)%n;
      const velocity=.32+.68*stormLevel(density);
      const x=wrap(field.offsetX+field.vx*sec*velocity+68*Math.sin(sec*.73+field.phase));
      const y=wrap(field.offsetY+field.vy*sec*(.65+.35*density)+19*Math.sin(sec*1.14+field.phase));
      g.save();g.globalAlpha=strength;
      for(let px=x-n;px<this.size;px+=n)for(let py=y-n;py<this.size;py+=n)g.drawImage(field.canvas,px,py);
      g.restore();
    }
    flakeTexture(canvas,focus){
      const size=64,c=canvas(size,size),g=c.getContext('2d'),random=this.random;
      const image=g.createImageData(size,size),d=image.data;
      // Build soft, irregular ice/powder clusters from overlapping optical point
      // responses. No symbols, polygons, repeating snowflake stamps or streaks.
      const count=3+Math.floor(random()*7),lobes=[];
      const softness=[1.6,1.0,3.8,6.6][focus];
      for(let j=0;j<count;j++){
        const angle=random()*TAU,rad=(j===0?0:Math.pow(random(),.7)*11);
        const sigma=2.2+random()*5.4+softness;
        lobes.push({x:31.5+Math.cos(angle)*rad,y:31.5+Math.sin(angle)*rad,
          sx:sigma*(.78+random()*.42),sy:sigma*(.64+random()*.65),a:.32+random()*.45});
      }
      const color=237+Math.floor(random()*18);
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        let trans=1;
        for(const l of lobes){
          const dx=(x-l.x)/l.sx,dy=(y-l.y)/l.sy,q=dx*dx+dy*dy;
          trans*=1-l.a*Math.exp(-q*.5);
        }
        let alpha=1-trans;
        // Feather well outside the physical cluster, guaranteeing transparent
        // sprite edges and preventing rectangular texture seams.
        const rad=Math.hypot(x-31.5,y-31.5);
        alpha*=clamp((31.5-rad)/6);
        if(alpha<.009)alpha=0;
        const i=(y*size+x)*4;
        d[i]=color;d[i+1]=color;d[i+2]=Math.min(255,color+2);d[i+3]=Math.round(255*alpha);
      }
      g.putImageData(image,0,0);return c;
    }
    particle(s,group){
      const r=this.random, between=([a,b])=>a+r()*(b-a);
      const margin=95,span=this.size+2*margin;
      return {x:r()*span-margin,y:r()*span-margin,diam:between(s.diam),fall:between(s.fall),drift:between(s.drift),
        opacity:between(s.opacity),shape:Math.floor(r()*14),focus:s.focus,depth:s.depth,
        // A broad distribution of aerodynamic drifts, tumble and flutter.
        ax:5+r()*23+(group>2?10:0),ay:2+r()*10,freq:.50+r()*1.25,phase:r()*TAU,
        phase2:r()*TAU,rot:r()*TAU,spin:(r()-.5)*1.3,aspect:.74+r()*.49,
        lightPhase:r()*TAU,brightnessRate:.6+r()*1.8,windBias:.68+r()*.66};
    }
    wrap(v){const margin=95,span=this.size+2*margin;return ((v+margin)%span+span)%span-margin}
    position(p,sec,density){
      // Gravity dominates. Wind picks up at high intensity, with slow gusts and
      // per-flake turbulence flowing continuously instead of identical diagonals.
      const storm=stormLevel(density);
      const wind=7+55*density+285*storm;
      const drift=(p.drift+wind*p.depth*p.windBias);
      const wave=p.freq*sec+p.phase, wave2=(p.freq*.73)*sec+p.phase2;
      // A slow shared gust plus smaller individual vortices means coherent
      // storm direction with irregular surges, not parallel constant velocities.
      const gustAmp=18+105*storm;
      const gust=gustAmp*p.depth*Math.sin(sec*.84+p.phase2*.22);
      const turbulence=(7+20*storm)*Math.sin(sec*1.9+p.phase);
      const x=this.wrap(p.x+drift*sec+p.ax*Math.sin(wave)+gust+turbulence);
      const y=this.wrap(p.y+p.fall*sec+p.ay*(1+storm)*Math.sin(wave2));
      const vx=drift+p.ax*p.freq*Math.cos(wave)+gustAmp*.84*p.depth*Math.cos(sec*.84+p.phase2*.22)+(7+20*storm)*1.9*Math.cos(sec*1.9+p.phase);
      const vy=p.fall+p.ay*(1+storm)*p.freq*.73*Math.cos(wave2);
      return {x,y,vx,vy};
    }
    drawGroup(g,index,sec,density,progress,multiplier=1){
      if(density<=0||progress<=0||multiplier<=0)return;
      const list=this.groups[index];
      const storm=stormLevel(density),requested=clamp(population(density)*multiplier)*list.length;
      const last=Math.min(list.length,Math.ceil(requested));
      const margin=65;
      g.save();
      for(let i=0;i<last;i++){
        const p=list[i],{x,y,vx,vy}=this.position(p,sec,density);
        if(x<-margin||y<-margin||x>this.size+margin||y>this.size+margin)continue;
        const tumble=.89+.11*Math.cos(sec*p.brightnessRate+p.lightPhase);
        const alpha=p.opacity*tumble*progress*clamp(requested-i)*(.80+.20*storm);
        if(alpha<.012)continue;
        // Soft irregular clusters. Small particles are batched without per-particle
        // transform saves; near particles can tumble with a short optical exposure.
        const sprite=this.atlas[p.focus][p.shape];
        const radius=p.diam*(.36+.14*storm),angle=p.rot+p.spin*sec;
        const diameter=radius*2,w=diameter*p.aspect,h=diameter/p.aspect;
        const blurFactor=storm*(.35+.65*Math.sin(p.phase)*Math.sin(p.phase));
        const trailX=Math.min(diameter*.62,Math.abs(vx)*.011)*blurFactor;
        const trailY=Math.min(diameter*.35,Math.abs(vy)*.011)*blurFactor;
        if(index<3){
          g.globalAlpha=alpha;
          // Different exposure lengths make the fine storm powder move across
          // the image as soft grains and short dashes, not identical "rice".
          g.drawImage(sprite,x-(w+trailX)/2,y-(h+trailY)/2,w+trailX,h+trailY);
        }else{
          g.save();g.translate(x,y);g.rotate(angle);
          if(storm>.18&&index===3){
            const dx=-vx*.012*blurFactor,dy=-vy*.012*blurFactor,rx=dx*Math.cos(angle)+dy*Math.sin(angle),ry=-dx*Math.sin(angle)+dy*Math.cos(angle);
            g.globalAlpha=alpha*.27;g.drawImage(sprite,-w/2+rx,-h/2+ry,w,h);
            g.globalAlpha=alpha*.78;
          }else g.globalAlpha=alpha;
          g.drawImage(sprite,-w/2,-h/2,w,h);g.restore();
        }
      }
      g.restore();
    }
    behind(target,mask,sec,density,progress){
      // There is deliberately no fill, gradient, color grade, blur of the
      // source, or replacement background. Only transparent flake pixels.
      if(!mask||density<=0||progress<=0)return;
      const g=this.rearCtx,s=this.size;
      g.save();g.globalCompositeOperation='source-over';g.globalAlpha=1;
      g.clearRect(0,0,s,s);
      for(const field of this.rearFields)this.paintField(g,field,sec,density,progress);
      this.drawGroup(g,0,sec,density,progress,.85);
      this.drawGroup(g,1,sec,density,progress);
      g.globalCompositeOperation='destination-out';g.globalAlpha=1;
      g.drawImage(mask,0,0,s,s);g.restore();
      target.drawImage(this.rear,0,0,s,s);
    }
    front(target,sec,density,progress){
      // A restrained foreground leaves the face readable, with flakes crossing
      // it naturally. No face-shaped smearing or particle avoidance.
      this.drawGroup(target,2,sec,density,progress);
      this.drawGroup(target,3,sec,density,progress,.95);
      this.drawGroup(target,4,sec,density,progress,.90);
    }
  }
  root.SnowEngine=SnowEngine;
  if(typeof module!=='undefined'&&module.exports)module.exports=SnowEngine;
})(typeof globalThis!=='undefined'?globalThis:this);
