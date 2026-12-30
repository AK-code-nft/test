/* Deterministic open-landscape choreography. Render time and audio use the
   same trajectories; the circular aperture never behaves as a physical wall. */
(function(root){
  'use strict';
  const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n)),lerp=(a,b,t)=>a+(b-a)*t;
  function smooth(a,b,t){t=clamp((t-a)/Math.max(.0001,b-a));return t*t*(3-2*t)}
  function rng(seed){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}}
  const mod=(a,b)=>((a%b)+b)%b;
  class FlockPhysics{
    constructor(count,seconds){
      this.count=Math.round(clamp(count,8,42));this.seconds=clamp(seconds,.20,10);this.steps=Math.ceil(this.seconds*100);this.dt=this.seconds/this.steps;
      this.items=[];this.stats={pairHits:0,floorHits:0,hops:0,sideEntries:0,topEntries:0,exits:0,entries:0,rolls:0,flops:0};
      const r=rng(17413+this.count),S=this.seconds;
      for(let i=0;i<this.count;i++){
        const lane=i%3,ground=[.64,.77,.91][lane]+(r()-.5)*.045,
          w=[.235,.310,.385][lane]*(.9+r()*.24),
          type=i%5===0||i%5===3?'drop':i%5===2?'hop':i%7===4?'trip':'run',
          dir=i%2===0?1:-1,order=i/Math.max(1,this.count-1),
          spawn=(.025+.67*order)*S+(.035*r()-.017)*Math.min(S,1),
          duration=Math.max(.08,S-spawn),start=dir>0?-.24:1.24,
          isEarly=i<Math.max(3,Math.floor(this.count*.34))&&type==='run',
          normalSpeed=(.36+r()*.16)*(lane===0?.89:lane===2?1.06:1),
          speed=Math.max(normalSpeed,isEarly?1.62/Math.max(.18,duration-.075):.48/Math.max(.18,duration*.75)),
          dropX=.12+.76*mod(.13+i*.618+r()*.12,1),
          fallTime=Math.min(.48+r()*.25,duration*.54),landTime=Math.min(.23,duration*.22),
          tumbleTime=Math.min(.58+r()*.19,duration*.38),
          flops=i%3===0,fallHeight=ground+.22+w*.4,
          // Tripping runners first get well inside the camera view.
          tripAt=Math.max(.11,Math.min(duration*.58,.40/speed)),
          tripTime=Math.min(.66,duration*.38),
          hopAt=Math.max(.12,Math.min(duration*.57,.38/speed)),hopTime=Math.min(.59,duration*.39);
        const p={i,lane,w,ground,type,dir,flip:dir<0,spawn:clamp(spawn/S),start,speed,dropX,fallHeight,
          fallTime,landTime,tumbleTime,flops,tripAt,tripTime,hopAt,hopTime,early:isEarly,cue:null,exit:null,x:.5,y:.5,
          phase:r(),tumbleDir:dir*(r()<.65?1:-1)};
        this.items.push(p);this.stats[type==='drop'?'topEntries':'sideEntries']++;
        if(type==='drop'){this.stats.floorHits++;if(flops)this.stats.flops++;else this.stats.rolls++}
        if(type==='trip')this.stats.rolls++;
        if(type==='hop')this.stats.hops++;
      }
      // Entry/exit events are measured from the real camera footprint for
      // sound and the cameo only. They never influence movement.
      for(const p of this.items){
        let entered=false;
        for(let k=0;k<=this.steps;k++){
          const u=k/this.steps,z=this.at(p,u);if(!z)continue;
          const centerY=z.ground-z.altitude-p.w*.48,dist=Math.hypot(z.x-.5,centerY-.5),inView=dist<.50+p.w*.40;
          if(inView&&!entered){entered=true;p.cue=u;p.x=clamp(z.x);p.y=clamp(centerY);this.stats.entries++}
          if(entered&&!inView&&p.type!=='drop'&&((p.dir===1&&z.x>1)||(p.dir===-1&&z.x<0))){p.exit=u;this.stats.exits++;break}
        }
        if(p.cue===null){p.cue=clamp(p.spawn+.12,0,.98)}
      }
    }
    runPhase(p,t){return mod(t*clamp(p.speed/(p.w*.71),1.4,4.6)+p.phase,1)}
    at(p,u){
      let t=(clamp(u)-p.spawn)*this.seconds;if(t<0)return null;
      const {ground,w,dir,type}=p;
      let x=p.start,altitude=0,angle=0,sy=1,action='run',phase=this.runPhase(p,t),landed=false,powder=0;
      if(type==='drop'){
        const F=Math.max(.03,p.fallTime),L=Math.max(.03,p.landTime),R=Math.max(.04,p.tumbleTime),
          drift=.075*dir;
        if(t<F){
          const q=clamp(t/F);x=p.dropX-drift*(1-q);altitude=p.fallHeight*(1-q*q);
          action='fall';phase=mod(t*1.6+p.phase,1);angle=.25*Math.sin(q*5+p.phase*4)*(1-smooth(.70,1,q));
        }else if(t<F+L){
          const q=clamp((t-F)/L);x=p.dropX+dir*.025*q;altitude=.035*Math.sin(Math.PI*q);
          action='land';phase=q;landed=true;powder=(1-q)*.8;
        }else if(t<F+L+R){
          const q=clamp((t-F-L)/R);x=p.dropX+dir*(.025+(p.flops?.055:.16)*smooth(0,1,q));
          action=p.flops?'flop':'roll';phase=q;landed=true;powder=.25*Math.sin(Math.PI*q);
        }else{
          const q=t-F-L-R;x=p.dropX+dir*(.025+(p.flops?.055:.16));
          if(p.flops){action='flop';phase=1-.12*(.5-.5*Math.cos(q*4.3));}
          else{x+=dir*Math.max(0,q-.13)*p.speed*.77;action='run';phase=this.runPhase(p,q);}
        }
      }else if(type==='trip'){
        const a=p.tripAt,d=Math.max(.06,p.tripTime);
        if(t<a){x=p.start+dir*p.speed*t}
        else if(t<a+d){const q=clamp((t-a)/d);x=p.start+dir*(p.speed*a+.16*smooth(0,1,q));action='roll';phase=q;landed=true;powder=.45*Math.sin(Math.PI*q)}
        else{x=p.start+dir*(p.speed*a+.16+p.speed*(t-a-d));phase=this.runPhase(p,t-a-d)}
      }else{
        x=p.start+dir*p.speed*t;
        if(type==='hop'&&t>=p.hopAt&&t<p.hopAt+p.hopTime){
          const q=clamp((t-p.hopAt)/Math.max(.04,p.hopTime));altitude=(.085+w*.34)*4*q*(1-q);
          angle=.12*Math.sin(Math.PI*2*q);action='air';phase=q;landed=q>.87;powder=landed?.22*(q-.87)/.13:0;
        }
      }
      // Shadows stay at the real landing point; limbs are fully animated
      // by the plush renderer and drops can stop away from the crop, not in a pile.
      return {p,x,ground,altitude,y:ground-altitude,a:angle,sy,gait:phase,vz:0,landed,powder,action,phase};
    }
    snapshot(progress){
      const poses=[];
      for(const p of this.items){const z=this.at(p,progress);if(z&&z.x>-.45&&z.x<1.45&&z.ground-z.altitude>-.6)poses.push(z)}
      poses.sort((a,b)=>a.ground-b.ground);return {poses};
    }
  }
  root.FlockPhysics=FlockPhysics;if(typeof module!=='undefined')module.exports=FlockPhysics;
})(typeof globalThis!=='undefined'?globalThis:this);
