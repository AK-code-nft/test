/* Open-world, deterministic sheep choreography. Coordinates represent the
   snow landscape; the video circle is ONLY a camera aperture. No circular
   walls, confinement, or packing into a screen-shaped pile. */
(function(root){
  'use strict';
  const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n)),lerp=(a,b,t)=>a+(b-a)*t;
  function rng(seed){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}}
  const STRIDE=8; // x, ground, altitude, angle, squash, gait, vertical speed, contact
  class FlockPhysics{
    constructor(count,seconds){
      this.count=Math.round(clamp(count,8,42));
      this.seconds=clamp(seconds,2.7,8.65);
      this.steps=Math.ceil(this.seconds*100);this.dt=this.seconds/this.steps;
      this.stride=this.count*STRIDE;
      this.frames=new Float32Array((this.steps+1)*this.stride);this.frames.fill(NaN);
      this.items=[];this.stats={pairHits:0,floorHits:0,hops:0,sideEntries:0,topEntries:0,exits:0,entries:0};
      this.simulate();
    }
    simulate(){
      const count=this.count,S=this.seconds,dt=this.dt,g=3.6,r=rng(8541+count),bodies=[];
      for(let i=0;i<count;i++){
        const lane=i%3,ground=[.72,.84,.965][lane]+(r()-.5)*.045,
          w=[.145,.192,.245][lane]*(.80+r()*.36),dir=lane===0?1:lane===1?-1:(i%4<2?1:-1),
          type=i%7===0?'drop':i%4===0||i%4===2?'hop':'run',
          speed=(.80+r()*.48)*(lane===0?.89:lane===2?1.045:1),
          // A falling lamb starts above the landscape; the other lambs
          // emerge from OUTSIDE the camera window, not inside the circle.
          x=type==='drop'?.27+r()*.46:(dir>0?-.065-w*.60:1.065+w*.60),
          vx=dir*(type==='drop'?.15:speed),z=type==='drop'?ground+.12:0,
          vz=type==='drop'?-.14:.0,
          spawn=.02+(i/Math.max(1,count-1))*Math.max(.5,S-.72)+r()*.045;
        const p={i,w,r:w*.38,flip:dir<0,dir,lane,ground,type,spawn:spawn/S,cue:null,x:.5,y:.5};
        this.items.push(p);this.stats[type==='drop'?'topEntries':'sideEntries']++;
        bodies.push({p,x,ground,z,vx,vz,targetVx:dir*speed,spawn,active:false,
          a:type==='drop'?(r()-.5)*.65:0,omega:type==='drop'?(r()-.5)*2.5:0,
          squish:0,gait:r()*6,contact:-100,hopAt:spawn+(type==='hop'?.22+.30*r():.54+.53*r()),
          hops:type==='hop'?2:i%5===1?1:0,hopForce:.89+r()*.60,rolled:false,rollUntil:-100,entered:false,exited:false});
      }
      for(let step=0;step<=this.steps;step++){
        const time=step*dt,progress=time/S;
        for(const b of bodies){
          if(time+1e-8<b.spawn)continue;
          if(!b.active)b.active=true;
          if(step>0){
            // A running gait is animated separately from the trajectory.
            // Horizontal velocity is gently driven, never reflected by the
            // framing crop. After a landing, the animal continues forward.
            const drive=b.p.type==='drop'&&b.contact<0?b.p.dir*.17:b.targetVx;
            b.vx+= (drive-b.vx)*Math.min(1,dt*3.1);
            if(b.hops&&time>=b.hopAt&&b.z<.018&&time<S-.10){
              b.vz=Math.max(b.vz,b.hopForce);b.z=.002;b.hops--;b.hopAt=time+.46+r()*.42;
              b.omega=(b.p.dir>0?1:-1)*(.65+r()*.75);
              this.stats.hops++;
            }
            const air=b.z>.002||b.vz>.005;
            if(air){b.vz-=g*dt;b.z+=b.vz*dt;}
            if(b.z<0){
              const hit=-b.vz;b.z=0;b.vz=hit>.45?hit*.26:0;
              if(hit>.22){b.contact=time;b.squish=Math.max(b.squish,clamp(hit*.09,0,.19));this.stats.floorHits++}
              // A few of the airborne lambs make a playful little tumble,
              // then right themselves and run along the ground.
              if(b.p.type==='drop'&&!b.rolled&&b.p.i%2===0&&hit>.4){
                b.rolled=true;b.rollUntil=time+.41;b.omega=b.p.dir*12;b.vx*=.78;
              }
            }
            b.x+=b.vx*dt;b.gait+=Math.abs(b.vx)*dt*7.7;
            // Keep body rotations natural when not in a deliberately playful
            // tumble. Easing back to the upright orientation avoids snapping.
            if(time<b.rollUntil){b.a+=b.omega*dt;}
            else if(b.z>.025){b.a+=b.omega*dt;b.omega*=Math.exp(-dt*2.7);b.a=clamp(b.a,-.62,.62)}
            else{
              const upright=Math.atan2(Math.sin(b.a),Math.cos(b.a));b.a=upright*Math.exp(-dt*13);
              b.omega*=Math.exp(-dt*9);
            }
            b.squish*=Math.exp(-dt*17);
            b.ground+=(b.p.ground-b.ground)*Math.min(1,dt*1.1);
          }
          // The circular aperture is consulted for SOUND TIMING ONLY;
          // it does not influence forces, direction, or location.
          const centerY=b.ground-b.z-b.p.w*.42,dist=Math.hypot(b.x-.5,centerY-.5),inView=dist<.50+b.p.w*.28;
          if(inView&&!b.entered){b.entered=true;b.p.cue=progress;b.p.x=clamp(b.x);b.p.y=clamp(centerY);this.stats.entries++}
          if(b.entered&&!inView&&!b.exited&&((b.p.dir===1&&b.x>1.0)||(b.p.dir===-1&&b.x<0))){b.exited=true;b.p.exit=progress;this.stats.exits++}
        }
        // Soft local encounters in the same depth lane: lambs dodge each
        // other and hop over a neighbour, but keep moving into the landscape.
        // No frame-dependent barriers or screen-edge repulsion.
        for(let i=0;i<count;i++){
          const a=bodies[i];if(!a.active)continue;
          for(let j=i+1;j<count;j++){
            const b=bodies[j];if(!b.active||Math.abs(a.ground-b.ground)>.064||Math.abs(a.z-b.z)>.10)continue;
            const dx=b.x-a.x,span=(a.p.w+b.p.w)*.34,overlap=span-Math.abs(dx);
            if(overlap<=0)continue;
            const sign=dx>=0?1:-1;
            // Move slightly in depth if going opposite ways, as real animals
            // pass in front of one another instead of rebounding off a wall.
            if(a.p.dir!==b.p.dir){a.ground-=.024*dt*9;b.ground+=.024*dt*9}
            else{
              a.x-=sign*overlap*.055;b.x+=sign*overlap*.055;
              const rear=sign*a.p.dir>0?a:b;
              rear.vx*=.985;
            }
            if(time-a.contact>.22&&time-b.contact>.22&&a.z<.013&&b.z<.013){
              const hopper=a.p.i%2?a:b;hopper.vz=Math.max(hopper.vz,.52);hopper.z=.002;
              hopper.contact=time;hopper.squish=.085;this.stats.pairHits++;
            }
          }
        }
        for(const b of bodies){
          if(!b.active)continue;
          const i=step*this.stride+b.p.i*STRIDE,F=this.frames;
          F[i]=b.x;F[i+1]=b.ground;F[i+2]=b.z;F[i+3]=b.a;F[i+4]=b.squish;F[i+5]=b.gait;F[i+6]=b.vz;F[i+7]=time-b.contact<.10?1:0;
        }
      }
      // Only a valid visible entry produces a bleat. Test fixtures assert
      // every requested animal actually enters even at the shortest duration.
      for(const p of this.items)if(p.cue===null)p.cue=clamp(p.spawn+.13,0,.95);
    }
    snapshot(progress){
      const f=clamp(progress)*this.steps,a=Math.min(this.steps,Math.floor(f)),b=Math.min(this.steps,a+1),q=f-a,poses=[];
      for(const p of this.items){
        const i=a*this.stride+p.i*STRIDE,j=b*this.stride+p.i*STRIDE,F=this.frames;
        if(!Number.isFinite(F[i]))continue;
        const k=Number.isFinite(F[j])?q:0,get=l=>lerp(F[i+l],F[j+l],k);
        const x=get(0),ground=get(1),altitude=get(2),angleBase=F[i+3],angleDelta=Math.atan2(Math.sin(F[j+3]-angleBase),Math.cos(F[j+3]-angleBase));
        if(x<-.5||x>1.5||ground-altitude<-.5)continue; // render cull, not physics
        poses.push({p,x,ground,altitude,y:ground-altitude,a:angleBase+angleDelta*k,sy:1-get(4),gait:get(5),vz:get(6),landed:F[i+7]>.5});
      }
      poses.sort((a,b)=>a.ground-b.ground);
      return {poses}
    }
  }
  root.FlockPhysics=FlockPhysics;if(typeof module!=='undefined')module.exports=FlockPhysics;
})(typeof globalThis!=='undefined'?globalThis:this);
