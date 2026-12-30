const P=require('../app/src/main/assets/flock-physics.js'),assert=require('node:assert/strict');
const Sheep=require('../app/src/main/assets/sheep-engine.js');
for(const c of [8,28,42])for(const s of [1.4,2.1,3.65,5.65,8.65])for(let n=0;n<100;n++){
 const f=new P(c,s,n*16929+17),g=new P(c,s,n*16929+17);
 assert.deepEqual(f.items,g.items);
 assert.equal(f.items[0].type,'drop');assert.equal(f.items.filter(p=>p.guest).length,1);assert.ok(f.items[0].cue<.65);
 for(const p of f.items){assert.ok(Number.isFinite(p.cue)&&Number.isFinite(p.speed));}
 for(let u=0;u<=1;u+=.05)for(const z of f.snapshot(u).poses)
   for(let v of [z.x,z.y,z.ground,z.renderW,z.phase])assert.ok(Number.isFinite(v));
}
for(let n=0;n<50;n++){
 const e=Object.create(Sheep.prototype);e.layouts=new Map();e.costumeSeed=n/50;
 const sim=e.choreography(28,7),i=e.costumeIndex(28,7);
 let visible=0,frontVisible=0,actions=new Set();const guest=sim.items[i];let flipBefore=null,flipAfter=null;
 for(let t=0;t<=1;t+=.005){
   const z=sim.at(guest,t);if(!z)continue;
   actions.add(z.action);
   if(z.action==='hop'&&flipBefore===null)flipBefore=z.flip;
   if(z.action==='hop')flipAfter=z.flip;
   if(z.x>.12&&z.x<.88&&z.y>0){visible+=.005*sim.seconds;if(z.highlight)frontVisible+=.005*sim.seconds}
 }
 assert.ok(visible>.6&&visible<3.5,'guest is briefly visible, not permanent');
 assert.ok(frontVisible>.15&&frontVisible<.64,'guest only briefly comes ahead of the others');
 assert.ok(actions.has('fall')&&actions.has('land')&&actions.has('hop')&&actions.has('turn')&&!actions.has('roll'));
 assert.notEqual(flipBefore,flipAfter,'guest turns around');
 assert.equal(sim.at(sim.items[i],1),null);
 assert.equal(e.costumeIndex(28,7),i);
 assert.equal(e.layout(28,7),sim.items);
}
const a=new P(28,5.65,20),b=new P(28,5.65,21);
assert.notDeepEqual(a.items,b.items);
assert.ok(new Set(a.items.map(p=>p.ground)).size>24);
assert.ok(a.items.some((p,i)=>i>0&&p.dir===a.items[i-1].dir));
console.log('1500 seeded simulations and 50 cameo passes OK');
