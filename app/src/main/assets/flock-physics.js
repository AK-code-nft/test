/* Deterministic, fixed-step plush-toy physics for the finale.
   Coordinates and radii are normalized to the video. A cached trajectory
   is sampled by video time, so seeking, preview and export agree exactly. */
(function(root){
  'use strict';
  const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n)),lerp=(a,b,t)=>a+(b-a)*t;
  function smooth(a,b,t){t=clamp((t-a)/Math.max(.0001,b-a));return t*t*(3-2*t)}
  function rng(seed){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}}
  const STRIDE=5; // x, y, angle, squash, contact
  class FlockPhysics{
    constructor(count,seconds){
      this.count=Math.round(clamp(count,8,42));
      // Short clips still have physically coherent trajectories; they are
      // played back slightly faster to fit. Longer endings stay lively.
      this.seconds=clamp(seconds,2.8,8.65);
      this.steps=Math.ceil(this.seconds*100);this.dt=this.seconds/this.steps;
      this.stride=this.count*STRIDE;
      this.frames=new Float32Array((this.steps+1)*this.stride);
      this.frames.fill(NaN);
      this.lead=new Float32Array((this.steps+1)*2);
      this.items=[];this.stats={pairHits:0,floorHits:0,leadHits:0,hops:0,sideEntries:0,topEntries:0};
      this.simulate();
    }
    simulate(){
      const count=this.count,S=this.seconds,dt=this.dt,R=.487,cx=.5,cy=.49,gravity=3.45;
      const r=rng(5293+count),bodies=[],base=clamp(.205*Math.sqrt(24/count),.142,.235);
      for(let i=0;i<count;i++){
        const w=base*(.74+r()*.54),rad=w*.40,side=i%5!==0&&i%5!==3,
          dir=i%2===0?1:-1,fromX=side?(dir>0?-.065-rad:1.065+rad):(.17+r()*.66),
          fromY=side?(.44+r()*.25):(-.10-rad-r()*.06),
          vx=side?dir*(.95+r()*.58):((r()-.5)*.88),vy=side?-(1.00+r()*.76):(.20+r()*.52);
        // Waves rain down across the performance, with a little breathing
        // space before its end so the toys can bounce, roll and jostle.
        const spawn=.025+(i/Math.max(1,count-1))*(S*.60)+r()*.07;
        const item={i,w,r:rad,flip:r()<.5,side,frontLane:i%5<3,spawn:spawn/S,cue:null,x:.5,y:.5};
        this.items.push(item);this.stats[side?'sideEntries':'topEntries']++;
        bodies.push({item,x:fromX,y:fromY,vx,vy,a:(r()-.5)*1.6,omega:(side?dir: r()<.5?-1:1)*(2.2+r()*6.0),
          r:rad,im:1/(rad*rad),spawn,entered:false,active:false,squash:0,contact:-100,
          hopAt:spawn+.74+r()*.75,hopForce:.68+r()*.53,hopDir:r()<.5?-1:1,hops:i%7===0?2:i%3===0?1:0});
      }
      let leadKick=0,leadLean=0;
      const circleHit=(b,nx,ny,bounce,friction,time,kind)=>{
        const vn=b.vx*nx+b.vy*ny;if(vn<=0)return;
        b.vx-=(1+bounce)*vn*nx;b.vy-=(1+bounce)*vn*ny;
        // A tangential impulse transfers lateral motion to rolling spin.
        const tx=-ny,ty=nx,vt=b.vx*tx+b.vy*ty+b.omega*b.r;
        const ft=clamp(vt*.28,-friction*vn,friction*vn);
        b.vx-=ft*tx;b.vy-=ft*ty;b.omega-=2*ft/b.r;
        b.contact=time;
        if(vn>.14){b.squash=Math.max(b.squash,clamp(vn*.105,0,.24));this.stats[kind]++}
        return vn;
      };
      for(let step=0;step<=this.steps;step++){
        const time=step*dt,progress=time/S,visibleLead=smooth(0,.14,progress),leadR=.175*visibleLead,
          leadX=.5+leadLean*.014,leadY=.610-leadKick*.018;
        leadKick*=Math.exp(-dt*7);leadLean*=Math.exp(-dt*6);
        for(const b of bodies){
          if(time+1e-8<b.spawn)continue;
          if(!b.active)b.active=true;
          if(step>0){
            if(b.hops&&time>=b.hopAt&&time-b.contact<.13&&b.entered&&time<S-.29){
              b.vy=Math.min(b.vy,-b.hopForce);b.vx+=b.hopDir*(.21+.08*b.hops);
              b.omega+=b.hopDir*(2.5+.7*b.hops);b.hops--;b.hopAt=time+.46+r()*.30;
              b.squash=Math.max(b.squash,.13);this.stats.hops++;
            }
            b.vy+=gravity*dt;b.vx*=Math.exp(-dt*.16);b.vy*=Math.exp(-dt*.09);
            b.omega*=Math.exp(-dt*(time-b.contact<.10?1.9:.32));
            b.omega=clamp(b.omega,-15,15);b.x+=b.vx*dt;b.y+=b.vy*dt;b.a+=b.omega*dt;
            b.squash*=Math.exp(-dt*16);
          }
          const dd=Math.hypot(b.x-cx,b.y-cy);
          if(dd<=R-b.r*.38)b.entered=true;
          if(b.item.cue===null&&dd<=R+b.r*.55){b.item.cue=progress;b.item.x=clamp(b.x);b.item.y=clamp(b.y)}
        }
        // Three iterations are cheap at 42 bodies and avoid deep overlaps
        // when a wave of toys lands simultaneously. Soft toy silhouettes
        // use disks slightly smaller than their sprites.
        for(let iter=0;iter<3;iter++){
          for(let i=0;i<count;i++){
            const a=bodies[i];if(!a.active||!a.entered)continue;
            for(let j=i+1;j<count;j++){
              const b=bodies[j];if(!b.active||!b.entered)continue;
              let dx=b.x-a.x,dy=b.y-a.y,d2=dx*dx+dy*dy,min=a.r+b.r;
              if(d2>=min*min)continue;
              const d=Math.sqrt(Math.max(1e-9,d2)),nx=d2<1e-9?1:dx/d,ny=d2<1e-9?0:dy/d,sum=a.im+b.im;
              const correction=Math.max(0,min-d-.001)*.78/sum;
              a.x-=nx*correction*a.im;a.y-=ny*correction*a.im;b.x+=nx*correction*b.im;b.y+=ny*correction*b.im;
              const rvx=b.vx-a.vx,rvy=b.vy-a.vy,vn=rvx*nx+rvy*ny;if(vn>=0)continue;
              const impulse=-(1+(vn<-.28?.45:.06))*vn/sum;
              a.vx-=impulse*nx*a.im;a.vy-=impulse*ny*a.im;b.vx+=impulse*nx*b.im;b.vy+=impulse*ny*b.im;
              const tx=-ny,ty=nx,vt=rvx*tx+rvy*ty-a.omega*a.r-b.omega*b.r,
                jt=clamp(-vt/(3*sum),-.30*impulse,.30*impulse);
              a.vx-=jt*tx*a.im;a.vy-=jt*ty*a.im;b.vx+=jt*tx*b.im;b.vy+=jt*ty*b.im;
              a.omega-=2*jt*a.im/a.r;b.omega-=2*jt*b.im/b.r;
              a.contact=b.contact=time;
              if(vn<-.22){a.squash=Math.max(a.squash,clamp(-vn*.073,0,.18));b.squash=Math.max(b.squash,clamp(-vn*.073,0,.18));this.stats.pairHits++}
            }
          }
          for(const b of bodies){
            if(!b.active)continue;
            // A rounded snow bowl: the inward normal naturally guides toys
            // that land near the rim toward the centre instead of freezing.
            let dx=b.x-cx,dy=b.y-cy,d=Math.hypot(dx,dy);
            if(b.entered&&dy>-.12&&d>R-b.r){
              const nx=dx/d,ny=dy/d;b.x=cx+nx*(R-b.r);b.y=cy+ny*(R-b.r);
              circleHit(b,nx,ny,Math.hypot(b.vx,b.vy)>.29?.43:.02,.40,time,'floorHits');
            }
            // The lead lamb is an anchored obstacle in the rear lane.
            // Foreground toys pass in front of it and collect at the bottom.
            // Impacts visibly nudge it, and approaching small toys tumble
            // off its rounded shape instead of passing straight through.
            if(b.entered&&!b.item.frontLane&&leadR>.025){
              dx=b.x-leadX;dy=b.y-leadY;d=Math.hypot(dx,dy);const min=leadR+b.r*.84;
              if(d<min){
                const nx=d>.00003?dx/d:(b.item.i%2?1:-1),ny=d>.00003?dy/d:0;
                b.x+=nx*(min-d)*.91;b.y+=ny*(min-d)*.91;
                const hit=circleHit(b,-nx,-ny,.46,.25,time,'leadHits');
                if(hit>.12){leadKick=clamp(leadKick+hit*.17,0,1);leadLean=clamp(leadLean-nx*hit*.18,-1,1)}
              }
            }
            // A toy initially outside the circle must be allowed to jump
            // into it. If crowded out, the snowbank gently contains it.
            if(b.y>.99){b.y=.99;b.vy=-Math.abs(b.vy)*.35;b.contact=time}
            if(b.x<-.22){b.x=-.22;b.vx=Math.abs(b.vx)*.6}
            if(b.x>1.22){b.x=1.22;b.vx=-Math.abs(b.vx)*.6}
            b.vx=clamp(b.vx,-2.8,2.8);b.vy=clamp(b.vy,-2.8,3.8);
          }
        }
        for(const b of bodies){if(!b.active)continue;const off=step*this.stride+b.item.i*STRIDE;
          this.frames[off]=b.x;this.frames[off+1]=b.y;this.frames[off+2]=b.a;
          this.frames[off+3]=b.squash;this.frames[off+4]=time-b.contact<.10?1:0;
        }
        this.lead[step*2]=leadKick;this.lead[step*2+1]=leadLean;
      }
      for(const p of this.items)if(p.cue===null)p.cue=clamp(p.spawn+.09,0,.94);
    }
    snapshot(progress){
      const f=clamp(progress)*this.steps,a=Math.min(this.steps,Math.floor(f)),b=Math.min(this.steps,a+1),q=f-a,poses=[];
      for(const p of this.items){
        const i=a*this.stride+p.i*STRIDE,j=b*this.stride+p.i*STRIDE,F=this.frames;
        if(!Number.isFinite(F[i]))continue;
        const k=Number.isFinite(F[j])?q:0;
        poses.push({p,x:lerp(F[i],F[j],k),y:lerp(F[i+1],F[j+1],k),a:lerp(F[i+2],F[j+2],k),
          sy:1-lerp(F[i+3],F[j+3],k),landed:F[i+4]>.5});
      }
      // Depth-sort: toys in front pass naturally over those higher in snow.
      poses.sort((a,b)=>(a.y+a.p.r*.3)-(b.y+b.p.r*.3));
      return {poses,leadKick:lerp(this.lead[a*2],this.lead[b*2],q),leadLean:lerp(this.lead[a*2+1],this.lead[b*2+1],q)}
    }
  }
  root.FlockPhysics=FlockPhysics;if(typeof module!=='undefined')module.exports=FlockPhysics;
})(typeof globalThis!=='undefined'?globalThis:this);
