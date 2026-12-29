// Offline transient selection. One feature triple per 5 ms of original audio.
(function(root){
  const db=v=>v*80/255-80;
  function detect(bytes){
    const n=Math.floor(bytes.length/3),rms=new Float32Array(n),peak=new Float32Array(n),sharp=new Float32Array(n);
    for(let i=0;i<n;i++){rms[i]=db(bytes[3*i]);peak[i]=db(bytes[3*i+1]);sharp[i]=bytes[3*i+2]/127.5}
    const found=[];
    for(let i=2;i<n-2;i++){
      if(peak[i]<-63||peak[i]<peak[i-1]||peak[i]<peak[i+1]||rms[i]<-67)continue;
      let baseline=-80, samples=[];
      for(let j=Math.max(0,i-35);j<i-3;j++)samples.push(rms[j]);
      if(samples.length){samples.sort((a,b)=>a-b);baseline=samples[Math.floor(samples.length*.55)]}
      let preceding=-80;for(let j=Math.max(0,i-6);j<i-1;j++)preceding=Math.max(preceding,rms[j]);
      const rise=rms[i]-baseline,attack=rms[i]-preceding,crest=peak[i]-rms[i];
      let tail=-80;for(let j=i+8;j<Math.min(n,i+22);j++)tail=Math.max(tail,rms[j]);
      const decay=rms[i]-tail;
      // The short rise, abrupt fall, crest and high-frequency component jointly
      // distinguish a snap from most sustained vowels/normal room noise.
      if(rise<7||sharp[i]<.16||crest<2||Math.max(attack,decay)<4)continue;
      const score=rise*.75+Math.max(-8,attack)*.55+Math.max(-10,Math.min(22,decay))*.45+sharp[i]*13+Math.min(crest,20)*.4+Math.max(0,(peak[i]+55))*.15;
      let onset=i;
      while(onset>Math.max(0,i-8)&&rms[onset-1]>baseline+5&&rms[onset-1]>rms[i]-18)onset--;
      found.push({time:onset*.005,score,peak:peak[i]});
    }
    found.sort((a,b)=>b.score-a.score);
    const candidates=[];
    for(const c of found){if(candidates.every(p=>Math.abs(p.time-c.time)>.18)){candidates.push(c);if(candidates.length>=20)break}}
    return {candidates,peaks:peak};
  }
  function select(candidates,sensitivity){
    const threshold=48-clamp(sensitivity,0,100)*.3;
    return candidates.filter(c=>c.score>=threshold).slice(0,5);
  }
  function clamp(x,a,b){return Math.max(a,Math.min(b,x))}
  root.SnapEngine={detect,select};if(typeof module!=='undefined')module.exports=root.SnapEngine;
})(typeof globalThis!=='undefined'?globalThis:this);
