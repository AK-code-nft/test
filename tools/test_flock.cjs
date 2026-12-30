const P=require('../app/src/main/assets/flock-physics.js'),assert=require('node:assert/strict');
const Sheep=require('../app/src/main/assets/sheep-engine.js');
for(const c of [8,28,42])for(const s of [1.4,2.1,3.65,5.65,8.65])for(let n=0;n<100;n++){
 const f=new P(c,s,n*16929+17),g=new P(c,s,n*16929+17);
 assert.deepEqual(f.items,g.items);
 assert.equal(f.items[0].type,'run');assert.ok(f.items[0].cue<.45);
 for(const p of f.items){assert.ok(Number.isFinite(p.cue)&&Number.isFinite(p.speed));}
 for(let u=0;u<=1;u+=.05)for(const z of f.snapshot(u).poses)
   for(let v of [z.x,z.y,z.ground,z.renderW,z.phase])assert.ok(Number.isFinite(v));
}
for(let n=0;n<50;n++){
 const e=Object.create(Sheep.prototype);e.layouts=new Map();e.costumeSeed=n/50;
 const sim=e.choreography(28,7),i=e.costumeIndex(28,7);
 let visible=0;for(let t=0;t<=1;t+=.005){const z=e.guestPose(sim,i,t);if(z&&z.x>.15&&z.x<.85)visible+=.005*sim.seconds}
 assert.ok(visible>.5,'guest must pass within the circle');
 assert.equal(e.costumeIndex(28,7),i);
 assert.equal(e.layout(28,7),sim.items);
}
const a=new P(28,5.65,20),b=new P(28,5.65,21);
assert.notDeepEqual(a.items,b.items);
assert.ok(new Set(a.items.map(p=>p.ground)).size>24);
assert.ok(a.items.some((p,i)=>i>0&&p.dir===a.items[i-1].dir));
console.log('1500 seeded simulations and 50 cameo passes OK');
