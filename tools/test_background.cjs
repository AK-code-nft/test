const assert=require('node:assert/strict');
const {createCanvas}=require(process.env.CANVAS_PACKAGE||'/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/@napi-rs/canvas');
const E=require('../app/src/main/assets/background-engine.js');
const N=128,base=createCanvas(256,256),g=base.getContext('2d');
let seed=1943;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
g.fillStyle='#8496a7';g.fillRect(0,0,256,256);
for(let i=0;i<1800;i++){
 g.fillStyle='rgb('+[0,1,2].map(()=>Math.round(20+rand()*218)).join(',')+')';
 g.fillRect(rand()*256,rand()*256,2+rand()*11,2+rand()*9);
}
function frame(x,y,angle,scale,i,person=true) {
 const c=createCanvas(N,N),ctx=c.getContext('2d'),m=createCanvas(N,N),mc=m.getContext('2d');
 ctx.translate(N/2+x,N/2+y);ctx.rotate(angle);ctx.scale(scale,scale);ctx.drawImage(base,-128,-128);ctx.resetTransform();
 if(person){
  const px=N*.5+Math.sin(i*.78)*18,py=N*.6+Math.cos(i*.51)*9;
  ctx.fillStyle='#df9377';ctx.beginPath();ctx.ellipse(px,py,27,42,.2,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#281716';ctx.fillRect(px-9,py-15,4,5);ctx.fillRect(px+5,py-16,4,5);
  mc.fillStyle='white';mc.beginPath();mc.ellipse(px,py,29,44,.2,0,Math.PI*2);mc.fill();
 }
 const mask=mc.getImageData(0,0,N,N).data,alpha=new Uint8Array(N*N);
 for(let i=0;i<alpha.length;i++)alpha[i]=mask[i*4+3];
 return {gray:E.grayFromRGBA(ctx.getImageData(0,0,N,N).data),mask:alpha};
}
let start=performance.now();
function test(name,pose,limits,person=true){
 const t=new E.MotionTrack(N);for(let i=0;i<32;i++){const p=pose(i),f=frame(p.x,p.y,p.angle,p.scale,i,person);t.add(i*.1,f.gray,f.mask)}
 const r=t.finish(),p=r.samples.at(-1),q=pose(31);
 const expected={x:q.x/N,y:q.y/N,angle:q.angle,logScale:Math.log(q.scale)};
 console.log(name,{quality:r.quality,actual:{x:p.x,y:p.y,angle:p.angle,logScale:p.logScale},expected});
 for(const k of Object.keys(expected))assert.ok(Math.abs(p[k]-expected[k])<limits[k],name+' '+k+' delta '+Math.abs(p[k]-expected[k]));
 assert.ok(r.quality>.75,name+' low confidence');
 return r;
}
const lim={x:.045,y:.045,angle:.055,logScale:.055};
test('still camera / moving person',i=>({x:0,y:0,angle:0,scale:1}),{x:.02,y:.02,angle:.02,logScale:.025});
const motion=test('pan + tilt + roll + zoom',i=>({x:i*.48,y:-i*.26,angle:i*.003,scale:1+i*.003}),lim);
test('small handheld oscillation',i=>({x:Math.sin(i/6)*9,y:Math.sin(i/8)*5,angle:Math.sin(i/9)*.055,scale:1+Math.sin(i/7)*.04}),lim);
// Reconstruction at a seek uses the same stored path; no dependence on previous playback.
const p1=E.poseAt(motion.samples,1.42),p2=E.poseAt(motion.samples,1.42);assert.deepEqual(p1,p2);
// No empty pixels INSIDE a circle even with heavy camera pan, roll and zoom-out.
const photo=createCanvas(90,160),pg=photo.getContext('2d');pg.fillStyle='#fff';pg.fillRect(0,0,90,160);
const cv=createCanvas(180,180),cg=cv.getContext('2d');
const samples=[{t:0,x:0,y:0,angle:0,logScale:0},{t:1,x:.65,y:-.6,angle:.45,logScale:-.4}];
const z=E.overscan(90,160,samples,1,1.15);
E.drawPhoto(cg,photo,180,samples[1],1,z);
const im=cg.getImageData(0,0,180,180).data;let holes=0;
for(let y=0;y<180;y++)for(let x=0;x<180;x++)if(Math.hypot(x-90,y-90)<88&&im[(y*180+x)*4+3]<250)holes++;
assert.equal(holes,0);console.log('Photo covers circular aperture; tracking tests ms',Math.round(performance.now()-start));
const makeSubject=(dx,dy)=>{
  const c=createCanvas(N,N),ctx=c.getContext('2d'),m=createCanvas(N,N),mc=m.getContext('2d');
  ctx.fillStyle='#484a51';ctx.fillRect(0,0,N,N);
  ctx.save();ctx.translate(N/2+dx,N/2+dy);ctx.beginPath();ctx.ellipse(0,0,35,48,0,0,Math.PI*2);ctx.clip();ctx.drawImage(base,-70,-96,140,192);ctx.restore();
  mc.fillStyle='white';mc.beginPath();mc.ellipse(N/2+dx,N/2+dy,35,48,0,0,Math.PI*2);mc.fill();
  const data=mc.getImageData(0,0,N,N).data;return {gray:E.grayFromRGBA(ctx.getImageData(0,0,N,N).data),mask:Uint8Array.from({length:N*N},(_,i)=>data[i*4+3])};
};
const a=makeSubject(0,0),b=makeSubject(7,-4);const shift=E.alignSubject(a.gray,b.gray,E.subjectMask(a.mask),N,.11);
assert.ok(shift&&Math.abs(shift.dx-7)<1&&Math.abs(shift.dy+4)<1,'registered subject');console.log('Subject matte shift',shift);
assert.equal(E.nearestMatte([{t:0},{t:.12},{t:.24}],.095).t,.12);assert.equal(E.nearestMatte([{t:0}],.5),null);
const slight=E.refineMatte(Uint8Array.from([0,0,0,0,245,0,0,0,0]),3);assert.equal(slight[4],255);
