/* Deterministic open-landscape choreography. Render time and audio use the
   same trajectories; the circular aperture never behaves as a physical wall. */
(function(root){
  'use strict';
  const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n)),lerp=(a,b,t)=>a+(b-a)*t;
  function smooth(a,b,t){t=clamp((t-a)/Math.max(.0001,b-a));return t*t*(3-2*t)}
  function rng(seed){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}}
  const mod=(a,b)=>((a%b)+b)%b;
  class FlockPhysics{
    static guestDuration(seconds,factor=1){
      const S=clamp(seconds,.20,10),f=clamp(Number.isFinite(factor)?factor:1,0,2);
      return f===0?0:Math.min(S*(f>1?.98:.92),Math.max(.18,Math.min(3.50,S*.92)*f));
    }
    constructor(count,seconds,seed=17413,guestOptions={}){
      this.guestFactor=clamp(Number.isFinite(guestOptions.factor)?guestOptions.factor:1,0,2);
      this.guestPlan=['far','middle','front'].includes(guestOptions.plan)?guestOptions.plan:'auto';
      this.count=Math.round(clamp(count,8,42));this.seconds=clamp(seconds,.20,10);this.steps=Math.ceil(this.seconds*100);this.dt=this.seconds/this.steps;
      this.items=[];this.stats={pairHits:0,floorHits:0,hops:0,sideEntries:0,topEntries:0,exits:0,entries:0,rolls:0,flops:0};
      const r=rng((seed^Math.imul(this.count,7717))>>>0),S=this.seconds;
      // Seeded/free-flowing choreography: an irregular dominant side, a smaller
      // second cluster, and loosely timed bursts. No evenly spaced lanes, mirrored
      // pairs or alternating entrances. The seed belongs to this video, so audio,
      // preview, scrolling and export see exactly the same event sequence.
      const dominant=r()<.5?1:-1,center=dominant===1?.26+r()*.13:.61+r()*.13,
        secondary=dominant===1?.68+r()*.18:.14+r()*.18;
      this.leadX=dominant===1?.59+r()*.07:.34+r()*.07;
      for(let i=0;i<this.count;i++){
        const guest=i===0,
          depth=guest?.47+r()*.11:r(),
          ground=.57+depth*.40,lane=depth<.34?0:depth<.66?1:2,
          w=lerp(.205,.40,depth)*(.86+r()*.33),
          roll=r(),type=guest?'drop':i===1?'drop':i===2?'hop':roll<.47?'drop':roll<.64?'hop':roll<.81?'trip':'run',
          dir=r()<.72?dominant:-dominant,
          wave=r(),phaseAt=wave<.36?.04+r()*.25:wave<.74?.30+r()*.24:.54+r()*.23,
          guestLife=FlockPhysics.guestDuration(S,this.guestFactor||1),
          birth=guest?(Math.max(0,S-guestLife)*(.37+r()*.30)/S):i===1?.015+r()*.12:i===2?.12+r()*.13:phaseAt,
          spawn=birth*S,
          duration=Math.max(.08,S-spawn),start=dir>0?-.22-r()*.10:1.22+r()*.10,
          isEarly=type==='run'&&birth<.23,
          normalSpeed=(.29+r()*.31)*lerp(.84,1.10,depth),
          speed=Math.max(normalSpeed,isEarly?1.52/Math.max(.18,duration-.09):.48/Math.max(.18,duration*.75)),
          cluster=r(),target=cluster<.57?center:cluster<.82?secondary:.48,
          dropX=clamp(target+(r()+r()-1)*.38,-.04,1.04),
          fallTime=Math.min(.38+r()*.44,duration*.56),landTime=Math.min(.17+r()*.12,duration*.23),
          tumbleTime=Math.min(.35+r()*.53,duration*.41),
          flops=r()<.57,fallHeight=ground+.22+w*.4+r()*.15,
          tripAt=Math.max(.10,Math.min(duration*.58,(.33+r()*.24)/speed)),
          tripTime=Math.min(.39+r()*.45,duration*.40),
          hopAt=Math.max(.10,Math.min(duration*.57,(.27+r()*.30)/speed)),hopTime=Math.min(.40+r()*.32,duration*.41);
        const p={i,lane,w,ground,type,dir,flip:dir<0,spawn:clamp(spawn/S),start,speed,dropX,fallHeight,
          fallTime,landTime,tumbleTime,flops,tripAt,tripTime,hopAt,hopTime,early:isEarly,cue:null,exit:null,x:.5,y:.5,
          phase:r(),tumbleDir:dir*(r()<.65?1:-1),drift:(r()-.5)*.24,
          sway:(r()-.5)*.055,dropRoll:.09+r()*.21,restRoll:.035+r()*.075,
          bounce:.02+r()*.032,hopHeight:.07+r()*.10,tilt:.16+r()*.26};
        // One surprise guest: descend from beyond the aperture, land in the
        // flock, hop towards one side, then change its mind and leave the other.
        // Similar size to other nearby sheep, with no solo spotlight.
        if(guest){
          const side=this.leadX>.5?-1:1,landing=side<0?.295+r()*.07:.635+r()*.07;
          Object.assign(p,{guest:true,guestLife,dir:side,flip:side<0,lane:1,
            w:.335+r()*.025,ground:.775+r()*.025,dropX:landing,
            fallHeight:1.04+r()*.08,fallTime:guestLife*.22,landTime:guestLife*.065,
            dashTime:guestLife*.175,turnTime:guestLife*.075,dashDist:.105+r()*.035,flops:false,bounce:.045,
            drift:.10,tilt:.30,guestPlan:this.guestFactor>0?this.guestPlan:'auto',guestEnabled:this.guestFactor>0});
          // Default routing is identical to 2.17. Other plans move the toy
          // through the scene in real depth, not by painting a halo or fading it.
          const baseLife=FlockPhysics.guestDuration(S,1);
          if(this.guestFactor>1){
            const boost=this.guestFactor-1;
            p.fallTime=Math.min(p.fallTime,baseLife*.22)*(1-.24*boost);
            p.dashTime=Math.min(p.guestLife*.26,p.dashTime+p.guestLife*.035*boost);
            p.landTime=Math.min(p.landTime,baseLife*.065);
            p.turnTime=Math.min(p.turnTime,baseLife*.075);
          }
          p.dashHops=Math.max(1,Math.round(p.dashTime/(baseLife*.175)*2));
          p.exitHops=Math.max(1,Math.round((p.guestLife-p.fallTime-p.landTime-p.dashTime-p.turnTime)/(baseLife*.465)*5));
          if(p.guestPlan==='far'){p.ground=.67+(p.ground-.775)*.45;p.w*=.77;p.lane=0;}
          if(p.guestPlan==='middle'){p.lane=1;}
          if(p.guestPlan==='front'){p.ground=.91+(p.ground-.775)*.28;p.w*=1.08;p.lane=2;}
        }
        this.items.push(p);this.stats[type==='drop'?'topEntries':'sideEntries']++;
        if(type==='drop'){this.stats.floorHits++;if(p.guest)this.stats.hops++;else if(p.flops)this.stats.flops++;else this.stats.rolls++}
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
          if(entered&&!inView&&(p.type!=='drop'||p.guest)&&(((p.guest?-p.dir:p.dir)===1&&z.x>1)||((p.guest?-p.dir:p.dir)===-1&&z.x<0))){p.exit=u;this.stats.exits++;break}
        }
        if(p.cue===null){p.cue=clamp(p.spawn+.12,0,.98)}
      }
    }
    runPhase(p,t){return mod(t*clamp(p.speed/(p.w*.71),1.4,4.6)+p.phase,1)}
    at(p,u){
      let t=(clamp(u)-p.spawn)*this.seconds;if(t<0||(p.guest&&t>p.guestLife))return null;
      const {w,dir,type}=p;let ground=p.ground;
      let x=p.start,altitude=0,angle=0,sy=1,action='run',phase=this.runPhase(p,t),landed=false,powder=0,highlight=false,flip=p.flip,turnScale=1;
      if(p.guest){
        // An understated Easter egg: drop, two short hops towards the nearest
        // edge, a quick about-face, then cross back through the flock. No roll
        // and no prolonged foreground hold. Just a few tenths of a second
        // explicitly above the flock, so an attentive viewer can spot the hat.
        const F=Math.max(.025,p.fallTime),L=Math.max(.025,p.landTime),A=Math.max(.025,p.dashTime),T=Math.max(.025,p.turnTime),
          frontGround=p.guestPlan==='far'?.705:p.guestPlan==='middle'?.815:p.guestPlan==='front'?.935:.858,mid=p.ground,exitGround=p.guestPlan==='far'?.63:p.guestPlan==='middle'?.745:p.guestPlan==='front'?.88:.69,landX=p.dropX+dir*.018,turnX=landX+dir*p.dashDist,
          exit=dir<0?1.26:-.26;
        highlight=p.guestEnabled&&(p.guestPlan==='front'||(p.guestPlan==='auto'&&t>=F-.055&&t<F+L+Math.min(.16,A*.28)));
        if(t<F){
          const q=clamp(t/F);
          ground=frontGround;x=p.dropX-dir*.105*(1-q);altitude=p.fallHeight*(1-q*q);
          action='fall';phase=mod(t*1.7+p.phase,1);angle=.25*Math.sin(q*5+p.phase*4)*(1-smooth(.70,1,q));
        }else if(t<F+L){
          const q=clamp((t-F)/L);ground=frontGround;x=lerp(p.dropX,landX,q);
          altitude=p.bounce*Math.sin(Math.PI*q);action='land';phase=q;landed=true;powder=(1-q)*.65;
        }else if(t<F+L+A){
          const q=clamp((t-F-L)/A),hop=mod(q*p.dashHops,1);
          ground=lerp(frontGround,mid,smooth(.20,1,q));x=lerp(landX,turnX,q*(2-q));
          altitude=.075*4*hop*(1-hop);action='hop';phase=hop;angle=-dir*.085*Math.sin(Math.PI*hop);
          powder=.20*(1-smooth(0,.12,hop));
        }else if(t<F+L+A+T){
          const q=clamp((t-F-L-A)/T),arc=Math.sin(Math.PI*q);
          ground=mid;x=turnX+dir*.014*arc;altitude=.047*arc;
          flip=q<.5?p.flip:!p.flip;turnScale=1-.32*arc;
          action='turn';phase=q;angle=dir*.12*Math.sin(2*Math.PI*q);
        }else{
          const q=clamp((t-F-L-A-T)/Math.max(.035,p.guestLife-F-L-A-T)),
            hop=mod(q*p.exitHops,1);
          ground=lerp(mid,exitGround,smooth(0,1,q));
          x=lerp(turnX,exit,lerp(q*q*(2-q),q*q*q,Math.max(0,this.guestFactor-1)*.70));altitude=(.065-.025*q)*4*hop*(1-hop);
          flip=!p.flip;action='hop';phase=hop;angle=dir*.07*Math.sin(Math.PI*hop);
          powder=.12*(1-smooth(0,.12,hop));
        }
      }else if(type==='drop'){
        const F=Math.max(.03,p.fallTime),L=Math.max(.03,p.landTime),R=Math.max(.04,p.tumbleTime),
          drift=(.05+Math.abs(p.drift))*dir;
        if(t<F){
          const q=clamp(t/F);x=p.dropX-drift*(1-q);altitude=p.fallHeight*(1-q*q);
          action='fall';phase=mod(t*1.6+p.phase,1);angle=p.tilt*Math.sin(q*5+p.phase*4)*(1-smooth(.70,1,q));
        }else if(t<F+L){
          const q=clamp((t-F)/L);x=p.dropX+dir*.025*q;altitude=p.bounce*Math.sin(Math.PI*q);
          action='land';phase=q;landed=true;powder=(1-q)*.8;
        }else if(t<F+L+R){
          const q=clamp((t-F-L)/R);x=p.dropX+dir*(.025+(p.flops?p.restRoll:p.dropRoll)*smooth(0,1,q));
          action=p.flops?'flop':'roll';phase=q;landed=true;powder=.25*Math.sin(Math.PI*q);
        }else{
          const q=t-F-L-R;x=p.dropX+dir*(.025+(p.flops?p.restRoll:p.dropRoll));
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
          const q=clamp((t-p.hopAt)/Math.max(.04,p.hopTime));altitude=(p.hopHeight+w*.27)*4*q*(1-q);
          angle=.12*Math.sin(Math.PI*2*q);action='air';phase=q;landed=q>.87;powder=landed?.22*(q-.87)/.13:0;
        }
      }
      // Runners take different shallow paths through depth. Gradually change
      // apparent size with the terrain distance; the drop landing stays fixed.
      if(type!=='drop'){
        const q=clamp(t/Math.max(.15,this.seconds*(1-p.spawn)));
        ground=clamp(ground+p.drift*q+p.sway*Math.sin(Math.PI*q),.54,.99);
      }
      const renderW=w*(1+(ground-p.ground)*.85);
      // Shadows stay at the real landing point; limbs are fully animated
      // by the plush renderer and drops can stop away from the crop, not in a pile.
      return {p,x,ground,renderW,altitude,y:ground-altitude,a:angle,sy,gait:phase,vz:0,landed,powder,action,phase,highlight,flip,turnScale};
    }
    snapshot(progress){
      const poses=[];
      for(const p of this.items){const z=this.at(p,progress);if(z&&z.x>-.45&&z.x<1.45&&z.ground-z.altitude>-.6)poses.push(z)}
      poses.sort((a,b)=>a.ground-b.ground);return {poses};
    }
  }
  root.FlockPhysics=FlockPhysics;if(typeof module!=='undefined')module.exports=FlockPhysics;
})(typeof globalThis!=='undefined'?globalThis:this);
