/* A self-contained, deterministic plush-sheep finale. Original video continues
   playing; only the person's mask receives a locally reconstructed backdrop. */
(function(root){
  const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n)),lerp=(a,b,t)=>a+(b-a)*t;
  function smooth(a,b,t){t=clamp((t-a)/(b-a));return t*t*(3-2*t)}
  function rng(seed){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}}
  const BG=96;
  class SheepEngine {
    constructor(size,sprite,makeCanvas=()=>document.createElement('canvas')){
      this.size=size;this.sprite=sprite;
      const make=(w,h=w)=>{const c=makeCanvas();c.width=w;c.height=h;return c};
      this.scene=make(BG);this.mask=make(BG);this.patch=make(BG);
      this.sceneCtx=this.scene.getContext('2d',{willReadFrequently:true});this.maskCtx=this.mask.getContext('2d',{willReadFrequently:true});this.patchCtx=this.patch.getContext('2d');
      this.puff=make(128);const p=this.puff.getContext('2d');const r=rng(9134);
      // Overlapping soft, slightly uneven cotton snow puffs.
      for(let i=0;i<18;i++){
        const a=r()*Math.PI*2,d=Math.sqrt(r())*28,x=64+Math.cos(a)*d,y=64+Math.sin(a)*d,s=22+r()*19;
        const g=p.createRadialGradient(x,y,1,x,y,s);g.addColorStop(0,'rgba(255,255,255,.92)');g.addColorStop(.4,'rgba(244,249,255,.77)');g.addColorStop(.72,'rgba(218,234,248,.26)');g.addColorStop(1,'rgba(215,232,248,0)');
        p.fillStyle=g;p.fillRect(x-s,y-s,s*2,s*2)
      }
      this.shadow=make(96,36);const sc=this.shadow.getContext('2d');sc.save();sc.scale(1,36/96);const g=sc.createRadialGradient(48,48,1,48,48,48);g.addColorStop(0,'rgba(22,25,30,.42)');g.addColorStop(1,'rgba(22,25,30,0)');sc.fillStyle=g;sc.fillRect(0,0,96,96);sc.restore();
      this.burst=Array.from({length:135},()=>{const a=r()*Math.PI*2;return {a,d:.15+r()*.7,s:1+r()*7,life:.55+r()*.45,delay:r()*.12,rot:r()*6.28}});
      this.layouts=new Map();this.reset();
    }
    reset(){this.anchor=null;this.patchOK=false;this.patchTime=-100;this.patchVideo=null}
    ready(){return !!(this.sprite&&(this.sprite.naturalWidth||this.sprite.width)>0&&this.sprite.complete!==false)}
    // Fill only the silhouette. Use neighboring visible background at low
    // resolution, then soften the reconstructed pixels. No remote AI / no
    // claim to recover the genuinely hidden background.
    prepare(video,mask,mirror,sec,drawCropped){
      if(!mask||!video||!drawCropped){this.patchOK=false;return false}
      if(this.patchVideo===video&&Math.abs(sec-this.patchTime)<.085&&this.patchOK)return true;
      this.patchVideo=video;this.patchTime=sec;
      try{
        const m=this.maskCtx,s=this.sceneCtx,n=BG*BG;
        m.clearRect(0,0,BG,BG);m.drawImage(mask,0,0,BG,BG);
        const md=m.getImageData(0,0,BG,BG).data;
        const alpha=new Uint8Array(n),grown=new Uint8Array(n);
        let x0=BG,y0=BG,x1=-1,y1=-1,area=0;
        for(let i=0;i<n;i++){alpha[i]=md[i*4+3];if(alpha[i]>135){const x=i%BG,y=(i/BG)|0;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);area++}}
        if(area<n*.015||area>n*.98){this.patchOK=false;return false}
        if(!this.anchor){
          this.anchor={x:clamp((x0+x1+1)/(2*BG),.29,.71),y:clamp((y0+y1+1)/(2*BG),.44,.72),w:clamp(Math.max((x1-x0+1)/BG,(y1-y0+1)/BG*.88,.56),.56,.86),height:clamp((y1-y0+1)/BG,.42,.98)}
        }
        // Slight dilation removes the original person's edge without affecting
        // the rest of the scene; a feathered boundary keeps it subtle.
        for(let y=0;y<BG;y++)for(let x=0;x<BG;x++){
          let max=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(xx>=0&&xx<BG&&yy>=0&&yy<BG)max=Math.max(max,alpha[yy*BG+xx])}
          grown[y*BG+x]=max;
        }
        s.clearRect(0,0,BG,BG);if(!drawCropped(s,video,BG,mirror)){this.patchOK=false;return false}
        const scene=s.getImageData(0,0,BG,BG).data,nearest=new Int32Array(n).fill(-1),queue=new Int32Array(n);
        let head=0,tail=0;
        for(let i=0;i<n;i++)if(grown[i]<36){nearest[i]=i;queue[tail++]=i}
        if(!tail){this.patchOK=false;return false}
        const visit=(j,from)=>{if(nearest[j]===-1){nearest[j]=nearest[from];queue[tail++]=j}};
        while(head<tail){
          const i=queue[head++],x=i%BG,y=(i/BG)|0;
          if(x>0)visit(i-1,i);if(x<BG-1)visit(i+1,i);if(y>0)visit(i-BG,i);if(y<BG-1)visit(i+BG,i);
        }
        let rgb=new Float32Array(n*3),tmp=new Float32Array(n*3);
        for(let i=0;i<n;i++){const j=nearest[i]*4;for(let c=0;c<3;c++)rgb[i*3+c]=scene[j+c]}
        for(let pass=0;pass<6;pass++){
          for(let y=0;y<BG;y++)for(let x=0;x<BG;x++){
            const i=y*BG+x;
            for(let c=0;c<3;c++){
              if(grown[i]<36){tmp[i*3+c]=rgb[i*3+c];continue}
              let v=rgb[i*3+c]*2,k=2;
              if(x>0){v+=rgb[(i-1)*3+c];k++}if(x<BG-1){v+=rgb[(i+1)*3+c];k++}if(y>0){v+=rgb[(i-BG)*3+c];k++}if(y<BG-1){v+=rgb[(i+BG)*3+c];k++}
              tmp[i*3+c]=v/k
            }
          }
          const q=rgb;rgb=tmp;tmp=q
        }
        const data=this.patchCtx.createImageData(BG,BG);
        for(let i=0;i<n;i++){for(let c=0;c<3;c++)data.data[i*4+c]=rgb[i*3+c];data.data[i*4+3]=255*smooth(.06,.68,grown[i]/255)}
        this.patchCtx.putImageData(data,0,0);this.patchOK=true;return true;
      }catch(e){this.patchOK=false;return false}
    }
    backdrop(target,video,mask,mirror,sec,u,drawCropped){
      if(!this.ready()||u<=0)return false;
      const ok=this.prepare(video,mask,mirror,sec,drawCropped);
      if(ok&&u>.075){target.save();target.globalAlpha=smooth(.075,.22,u);target.imageSmoothingEnabled=true;target.drawImage(this.patch,0,0,this.size,this.size);target.restore()}
      return ok;
    }
    layout(count){
      count=Math.round(clamp(count,8,42));if(this.layouts.has(count))return this.layouts.get(count);
      const r=rng(723+count),rows=[{n:9,y:.92,w:.19},{n:8,y:.81,w:.18},{n:7,y:.70,w:.17},{n:6,y:.60,w:.165},{n:6,y:.50,w:.15},{n:6,y:.42,w:.14}];
      const items=[];
      for(let row=0;row<rows.length&&items.length<count;row++){
        const spec=rows[row],n=Math.min(spec.n,count-items.length),half=Math.min(.40,Math.sqrt(Math.max(.02,.25-(spec.y-.5)**2))-.04)*(row>2?.82:1);
        // Slightly off-center and staggered rows make a mound, not a grid.
        for(let j=0;j<n;j++){
          const x=.5+((n===1?0:j/(n-1)*2-1)*half)+(r()-.5)*.045;
          items.push({x,y:spec.y+(r()-.5)*.065,w:spec.w*(.77+r()*.51),a:(r()-.5)*1.05,fromX:clamp(x+(r()-.5)*.48,.06,.94),fromRot:(r()-.5)*6.6,flip:r()<.5,depth:row,spawn:0,duration:0});
        }
      }
      for(let i=0;i<items.length;i++){
        items[i].spawn=.19+(i/Math.max(1,items.length-1))*.53+r()*.018;
        items[i].duration=.18+r()*.075;
      }
      this.layouts.set(count,items);return items
    }
    toy(ctx,x,y,w,a,flip,opacity=1,scaleY=1,shadow=true){
      if(opacity<=0||w<=0)return;
      const h=w*(this.sprite.height||this.sprite.naturalHeight)/(this.sprite.width||this.sprite.naturalWidth);
      ctx.save();ctx.globalAlpha=clamp(opacity);
      if(shadow)ctx.drawImage(this.shadow,x-w*.44,y+h*.32,w*.88,h*.24);
      ctx.translate(x,y);ctx.rotate(a);ctx.scale(flip?-1:1,scaleY);ctx.drawImage(this.sprite,-w/2,-h/2,w,h);ctx.restore()
    }
    cloud(ctx,x,y,w,alpha){
      if(alpha<=0)return;ctx.save();ctx.globalAlpha=clamp(alpha);ctx.drawImage(this.puff,x-w/2,y-w/2,w,w);ctx.restore()
    }
    draw(target,u,count,patchOK){
      if(!this.ready()||u<=0)return;
      const N=this.size,a=this.anchor||{x:.5,y:.60,w:.80,height:.78};
      const x=a.x*N,y=a.y*N;
      // The localized snowy burst conceals the transition, then dissipates.
      const flash=smooth(0,.085,u)*(1-smooth(.16,.42,u));
      if(!patchOK&&u>.09){const hold=smooth(.09,.24,u);this.cloud(target,x,y,a.w*N*1.35,hold*.91);this.cloud(target,x,y+a.height*N*.22,a.w*N*1.18,hold*.83)}
      const transform=smooth(.125,.33,u);
      if(transform>0){
        const scale=.53+.47*transform+Math.sin(transform*Math.PI)*.11;
        this.toy(target,x,clamp(a.y,.49,.70)*N,a.w*N*scale,(1-transform)*-.13,false,transform,1,true)
      }
      // A falling object follows gravity, spins, rebounds once and settles.
      const settled=[],falling=[];
      for(const p of this.layout(count)){
        const t=(u-p.spawn)/p.duration;if(t<=0)continue;
        if(t>=1){settled.push(p);continue}
        falling.push({p,t})
      }
      for(const p of settled)this.toy(target,p.x*N,p.y*N,p.w*N,p.a,p.flip,1,1,true);
      for(const {p,t} of falling){
        let px,py,angle,sy=1;
        if(t<.78){
          const g=t/.78;px=lerp(p.fromX,p.x,g);py=lerp(-.22,p.y,g*g);angle=lerp(p.fromRot,p.a,g);
        }else{
          const q=(t-.78)/.22;px=p.x+Math.sin(q*Math.PI)*.017;py=p.y-Math.sin(q*Math.PI)*.047*(1-q*.5);angle=p.a+Math.sin(q*Math.PI)*.21;sy=1-.12*Math.sin(q*Math.PI)
        }
        this.toy(target,px*N,py*N,p.w*N,angle,p.flip,1,sy,t>.78)
      }
      if(flash>0){
        this.cloud(target,x,y,a.w*N*1.6,flash);
        this.cloud(target,x-a.w*N*.28,y-a.height*N*.1,a.w*N*.95,flash*.82);
        this.cloud(target,x+a.w*N*.28,y+a.height*N*.14,a.w*N,flash*.82);
      }
      if(u<.55){
        target.save();target.fillStyle='#f9fcff';
        for(const p of this.burst){
          const t=clamp((u-p.delay)/(.46*p.life));if(t<=0||t>=1)continue;
          const d=p.d*N*(.09+.91*t),opacity=smooth(0,.09,t)*(1-smooth(.42,1,t));
          const px=x+Math.cos(p.a)*d,py=y+Math.sin(p.a)*d+.10*N*t*t;
          target.globalAlpha=opacity*.93;
          target.beginPath();target.ellipse(px,py,p.s*(1+t*.4),p.s*.68,p.rot,0,Math.PI*2);target.fill()
        }
        target.restore()
      }
    }
  }
  root.SheepEngine=SheepEngine;if(typeof module!=='undefined')module.exports=SheepEngine;
})(typeof globalThis!=='undefined'?globalThis:this);
