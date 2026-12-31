const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('app/src/main/assets/index.html','utf8'),js=fs.readFileSync('app/src/main/assets/app.js','utf8');
const panel=html.slice(html.indexOf('<div id="finalPanel"'),html.indexOf('<div id="soundPanel"'));
assert.ok(!panel.includes('type="range"'),'final panel must have no drag sliders');
for(const id of ['flockSubtab','guestSubtab','flockSettings','guestSettings','previewFinal'])assert.match(panel,new RegExp('id="'+id+'"'));
const values={},buttons=[];
for(const [id,min,max,step,value] of [['finalDuration',2,10,.5,5],['sheepCount',8,42,1,28],['sheepSize',75,145,5,100],['guestVisibility',0,200,25,100]]){
 const input=values[id]={min,max,step,value:String(value),disabled:false,events:0,dispatchEvent(e){assert.equal(e.type,'input');this.events++}};
 for(const dir of [-1,1]){
  const b={dataset:{stepTarget:id,stepDir:String(dir)},disabled:false,events:{},addEventListener(e,fn){this.events[e]=fn}};
  buttons.push(b);
 }
}
const start=js.indexOf('// Click only: no change on pointerdown'),end=js.indexOf("$('finalDuration').addEventListener",start);
assert.ok(start>=0&&end>start);
vm.runInNewContext(js.slice(start,end),{$:id=>values[id],document:{querySelectorAll:()=>buttons},clamp:(v,a,b)=>Math.min(b,Math.max(a,v)),Event:class{constructor(type){this.type=type}}});
for(let i=0;i<buttons.length;i+=2){
 const minus=buttons[i],plus=buttons[i+1],input=values[minus.dataset.stepTarget],old=Number(input.value);
 assert.deepEqual(Object.keys(minus.events),['click']);assert.deepEqual(Object.keys(plus.events),['click']);
 plus.events.click();assert.equal(Number(input.value),old+input.step);
 minus.events.click();assert.equal(Number(input.value),old);
 input.value=String(input.max);const n=input.events;plus.events.click();assert.equal(input.events,n);
 input.value=String(input.min);minus.events.click();assert.equal(input.events,n);
 plus.disabled=true;plus.events.click();assert.equal(input.events,n);
 plus.disabled=false;input.disabled=true;plus.events.click();assert.equal(input.events,n);
}
console.log('Finale controls: no sliders, tap-only adjustment, limits and locking OK');
