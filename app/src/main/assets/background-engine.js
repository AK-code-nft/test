/* Local 2-D camera tracking and photo compositing. No network or sensor data.
 * Track textured background points on the original video (not on the cutout).
 * The source camera path is shared by preview, seeks and final export. */
(function(root){
  'use strict';
  const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)), TAU=Math.PI*2;
  const zero=t=>({t,x:0,y:0,angle:0,logScale:0,confidence:0});
  function grayFromRGBA(p){
    const g=new Uint8Array(p.length/4);
    for(let i=0,j=0;i<p.length;i+=4,j++)g[j]=(77*p[i]+150*p[i+1]+29*p[i+2])>>8;
    return g;
  }
  function allowed(mask,x,y,n){
    if(x<6||y<6||x>=n-6||y>=n-6)return false;
    if(!mask)return x<n*.24||x>n*.76||y<n*.17||y>n*.88;
    for(let dy=-5;dy<=5;dy+=5)for(let dx=-5;dx<=5;dx+=5)
      if(mask[(y+dy)*n+x+dx]>70)return false;
    return true;
  }
  function corners(g,mask,n){
    const found=[], tile=12;
    for(let y0=7;y0<n-7;y0+=tile)for(let x0=7;x0<n-7;x0+=tile){
      let best=0,bx=0,by=0;
      for(let y=y0;y<Math.min(n-7,y0+tile);y+=2)for(let x=x0;x<Math.min(n-7,x0+tile);x+=2){
        if(!allowed(mask,x,y,n))continue;
        let xx=0,xy=0,yy=0;
        for(let v=-2;v<=2;v+=2)for(let u=-2;u<=2;u+=2){
          const k=(y+v)*n+x+u, a=g[k+1]-g[k-1],b=g[k+n]-g[k-n];
          xx+=a*a;xy+=a*b;yy+=b*b;
        }
        // Minimum eigenvalue proxy: unlike plain gradient energy, rejects edges.
        const s=(xx*yy-xy*xy)/(xx+yy+1);
        if(s>best){best=s;bx=x;by=y}
      }
      if(best>55)found.push({x:bx,y:by,score:best});
    }
    found.sort((a,b)=>b.score-a.score);
    // Keep broad spatial coverage. Never let a single face edge dominate.
    const out=[];
    const quadrants=[[],[],[],[]];
    for(const f of found)quadrants[(f.x>=n/2?1:0)+(f.y>=n/2?2:0)].push(f);
    for(let i=0;i<16;i++)for(const q of quadrants){if(q[i]&&out.length<56)out.push(q[i])}
    return out;
  }
  function patch(g,x,y,n){
    const p=new Int16Array(25);let sum=0,sq=0,k=0;
    for(let j=-4;j<=4;j+=2)for(let i=-4;i<=4;i+=2){const a=g[(y+j)*n+x+i];p[k++]=a;sum+=a;sq+=a*a}
    return {p,sum,var:sq-sum*sum/25};
  }
  function corr(ref,g,x,y,n){
    let dot=0,sum=0,sq=0,k=0;
    for(let j=-4;j<=4;j+=2)for(let i=-4;i<=4;i+=2){const a=g[(y+j)*n+x+i];dot+=ref.p[k++]*a;sum+=a;sq+=a*a}
    const v=sq-sum*sum/25;
    if(v<125||ref.var<125)return -1;
    return (dot-ref.sum*sum/25)/Math.sqrt(ref.var*v);
  }
  function match(a,b,mask,p,n,r,dx,dy){
    const ref=patch(a,p.x,p.y,n);if(ref.var<180)return null;
    const px=Math.round(p.x+dx),py=Math.round(p.y+dy),candidates=[];
    let best=-1,bx=px,by=py;
    const xl=Math.max(6,px-r),xr=Math.min(n-7,px+r),yl=Math.max(6,py-r),yr=Math.min(n-7,py+r);
    // Two-pixel search, then refine at full pixel accuracy.
    for(let y=yl;y<=yr;y+=2)for(let x=xl;x<=xr;x+=2){
      if(!allowed(mask,x,y,n))continue;
      const s=corr(ref,b,x,y,n);if(s>.60)candidates.push([s,x,y]);
      if(s>best){best=s;bx=x;by=y}
    }
    let cx=bx,cy=by;
    for(let y=Math.max(6,cy-2);y<=Math.min(n-7,cy+2);y++)for(let x=Math.max(6,cx-2);x<=Math.min(n-7,cx+2);x++){
      if(!allowed(mask,x,y,n))continue;
      const s=corr(ref,b,x,y,n);if(s>best){best=s;bx=x;by=y}
    }
    if(best<.80)return null;
    let second=-1;for(const [s,x,y] of candidates)if(Math.hypot(x-bx,y-by)>4)second=Math.max(second,s);
    if(best-second<.025&&best<.975)return null;
    // Subpixel peak interpolation. Keeps small camera shakes from stair-stepping.
    function sub(l,m,h){const d=l-2*m+h;return d<-.00001?clamp(.5*(l-h)/d,-.6,.6):0}
    const sx=sub(corr(ref,b,bx-1,by,n),best,corr(ref,b,bx+1,by,n));
    const sy=sub(corr(ref,b,bx,by-1,n),best,corr(ref,b,bx,by+1,n));
    return {x:p.x,y:p.y,u:bx+sx,v:by+sy,score:best};
  }
  function fromPair(p,q){
    const x=q.x-p.x,y=q.y-p.y,u=q.u-p.u,v=q.v-p.v,d=x*x+y*y;
    if(d<18*18)return null;
    const a=(u*x+v*y)/d,b=(v*x-u*y)/d;
    return {a,b,x:p.u-a*p.x+b*p.y,y:p.v-b*p.x-a*p.y};
  }
  function fit(m,n,subject=false){
    let x=0,y=0,u=0,v=0;
    for(const p of m){x+=p.x;y+=p.y;u+=p.u;v+=p.v}const k=m.length;x/=k;y/=k;u/=k;v/=k;
    let A=0,B=0,D=0;
    for(const p of m){const X=p.x-x,Y=p.y-y,U=p.u-u,V=p.v-v;A+=X*U+Y*V;B+=X*V-Y*U;D+=X*X+Y*Y}
    const threshold=n*n*(subject?.008:.04);
    const a=D>threshold?A/D:1,b=D>threshold?B/D:0;
    return {a,b,x:u-a*x+b*y,y:v-b*x-a*y};
  }
  function valid(m,dt,n){
    if(!m)return false;
    const s=Math.hypot(m.a,m.b),r=Math.atan2(m.b,m.a),c=(n-1)/2;
    const dx=m.a*c-m.b*c+m.x-c,dy=m.b*c+m.a*c+m.y-c;
    const lim=clamp(dt*2.0,.10,.39);
    return s>Math.exp(-lim)&&s<Math.exp(lim)&&Math.abs(r)<lim&&Math.hypot(dx,dy)<n*.26;
  }
  function residual(m,p){return Math.hypot(m.a*p.x-m.b*p.y+m.x-p.u,m.b*p.x+m.a*p.y+m.y-p.v)}
  function estimate(a,b,ma,mb,n,dt,previous,subject=false){
    if(!a||!b||dt<=0||dt>.7)return null;
    const points=corners(a,ma,n).slice(0,subject?28:56),matches=[];
    const radius=Math.round(subject?clamp(7+dt*40,8,19):clamp(8+dt*47,10,26));
    const ratio=previous?clamp(dt/previous.dt,.4,2):0;
    for(const p of points){
      const m=match(a,b,mb,p,n,radius,previous?previous.dx*ratio:0,previous?previous.dy*ratio:0);
      if(m)matches.push(m);
    }
    if(matches.length<(subject?4:5))return null;
    let best=null,quality=-1;
    function evaluate(model){
      if(!valid(model,dt,n))return;
      const inliers=matches.filter(p=>residual(model,p)<2.05);
      let score=0;for(const p of inliers)score+=1.2-residual(model,p)*.17;
      if(score>quality){quality=score;best={model,inliers}}
    }
    for(const p of matches)evaluate({a:1,b:0,x:p.u-p.x,y:p.v-p.y});
    const count=matches.length;
    // Deterministic robust consensus, independent of start/seek/random choices.
    let seed=9313;
    for(let i=0;i<Math.min(190,count*(count-1)/2);i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;const j=seed%count;
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;let k=seed%count;if(k===j)k=(k+1)%count;
      evaluate(fromPair(matches[j],matches[k]));
    }
    if(!best||best.inliers.length<Math.max(subject?4:5,Math.ceil(matches.length*(subject?.55:.45))))return null;
    // At least two image regions; a tiny moving patch is not a camera.
    const spread=best.inliers.reduce((a,p)=>[Math.min(a[0],p.x),Math.max(a[1],p.x),Math.min(a[2],p.y),Math.max(a[3],p.y)],[n,0,n,0]);
    if(Math.hypot(spread[1]-spread[0],spread[3]-spread[2])<n*(subject?.17:.39))return null;
    let model=fit(best.inliers,n,subject);
    if(!valid(model,dt,n))model=best.model;
    const c=(n-1)/2,dx=model.a*c-model.b*c+model.x-c,dy=model.b*c+model.a*c+model.y-c;
    let angle=Math.atan2(model.b,model.a),logScale=Math.log(Math.hypot(model.a,model.b));
    // Suppress subpixel compression noise, not visible genuine camera movement.
    const X=Math.abs(dx)<.16?0:dx,Y=Math.abs(dy)<.16?0:dy;
    if(Math.abs(angle)<.0017)angle=0;if(Math.abs(logScale)<.0018)logScale=0;
    return {dx:X,dy:Y,angle,logScale,confidence:clamp(best.inliers.length/Math.max(10,matches.length),0,1),dt,inliers:best.inliers.length};
  }
  class MotionTrack{
    constructor(n=128){this.n=n;this.samples=[];this.previous=null;this.last=null;this.good=0;this.total=0;this.pose=zero(0)}
    add(t,g,mask){
      if(!g||g.length!==this.n*this.n||!Number.isFinite(t))return;
      if(this.last&&t<=this.last.t+.015)return;
      if(!this.last){this.pose=zero(t);this.samples.push(this.pose);this.last={t,g,mask};return}
      const dt=t-this.last.t,step=estimate(this.last.g,g,this.last.mask,mask,this.n,dt,this.previous);this.total++;
      if(step){
        this.good++;
        const a=Math.exp(step.logScale)*Math.cos(step.angle),b=Math.exp(step.logScale)*Math.sin(step.angle);
        const old=this.pose;
        this.pose={t,x:clamp(a*old.x-b*old.y+step.dx/this.n,-1.7,1.7),y:clamp(b*old.x+a*old.y+step.dy/this.n,-1.7,1.7),angle:clamp(old.angle+step.angle,-.75,.75),logScale:clamp(old.logScale+step.logScale,-.55,.55),confidence:step.confidence};this.previous=step;
      }else{this.pose={...this.pose,t,confidence:0};this.previous=null}
      this.samples.push(this.pose);this.last={t,g,mask};
    }
    finish(){
      const src=this.samples;if(!src.length)return {samples:[zero(0)],quality:0,count:0};
      // Symmetric time-based smoothing; anchor to the first recorded frame.
      const out=src.map((s,i)=>{
        let w=0,x=0,y=0,a=0,l=0;
        for(let k=i;k>=0&&s.t-src[k].t<=.21;k--){const f=Math.exp(-Math.pow((s.t-src[k].t)/.095,2));w+=f;x+=src[k].x*f;y+=src[k].y*f;a+=src[k].angle*f;l+=src[k].logScale*f}
        for(let k=i+1;k<src.length&&src[k].t-s.t<=.21;k++){const f=Math.exp(-Math.pow((s.t-src[k].t)/.095,2));w+=f;x+=src[k].x*f;y+=src[k].y*f;a+=src[k].angle*f;l+=src[k].logScale*f}
        return {t:s.t,x:x/w,y:y/w,angle:a/w,logScale:l/w,confidence:s.confidence}
      });
      const first=out[0];for(let i=out.length-1;i>=0;i--){const s=out[i];s.x-=first.x;s.y-=first.y;s.angle-=first.angle;s.logScale-=first.logScale}
      return {samples:out,quality:this.total?this.good/this.total:0,count:src.length};
    }
  }
  function poseAt(samples,t){
    if(!samples||!samples.length)return zero(t);
    if(t<=samples[0].t)return samples[0];
    if(t>=samples[samples.length-1].t)return samples[samples.length-1];
    let l=0,r=samples.length-1;while(r-l>1){let m=(r+l)>>1;if(samples[m].t<=t)l=m;else r=m}
    const a=samples[l],b=samples[r],u=clamp((t-a.t)/(b.t-a.t),0,1),lerp=k=>a[k]+(b[k]-a[k])*u;
    return {t,x:lerp('x'),y:lerp('y'),angle:lerp('angle'),logScale:lerp('logScale'),confidence:lerp('confidence')};
  }
  function geometry(w,h){const k=1/Math.min(w,h);return {w:w*k,h:h*k}}
  function effective(p,strength){return {x:p.x*strength,y:p.y*strength,angle:p.angle*strength,scale:Math.exp(p.logScale*strength)}}
  function overscan(w,h,samples,strength,zoom){
    const d=geometry(w,h);let z=Math.max(1,zoom);
    for(const sample of samples||[]){
      const p=effective(sample,strength),a=Math.cos(p.angle),b=Math.sin(p.angle),x=a*p.x+b*p.y,y=-b*p.x+a*p.y;
      z=Math.max(z,(1.012+2*Math.abs(x))/(d.w*p.scale),(1.012+2*Math.abs(y))/(d.h*p.scale));
    }
    // A very large turn has no off-photo information: limit motion rather than
    // extrapolate/crop to an unusably enlarged patch of the photograph.
    return clamp(z,1,Math.max(1.58,zoom));
  }
  function drawPhoto(ctx,image,size,pose,strength,zoom){
    const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
    if(!width||!height)return false;
    const d=geometry(width,height),p=effective(pose||zero(0),strength);
    const a=Math.cos(p.angle),b=Math.sin(p.angle),s=Math.max(zoom*p.scale,1.012);
    const mx=Math.max(0,(d.w*s-1.012)/2),my=Math.max(0,(d.h*s-1.012)/2);
    const X=clamp(a*p.x+b*p.y,-mx,mx),Y=clamp(-b*p.x+a*p.y,-my,my);
    const x=a*X-b*Y,y=b*X+a*Y;
    ctx.save();ctx.translate(size*(.5+x),size*(.5+y));ctx.rotate(p.angle);ctx.scale(s,s);
    ctx.drawImage(image,-d.w*size/2,-d.h*size/2,d.w*size,d.h*size);ctx.restore();return true;
  }
  // Register the matte to the exact picture being composited. Unlike camera
  // tracking, choose textured features from inside the person, not the room.
  function subjectMask(mask){return Uint8Array.from(mask,v=>v>=215?0:255)}
  function alignSubject(a,b,mask,n,dt){
    if(!a||!b||!mask||Math.abs(dt)>.38||Math.abs(dt)<.012)return null;
    const step=estimate(a,b,mask,new Uint8Array(n*n),n,Math.abs(dt),null,true);
    if(!step||step.inliers<4||Math.abs(step.angle)>.16||Math.abs(step.logScale)>.17||Math.hypot(step.dx,step.dy)>n*.19)return null;
    return step;
  }
  function nearestMatte(frames,t,maxGap=.30){
    if(!frames?.length||!Number.isFinite(t))return null;
    let l=0,r=frames.length-1;
    while(r-l>1){const m=(l+r)>>1;if(frames[m].t<=t)l=m;else r=m}
    const a=frames[l],b=frames[r],f=Math.abs(a.t-t)<=Math.abs(b.t-t)?a:b;
    return Math.abs(f.t-t)<=maxGap?f:null;
  }
  // Suppress colour-contaminated fringe pixels without removing fine hair.
  function refineMatte(raw,n){
    const alpha=new Uint8Array(raw.length),out=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++){
      const v=clamp((raw[i]/255-.29)/.58,0,1);
      alpha[i]=Math.round(255*v*v*(3-2*v));
    }
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const i=y*n+x,a=alpha[i];
      if(!a||a===255||x===0||y===0||x===n-1||y===n-1){out[i]=a;continue}
      const m=Math.min(alpha[i-1],alpha[i+1],alpha[i-n],alpha[i+n],a);
      out[i]=Math.round(a*.78+m*.22);
    }
    return out;
  }
  const api={MotionTrack,grayFromRGBA,estimate,poseAt,overscan,drawPhoto,zero,subjectMask,alignSubject,nearestMatte,refineMatte};
  root.BackgroundEngine=api;if(typeof module!=='undefined')module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
