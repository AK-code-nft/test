'use strict';
const $=id=>document.getElementById(id);
const canvas=$('canvas'), ctx=canvas.getContext('2d',{alpha:false}), source=$('source'), imported=$('importSource'), result=$('result'), rim=$('rim');
const start=$('start'), flip=$('flip'), mic=$('mic'), density=$('density'), background=$('background'), timer=$('timer'), status=$('status');
const SIZE=720, MAX_MS=60000, BGSIZE=360;
let cameraStream=null, facing='user', micEnabled=true, state='idle', mode=null, recorder=null, recordingStream=null, chunks=[], file=null, fileURL=null, importURL=null, importDuration=0, captureLimit=MAX_MS, startedAt=0, stopDeadline=null, animation=0, lastFrame=performance.now();
let audioContext=null, importAudioNode=null, importAudioDestination=null, requestedVideo=0;
let triggerMode='auto', selectedSnowTime=0, editorPlaying=false, effectStartTime=null, previewAudioConnected=false;
const clamp=(v,min=0,max=1)=>Math.min(max,Math.max(min,v));
function smoothstep(a,b,x){const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
function elapsedSeconds(){return mode==='import'?clamp(imported.currentTime,0,captureLimit/1000):Math.max(0,(performance.now()-startedAt)/1000)}
function effectAt(time,onset){return onset===null?0:smoothstep(onset,onset+.74,time)}
function setTriggerMode(m){
  triggerMode=m;syncTimeline();
}
function syncTimeline(){
  const time=mode==='import'?clamp(imported.currentTime,0,captureLimit/1000):0;
  $('timeline').value=time;$('timelineTime').textContent=fmtTime(time)+' / '+fmtTime(Math.ceil(captureLimit/1000));
  $('snowTime').value=selectedSnowTime;$('triggerTime').textContent=triggerMode==='manual'?fmtFine(selectedSnowTime):'По щелчку';
  $('manualTimeBox').hidden=triggerMode!=='manual';
  $('autoMode').classList.toggle('selected',triggerMode==='auto');$('manualMode').classList.toggle('selected',triggerMode==='manual');
  $('autoMode').setAttribute('aria-pressed',String(triggerMode==='auto'));$('manualMode').setAttribute('aria-pressed',String(triggerMode==='manual'));
  $('sensitivity').disabled=state!=='ready'||triggerMode==='manual';
  $('playPreview').textContent=editorPlaying?'Ⅱ Пауза':'▶ Смотреть';
}
function fmtFine(sec){return fmtTime(sec)+'.'+Math.floor((sec-Math.floor(sec))*10+.0001)}
function stopEditor(){
  editorPlaying=false;imported.pause();imported.muted=true;
  if(previewAudioConnected&&importAudioNode&&audioContext){try{importAudioNode.disconnect(audioContext.destination)}catch{}}
  previewAudioConnected=false;
}
function seekEditor(t){if(state!=='ready'||mode!=='import')return;imported.currentTime=clamp(t,0,captureLimit/1000);segmentedMaskReady=false;syncTimeline()}
function configureTimeline(){
  const len=captureLimit/1000;
  $('timeline').max=len;$('snowTime').max=Math.max(0,len-.05);$('snowTimeMax').textContent=fmtTime(Math.ceil(len));
  selectedSnowTime=0;triggerMode='auto';editorPlaying=false;syncTimeline();
}
function updateMaskTip(){const el=$('focusTip');const msg=segmentedMaskReady?'Снег позади человека — по контуру всего тела.':segmentFailed?'Отделение фона недоступно: метель без маски, без ореола.':'Отделяю человека от фона…';if(el.textContent!==msg)el.textContent=msg;}

const bgCanvas=document.createElement('canvas');bgCanvas.width=bgCanvas.height=BGSIZE;
const bgCtx=bgCanvas.getContext('2d');
// Everything runs inside the local app: no microphone samples or frames leave the device.
let triggerAt=null, previewEnabled=false, snapCtx=null, snapInput=null, snapAnalyser=null, snapGain=null, snapBaseline=.005, snapTimeSamples=null, snapFreqSamples=null;
let segmentedMaskReady=false, segmentBusy=false, segmenter=null, segmentLast=0, segmentFailed=false;
const segInput=document.createElement('canvas'), segMask=document.createElement('canvas');segInput.width=segInput.height=segMask.width=segMask.height=BGSIZE;
const segInputCtx=segInput.getContext('2d'), segMaskCtx=segMask.getContext('2d',{willReadFrequently:true});
let segmentJob=null;
function normalizeMask(mask){
  segMaskCtx.clearRect(0,0,BGSIZE,BGSIZE);segMaskCtx.drawImage(mask,0,0,BGSIZE,BGSIZE);
  const data=segMaskCtx.getImageData(0,0,BGSIZE,BGSIZE),p=data.data;
  let minA=255,maxA=0;
  for(let i=3;i<p.length;i+=64){minA=Math.min(minA,p[i]);maxA=Math.max(maxA,p[i])}
  const useAlpha=maxA-minA>20;
  let foreground=0;
  for(let i=0;i<p.length;i+=4){
    const v=(useAlpha?p[i+3]:Math.max(p[i],p[i+1],p[i+2]))/255;
    const a=Math.round(255*smoothstep(.22,.86,v));
    p[i]=p[i+1]=p[i+2]=255;p[i+3]=a;
    foreground+=a/255;
  }
  if(foreground< BGSIZE*BGSIZE*.005||foreground>BGSIZE*BGSIZE*.995)return false;
  segMaskCtx.putImageData(data,0,0);return true;
}
function initSegmentation(){
  if(segmenter||segmentFailed)return;if(!window.SelfieSegmentation){segmentFailed=true;return}
  try{
    segmenter=new window.SelfieSegmentation({locateFile:file=>'segmentation/'+file});
    segmenter.setOptions({modelSelection:1});
    segmenter.onResults(r=>{
      if(!r.segmentationMask||!segmentJob||segmentJob.request!==requestedVideo)return;
      if(mode==='import'&&Math.abs(imported.currentTime-segmentJob.time)>.60)return;
      try{segmentedMaskReady=normalizeMask(r.segmentationMask)}catch(e){segmentFailed=true;segmentedMaskReady=false}
    });
  }catch(e){segmentFailed=true;segmenter=null}
}
function updateSegmentation(video,mirror,now){
  if(!segmenter||segmentFailed||segmentBusy||now-segmentLast<90||!video||video.readyState<2)return;
  segmentLast=now;segInputCtx.clearRect(0,0,BGSIZE,BGSIZE);if(!drawCropped(segInputCtx,video,BGSIZE,mirror))return;
  segmentBusy=true;segmentJob={request:requestedVideo,time:video.currentTime};
  segmenter.send({image:segInput}).catch(()=>{segmentFailed=true;segmentedMaskReady=false}).finally(()=>{segmentBusy=false});
}
function activateSnow(manual=false){
  if(effectStartTime!==null||state!=='recording')return;
  effectStartTime=elapsedSeconds();triggerAt=performance.now();
  if(manual){triggerMode='manual';selectedSnowTime=effectStartTime}
  $('snapInfo').textContent=manual?'Снег включён вручную':'Щелчок распознан — снег пошёл!';
  $('manualSnow').textContent='❄ Метель включена · '+fmtFine(effectStartTime);$('manualSnow').disabled=true;
}
function resetTrigger(){
  triggerAt=null;effectStartTime=null;previewEnabled=false;snapBaseline=.005;
  $('snapInfo').textContent=triggerMode==='manual'?'Метель запланирована на '+fmtFine(selectedSnowTime):'Ждём щелчок на видео…';
  $('manualSnow').disabled=false;$('manualSnow').textContent='❄ Включить метель сейчас';
}
function releaseSnap(){
  try{if(snapInput&&snapAnalyser)snapInput.disconnect(snapAnalyser)}catch{}
  try{if(snapAnalyser)snapAnalyser.disconnect()}catch{}
  try{if(snapGain)snapGain.disconnect()}catch{}
  if(snapCtx&&snapCtx!==audioContext)snapCtx.close().catch(()=>{});
  snapCtx=snapInput=snapAnalyser=snapGain=null;
}
async function armSnap(importMode){
  releaseSnap();
  if(!micEnabled)return false;
  try{
    const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return false;
    if(importMode){if(!audioContext||!importAudioNode)return false;snapCtx=audioContext;snapInput=importAudioNode}
    else{if(!cameraStream||!cameraStream.getAudioTracks().length)return false;snapCtx=new Ctx();snapInput=snapCtx.createMediaStreamSource(cameraStream)}
    await snapCtx.resume();
    snapAnalyser=snapCtx.createAnalyser();snapAnalyser.fftSize=1024;snapAnalyser.smoothingTimeConstant=0;
    snapGain=snapCtx.createGain();snapGain.gain.value=0;snapInput.connect(snapAnalyser);snapAnalyser.connect(snapGain);snapGain.connect(snapCtx.destination);
    snapTimeSamples=new Float32Array(snapAnalyser.fftSize);snapFreqSamples=new Float32Array(snapAnalyser.frequencyBinCount);return true;
  }catch(e){releaseSnap();return false}
}
function detectSnap(now){
  if(triggerMode!=='auto'||!snapAnalyser||state!=='recording'||effectStartTime!==null||now-startedAt<350)return;
  snapAnalyser.getFloatTimeDomainData(snapTimeSamples);snapAnalyser.getFloatFrequencyData(snapFreqSamples);
  let squares=0,peak=0,diff=0,prev=snapTimeSamples[0]||0;
  for(const sample of snapTimeSamples){const a=Math.abs(sample);peak=Math.max(peak,a);squares+=sample*sample;const d=sample-prev;diff+=d*d;prev=sample}
  const rms=Math.sqrt(squares/snapTimeSamples.length),sharp=Math.sqrt(diff/snapTimeSamples.length)/(rms+.0001);
  let high=0,total=0;
  for(let i=1;i<snapFreqSamples.length;i++){const hz=i*snapCtx.sampleRate/snapAnalyser.fftSize;const energy=10**(Math.max(-110,snapFreqSamples[i])/10);if(hz>250&&hz<9000)total+=energy;if(hz>=1700&&hz<9000)high+=energy}
  const sense=Number($('sensitivity').value)/100;
  const rmsGate=Math.max(.005+(1-sense)*.012,snapBaseline*(2.1+(1-sense)*3.2));
  if(peak>.025+(1-sense)*.075&&rms>rmsGate&&peak/(rms+.0001)>2.35&&sharp>.38&&(high/(total+1e-10))>.15+(1-sense)*.14)activateSnow(false);
  else snapBaseline=snapBaseline*.985+Math.min(rms,.035)*.015;
}
// Repeatable, depth-separated atmospheric snowfall. The pattern is tied to
// the source timestamp (not UI/processing wall time), so scrubbing is predictable.
function rng(seed){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}}
const random=rng(122967), snowAtlas=Array.from({length:3},(_,layer)=>Array.from({length:8},()=>makeSnowTexture(layer)));
function makeSnowTexture(layer){
  const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d');
  // Irregular ice grains, softened according to depth, never star icons.
  const blur=layer===2?5:layer===0?2.2:.9;g.filter='blur('+blur+'px)';
  for(let i=0;i<9;i++){
    const x=32+(random()-.5)*17,y=32+(random()-.5)*15,r=3+random()*11;
    g.globalAlpha=.25+random()*.45;g.fillStyle='#f3f8ff';g.beginPath();g.ellipse(x,y,r,r*(.5+random()*.45),random()*Math.PI,0,Math.PI*2);g.fill();
  }
  g.globalAlpha=1;return c;
}
const layers=[
  {count:410,size:[2.0,6.0],speed:[36,85],alpha:[.23,.62],drift:[65,150]},
  {count:155,size:[4.0,10.5],speed:[100,200],alpha:[.38,.86],drift:[120,260]},
  {count:32,size:[9,27],speed:[200,380],alpha:[.30,.66],drift:[230,430]}
];
const particles=layers.map((l,layer)=>Array.from({length:l.count},()=>{
  const between=([a,b])=>a+random()*(b-a);
  return {x:random()*(SIZE+220)-110,y:random()*(SIZE+220)-110,size:between(l.size),speed:between(l.speed),
    drift:between(l.drift),alpha:between(l.alpha),phase:random()*Math.PI*2,wobble:6+random()*35,
    variant:Math.floor(random()*8),rotation:random()*Math.PI,spin:(random()-.5)*.8};
}));
function wrap(v){const span=SIZE+220;return ((v+110)%span+span)%span-110}
function drawLayer(g,layer,sec,strength,countMultiplier=1,scale=1){
  if(strength<=0)return;
  const list=particles[layer],count=Math.min(list.length,Math.round(list.length*strength*countMultiplier));
  const wind=28*Math.sin(sec*.7)+13*Math.sin(sec*1.6);
  for(let i=0;i<count;i++){
    const p=list[i],gust=Math.sin(sec*1.45+p.phase);
    const x=wrap(p.x+p.drift*sec+wind+p.wobble*gust),y=wrap(p.y+p.speed*sec+p.wobble*.64*Math.sin(sec*1.1+p.phase));
    const ang=Math.atan2(p.speed,p.drift),stretch=1+(layer===0?.8:layer===1?1.18:1.55)*(p.drift/300+.35);
    const size=p.size*scale,alpha=p.alpha*Math.min(1,strength*2);
    g.save();g.translate(x*scale,y*scale);g.rotate(ang+p.rotation*.16+.12*gust);
    g.globalAlpha=alpha;g.drawImage(snowAtlas[layer][p.variant],-size*stretch,-size,size*2*stretch,size*2);g.restore();
  }
}
// Precompute a low-contrast, horizontally elongated powder cloud texture.
const driftFog=document.createElement('canvas');driftFog.width=720;driftFog.height=360;
const fog=driftFog.getContext('2d');
for(let i=0;i<48;i++){
  const x=random()*720,y=random()*360,r=30+random()*85;
  fog.save();fog.translate(x,y);fog.scale(2.6,.65);const grad=fog.createRadialGradient(0,0,0,0,0,r);
  grad.addColorStop(0,'rgba(218,229,239,'+(.025+random()*.065)+')');grad.addColorStop(1,'rgba(218,229,239,0)');
  fog.fillStyle=grad;fog.fillRect(-r,-r,r*2,r*2);fog.restore();
}
function drawCropped(target,video,size,mirror=false){
  if(!video||video.readyState<2||!video.videoWidth)return false;
  const sw=video.videoWidth,sh=video.videoHeight,crop=Math.min(sw,sh), sx=(sw-crop)/2,sy=(sh-crop)/2;
  target.save();if(mirror){target.translate(size,0);target.scale(-1,1)}
  target.drawImage(video,sx,sy,crop,crop,0,0,size,size);target.restore();
  return true;
}
function weatherBackground(sec,effect,amount){
  const t=Number(background.value)/100*effect;if(t<=0)return;
  const g=bgCtx,scale=BGSIZE/SIZE;
  g.clearRect(0,0,BGSIZE,BGSIZE);
  // A veil of suspended snow, not a head-centered gradient or a fake aperture.
  // Never apply artificial circular masking if ML segmentation is unavailable.
  g.fillStyle='rgba(185,205,219,'+(segmentedMaskReady?.58*t:.09*t)+')';g.fillRect(0,0,BGSIZE,BGSIZE);
  const offset=((sec*48)%BGSIZE+BGSIZE)%BGSIZE;
  g.save();g.globalAlpha=(segmentedMaskReady?.85:.30)*t;
  g.drawImage(driftFog,offset-BGSIZE,0,BGSIZE,BGSIZE);g.drawImage(driftFog,offset,0,BGSIZE,BGSIZE);g.restore();
  if(segmentedMaskReady){
    drawLayer(g,0,sec,amount*t,1,scale);
    drawLayer(g,1,sec,amount*t,.74,scale);
    g.save();g.globalCompositeOperation='destination-out';g.drawImage(segMask,0,0,BGSIZE,BGSIZE);g.restore();
  }
  ctx.drawImage(bgCanvas,0,0,SIZE,SIZE);
}
function draw(now){
  lastFrame=now;
  const activeVideo=mode==='import'?imported:mode==='camera'&&cameraStream?source:null, mirror=mode==='camera'&&facing==='user';
  ctx.fillStyle='#101522';ctx.fillRect(0,0,SIZE,SIZE);
  ctx.save();ctx.beginPath();ctx.arc(SIZE/2,SIZE/2,SIZE/2,0,Math.PI*2);ctx.clip();
  const drawn=drawCropped(ctx,activeVideo,SIZE,mirror);
  if(!drawn){const g=ctx.createRadialGradient(320,270,5,320,270,530);g.addColorStop(0,'#2d4d70');g.addColorStop(1,'#101522');ctx.fillStyle=g;ctx.fillRect(0,0,SIZE,SIZE)}
  if(drawn)updateSegmentation(activeVideo,mirror,now);
  if(state==='recording'&&triggerMode==='manual'&&effectStartTime===null&&elapsedSeconds()>=selectedSnowTime){
    effectStartTime=selectedSnowTime;triggerAt=now;$('manualSnow').disabled=true;$('manualSnow').textContent='❄ Метель включена · '+fmtFine(effectStartTime);
  }
  detectSnap(now);
  const sourceSec=mode==='import'&&drawn?imported.currentTime:state==='recording'?elapsedSeconds():now/1000;
  const effect=!drawn?1:state==='recording'?effectAt(sourceSec,effectStartTime):state==='ready'&&mode==='import'&&triggerMode==='manual'?effectAt(sourceSec,selectedSnowTime):previewEnabled?1:0;
  const strength=Number(density.value)/100*effect;
  if(drawn&&effect>0){
    // A very light camera-wide grade makes the weather feel integrated.
    ctx.save();ctx.globalAlpha=.045*effect;ctx.fillStyle='#c1d9e7';ctx.fillRect(0,0,SIZE,SIZE);ctx.restore();
    weatherBackground(sourceSec,effect,strength);
  }
  // Foreground flakes traverse the entire image, including the face; no repelling
  // particles, halo, or density calculation dependent on head coordinates.
  const showForeground=drawn&&segmentedMaskReady?.36:1;
  drawLayer(ctx,0,sourceSec,strength,showForeground);
  drawLayer(ctx,1,sourceSec,strength,.66);
  drawLayer(ctx,2,sourceSec,strength,.52);
  ctx.globalAlpha=1;ctx.restore();
  if(state==='ready'&&mode==='import'){
    if(imported.currentTime>=captureLimit/1000&&editorPlaying)stopEditor();
    syncTimeline();updateMaskTip();
  }
  if(state==='recording'){
    const elapsed=elapsedSeconds();
    $('seconds').textContent=fmtTime(elapsed);$('processTime').textContent=fmtFine(elapsed)+' / '+fmtTime(Math.ceil(captureLimit/1000));$('processProgress').value=elapsed;
    if(elapsed>=captureLimit/1000-.0005||(mode==='import'&&imported.ended))stopRecording();
  }
  animation=requestAnimationFrame(draw);
}
function message(text,error=false){status.textContent=text;status.classList.toggle('error',error)}
function setState(next){
  state=next;
  const rec=state==='recording', ready=state==='ready', done=state==='done', pending=state==='loading'||state==='processing';
  $('empty').hidden=state!=='idle'&&state!=='loading';
  canvas.hidden=done;result.hidden=!done;timer.hidden=!rec;rim.classList.toggle('recording',rec);
  flip.hidden=mode!=='camera';flip.disabled=!ready;mic.disabled=rec||pending||done;
  density.disabled=done||pending; background.disabled=done||pending;
  $('inputs').hidden=state!=='idle'; $('effects').hidden=done||rec||state==='idle'||state==='loading';
  $('replace').disabled=rec||pending;
  $('newCapture').disabled=rec||pending;
  $('focusTip').hidden=!ready;
  $('timelineEditor').hidden=!(ready&&mode==='import');
  $('processingBar').hidden=!rec;
  $('processProgress').max=captureLimit/1000;
  $('previewSnow').hidden=!ready||(mode==='import'&&triggerMode==='manual');$('previewSnow').textContent=previewEnabled?'Остановить предпросмотр':'❄ Предпросмотр снега';
  $('manualSnow').hidden=!rec;$('manualSnow').disabled=effectStartTime!==null;
  $('sensitivity').disabled=rec||pending||triggerMode==='manual';

  start.hidden=done||state==='idle'||state==='loading';start.disabled=pending;
  start.classList.toggle('is-recording',rec);
  start.querySelector('span:last-child').textContent=rec?(mode==='import'?'Остановить обработку':'Остановить запись'):ready?(mode==='import'?'Обработать видео':'Записать кружочек'):state==='processing'?'Сохраняю видео…':'Обработать видео';
  $('actions').hidden=!done;
}
function stopCamera(){if(cameraStream){cameraStream.getTracks().forEach(t=>t.stop());cameraStream=null}source.srcObject=null}
function releaseImportAudio(){
  if(importAudioNode&&importAudioDestination){try{importAudioNode.disconnect(importAudioDestination)}catch{}}
  if(importAudioDestination){importAudioDestination.stream.getTracks().forEach(t=>t.stop());importAudioDestination=null}
}
function unloadImport(){
  stopEditor();imported.removeAttribute('src');imported.load();releaseImportAudio();
  if(importURL)URL.revokeObjectURL(importURL);importURL=null;importDuration=0;
}
window.onNativeCaptureError=(error)=>message(error,error!=='Запись отменена.');
function fmtTime(sec){sec=Math.max(0,Math.floor(sec));return String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0')}
async function openCamera(){
  if(window.AndroidSnow?.armNativeCapture){
    try{window.AndroidSnow.armNativeCapture();$('captureFile').click();message('Открываю камеру Android…');return}
    catch(e){message('Не удалось открыть камеру Android.',true);return}
  }
  const req=++requestedVideo;mode='camera';segmentedMaskReady=false;previewEnabled=false;triggerAt=null;setState('loading');stopCamera();unloadImport();initSegmentation();
  if(!navigator.mediaDevices?.getUserMedia){mode=null;setState('idle');message('Живая камера недоступна. Нажми «Снять видео» или выбери ролик из галереи.',true);return}
  try{
    cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facing},width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30}},audio:micEnabled?{echoCancellation:false,noiseSuppression:false,autoGainControl:false}:false});
    if(req!==requestedVideo){stopCamera();return}
    source.srcObject=cameraStream;await source.play();
    if(source.videoWidth===0)await new Promise(r=>source.addEventListener('loadedmetadata',r,{once:true}));
    setState('ready');message('Готово к записи. Максимум 60 секунд.');
    if(cameraStream.getAudioTracks().length===0&&micEnabled)message('Микрофон недоступен. Запись будет без звука.',true);
  }catch(e){if(req!==requestedVideo)return;stopCamera();mode=null;setState('idle');message('Встроенное окно не разрешило доступ к камере. Используй «Снять видео» или «Выбрать видео из галереи».',true)}
}
async function loadImport(selected){
  if(!selected)return;
  const req=++requestedVideo;stopCamera();unloadImport();releaseSnap();segmentedMaskReady=false;previewEnabled=false;triggerAt=null;mode='import';initSegmentation();setState('loading');message('Открываю видео…');
  try{
    importURL=URL.createObjectURL(selected);imported.muted=true;imported.src=importURL;imported.load();
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('timeout')),12000);
      const ok=()=>{clearTimeout(timeout);resolve()};const fail=()=>{clearTimeout(timeout);reject(new Error('invalid video'))};
      if(imported.readyState>=2){ok();return}
      imported.addEventListener('loadeddata',ok,{once:true});imported.addEventListener('error',fail,{once:true});
      // Some mobile browsers decode a local video only after play is requested.
      imported.play().catch(()=>{});
    });
    if(req!==requestedVideo)return;
    imported.pause();imported.currentTime=0;
    importDuration=Number.isFinite(imported.duration)?imported.duration:60;
    captureLimit=Math.min(MAX_MS,importDuration*1000);
    configureTimeline();setState('ready');syncTimeline();
    message(importDuration>60?'Обработаются первые 60 секунд. Выбери момент снега.':'Выбери запуск по щелчку или место на шкале времени.');
  }catch(e){if(req!==requestedVideo)return;unloadImport();mode=null;setState('idle');message('Не удалось открыть этот видеофайл. Попробуй короткое MP4 из галереи.',true)}
}
function chooseRecorder(stream){
  const hasAudio=stream.getAudioTracks().length>0;
  const types=hasAudio?['video/mp4;codecs=avc1.42001f,mp4a.40.2','video/mp4;codecs=avc1,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm']:['video/mp4;codecs=avc1.42001f','video/mp4','video/webm;codecs=vp8','video/webm'];
  for(const type of types){
    if(!MediaRecorder.isTypeSupported(type))continue;
    try{return new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:3200000,audioBitsPerSecond:128000})}catch{}
  }
  return new MediaRecorder(stream,{videoBitsPerSecond:3200000});
}
async function addImportedAudio(stream){
  if(!micEnabled)return true;
  try{
    const Ctx=window.AudioContext||window.webkitAudioContext;
    if(!Ctx)throw new Error('unsupported');
    if(!audioContext){audioContext=new Ctx();importAudioNode=audioContext.createMediaElementSource(imported)}
    await audioContext.resume();
    releaseImportAudio();
    importAudioDestination=audioContext.createMediaStreamDestination();importAudioNode.connect(importAudioDestination);
    imported.muted=false;
    importAudioDestination.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
    return true;
  }catch(e){imported.muted=true;return false}
}
async function beginRecording(){
  if((mode==='camera'&&!cameraStream)||(mode==='import'&&!importURL)||!canvas.captureStream||typeof MediaRecorder==='undefined'){message('Обработка видео на этом устройстве недоступна.',true);return}
  const exporting=mode==='import';
  stopEditor();setState('processing');message(exporting?'Подготавливаю обработку…':'Подготавливаю запись…');resetTrigger();
  let audioOK=true;
  try{
    recordingStream=canvas.captureStream(30);
    captureLimit=exporting?Math.min(MAX_MS,importDuration*1000):MAX_MS;
    if(exporting){
      imported.pause();if(imported.currentTime>.01)imported.currentTime=0;
      audioOK=await addImportedAudio(recordingStream);
    }else if(micEnabled)cameraStream.getAudioTracks().forEach(t=>recordingStream.addTrack(t));
    const snapOK=triggerMode==='auto'?await armSnap(exporting):true;
    recorder=chooseRecorder(recordingStream);chunks=[];
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    recorder.onerror=e=>{clearTimeout(stopDeadline);imported.pause();releaseSnap();releaseImportAudio();message('Ошибка записи. Попробуй ещё раз.',true);setState('ready');if(recordingStream)recordingStream.getVideoTracks().forEach(t=>t.stop());};
    recorder.onstop=finishRecording;
    recorder.start();startedAt=performance.now();$('seconds').textContent='00:00';$('timer').querySelector('.limit').textContent='/ '+fmtTime(Math.ceil(captureLimit/1000));setState('recording');
    message(triggerMode==='manual'?'Метель начнётся на '+fmtFine(selectedSnowTime)+'.':exporting?'Обработка идёт — ждём щелчка на видео.':'Идёт запись — щёлкни пальцами.',!audioOK);
    if(!snapOK){$('snapInfo').textContent='Детектор звука недоступен.';message('Детектор щелчка недоступен. Включи метель кнопкой.',true)}
    if(exporting)await imported.play();
    stopDeadline=setTimeout(stopRecording,captureLimit+1500);
  }catch(e){
    imported.pause();releaseSnap();releaseImportAudio();
    if(recorder&&recorder.state!=='inactive'){recorder.onstop=null;recorder.stop()}
    if(recordingStream)recordingStream.getVideoTracks().forEach(t=>t.stop());setState('ready');message('Не удалось начать обработку видео. Попробуй другое MP4.',true)
  }
}
function stopRecording(){if(state!=='recording')return;clearTimeout(stopDeadline);if(mode==='import')imported.pause();setState('processing');message('Сохраняю видео…');if(recorder&&recorder.state!=='inactive')recorder.stop()}
function finishRecording(){
  if(recordingStream)recordingStream.getVideoTracks().forEach(t=>t.stop());
  recordingStream=null;releaseSnap();releaseImportAudio();
  if(!chunks.length){setState('ready');message('Получился пустой файл. Попробуй ещё раз.',true);return}
  const raw=chunks[0]?.type||recorder?.mimeType||'video/webm', mp4=raw.includes('mp4'), type=mp4?'video/mp4':'video/webm',ext=mp4?'mp4':'webm';
  const stamp=new Date().toISOString().replace(/[:.]/g,'-');
  file=new File(chunks,'SnowCircle-'+stamp+'.'+ext,{type});
  if(fileURL)URL.revokeObjectURL(fileURL);fileURL=URL.createObjectURL(file);result.src=fileURL;result.load();
  if(mode==='camera')stopCamera();else{imported.pause();imported.muted=true}
  setState('done');message(mp4?'MP4 готов. Нажми «Поделиться», чтобы выбрать приложение.':'Видео готово в WebM. Для некоторых приложений может потребоваться MP4.');
}
$('choose').addEventListener('click',()=>$('videoFile').click());
$('replace').addEventListener('click',()=>$('videoFile').click());
$('newCapture').addEventListener('click',openCamera);
$('newCaptureDone').addEventListener('click',openCamera);
$('capture').addEventListener('click',openCamera);
$('previewSnow').addEventListener('click',()=>{if(state!=='ready')return;previewEnabled=!previewEnabled;$('previewSnow').textContent=previewEnabled?'Остановить предпросмотр':'❄ Предпросмотр снега';});
$('manualSnow').addEventListener('click',()=>activateSnow(true));
$('finishEarly').addEventListener('click',()=>stopRecording());
$('timeline').addEventListener('input',e=>{stopEditor();seekEditor(Number(e.target.value))});
$('autoMode').addEventListener('click',()=>{setTriggerMode('auto');$('previewSnow').hidden=false});
$('manualMode').addEventListener('click',()=>{selectedSnowTime=clamp(imported.currentTime,0,Math.max(0,captureLimit/1000-.05));setTriggerMode('manual');previewEnabled=false;$('previewSnow').hidden=true});
$('snowTime').addEventListener('input',e=>{selectedSnowTime=Number(e.target.value);setTriggerMode('manual');stopEditor();seekEditor(selectedSnowTime+.75)});
$('setSnowHere').addEventListener('click',()=>{selectedSnowTime=clamp(imported.currentTime,0,Math.max(0,captureLimit/1000-.05));setTriggerMode('manual');previewEnabled=false;$('previewSnow').hidden=true;seekEditor(selectedSnowTime+.75);message('Метель начнётся на '+fmtFine(selectedSnowTime)+'.')});
$('playPreview').addEventListener('click',async()=>{
  if(state!=='ready'||mode!=='import')return;
  if(editorPlaying){stopEditor()}
  else {
    if(imported.currentTime>=captureLimit/1000-.05)imported.currentTime=0;
    try{
      if(importAudioNode&&audioContext&&micEnabled){importAudioNode.connect(audioContext.destination);previewAudioConnected=true;await audioContext.resume()}
      imported.muted=!micEnabled;await imported.play();editorPlaying=true;
    }catch(e){stopEditor();message('Не удалось воспроизвести видео.',true)}
  }
  syncTimeline();
});
$('sensitivity').addEventListener('input',()=>{const v=Number($('sensitivity').value);$('sensitivityText').value=v<35?'Низкая':v>75?'Высокая':'Средняя'});
$('live').addEventListener('click',openCamera);
for(const id of ['videoFile','captureFile'])$(id).addEventListener('change',e=>{const f=e.target.files?.[0];e.target.value='';if(f)loadImport(f)});
start.addEventListener('click',()=>{if(state==='ready')beginRecording();else if(state==='recording')stopRecording()});
flip.addEventListener('click',()=>{if(state!=='ready'||mode!=='camera')return;facing=facing==='user'?'environment':'user';openCamera()});
mic.addEventListener('click',()=>{if(state!=='idle'&&state!=='ready')return;micEnabled=!micEnabled;mic.setAttribute('aria-pressed',String(micEnabled));mic.querySelector('span').textContent=micEnabled?'Звук вкл.':'Звук выкл.';if(state==='ready'&&mode==='camera')openCamera()});
density.addEventListener('input',()=>{$('densityText').value=density.value+'%'});
background.addEventListener('input',()=>{$('backgroundText').value=background.value+'%'});
imported.addEventListener('ended',()=>{if(state==='recording'&&mode==='import')stopRecording();else if(state==='ready'){stopEditor();syncTimeline()}});
let exportingNative=false;
async function nativeExport(share){
  if(!file||exportingNative)return;
  if(!window.AndroidSnow){message('Нативный экспорт недоступен.',true);return}
  exportingNative=true;$('share').disabled=true;$('download').disabled=true;message('Сохраняю видео…');
  try{
    let err=window.AndroidSnow.beginExport(file.name,file.type);if(err)throw new Error(err);
    const stride=96*1024;
    for(let i=0;i<file.size;i+=stride){
      const bytes=new Uint8Array(await file.slice(i,i+stride).arrayBuffer());
      let part='';for(let j=0;j<bytes.length;j++)part+=String.fromCharCode(bytes[j]);
      err=window.AndroidSnow.appendChunk(btoa(part));if(err)throw new Error(err);
    }
    err=window.AndroidSnow.finishExport(share);if(err)throw new Error(err);
    message(share?'Видео сохранено. Выбери приложение в меню отправки.':'Видео сохранено в Movies/SnowCircle.');
  }catch(e){try{window.AndroidSnow.abortExport()}catch{}message(e.message||'Не удалось сохранить.',true)}
  finally{exportingNative=false;$('share').disabled=false;$('download').disabled=false}
}
$('share').addEventListener('click',()=>nativeExport(true));
$('download').addEventListener('click',()=>nativeExport(false));
$('retake').addEventListener('click',()=>{
  result.pause();result.removeAttribute('src');result.load();if(fileURL)URL.revokeObjectURL(fileURL);fileURL=null;file=null;
  if(mode==='import'&&importURL){imported.pause();imported.currentTime=0;editorPlaying=false;segmentedMaskReady=false;setState('ready');syncTimeline();message('Измени момент запуска или эффект и обработай видео снова.')}
  else{mode=null;setState('idle');message('Выбери видео или включи камеру.')}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='recording')stopRecording()});
window.addEventListener('pagehide',()=>{if(state==='recording')stopRecording();stopCamera();unloadImport();if(audioContext)audioContext.close().catch(()=>{});cancelAnimationFrame(animation)});
setState('idle');initSegmentation();animation=requestAnimationFrame(draw);
