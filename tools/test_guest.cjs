const assert=require('node:assert/strict');
const P=require('../app/src/main/assets/flock-physics.js');
const Sheep=require('../app/src/main/assets/sheep-engine.js');
const Audio=require('../app/src/main/assets/sound-engine.js');
for(const s of [1.4,3.65,5.65,8.65])for(let n=0;n<20;n++){
  const seed=n*12379+11,base=new P(28,s,seed),normal=base.items.slice(1);
  let prev=0;
  for(const factor of [.25,.5,1,1.5,2]){
    const life=P.guestDuration(s,factor);
    assert.ok(life>=prev && life<=s*.98+.0001);prev=life;
    for(const plan of ['auto','far','middle','front']){
      const f=new P(28,s,seed,{factor,plan}),p=f.items[0];
      assert.deepEqual(f.items.slice(1),normal,'other sheep remain unchanged');
      assert.equal(p.guestLife,life);
      let seen=0,highlight=0;
      const actions=new Set();
      for(let k=0;k<=200;k++){
        const z=f.at(p,k/200);if(!z)continue;
        [z.x,z.y,z.ground,z.renderW,z.phase].forEach(v=>assert.ok(Number.isFinite(v)));
        actions.add(z.action);
        if(z.x>.1&&z.x<.9&&z.y>0){seen++;if(z.highlight)highlight++;}
      }
      assert.ok(seen>0);
      assert.ok(actions.has('fall')&&actions.has('hop')&&actions.has('turn'));
      if(plan==='far'||plan==='middle')assert.equal(highlight,0);
      if(plan==='front')assert.equal(highlight,seen);
      assert.ok(f.at(p,1)===null);
      assert.equal(Audio.makeBleats({finalOn:true,finalDuration:s+1.35,finalSweep:1.35,finalStart:0,layout:f.items}).length,29);
    }
  }
  for(const [a,b] of [['far','middle'],['middle','front']]){
    const aa=new P(28,s,seed,{plan:a}).items[0],bb=new P(28,s,seed,{plan:b}).items[0];
    assert.ok(aa.ground<bb.ground&&aa.w<bb.w);
  }
  const off=new P(28,s,seed,{factor:0,plan:'front'});assert.equal(off.items[0].guestEnabled,false);assert.equal(off.items[0].guestPlan,'auto');
  assert.deepEqual(off.items.slice(1),normal);
}
const e=Object.create(Sheep.prototype);e.layouts=new Map();e.costumeSeed=.51;
e.altSprite={width:10};e.santaSprite={width:20};
e.setGuestOptions('black',1,'auto');const old=e.choreography(28,7);
assert.equal(e.guestImage(),e.altSprite);
e.setGuestOptions('santa',1,'auto');assert.equal(e.guestImage(),e.santaSprite);assert.equal(e.choreography(28,7),old);
e.setGuestOptions('santa',2,'front');assert.notEqual(e.choreography(28,7),old);
e.setGuestOptions('santa',0,'front');assert.equal(e.costumeIndex(28,7),-1);
console.log('1600 cameo setting simulations, hat selection, disabled mode, depth and sound cues OK');
