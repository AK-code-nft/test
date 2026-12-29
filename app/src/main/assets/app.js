'use strict';
const $=id=>document.getElementById(id);
const canvas=$('canvas'), ctx=canvas.getContext('2d',{alpha:false}), source=$('source'), imported=$('importSource'), result=$('result'), rim=$('rim');
const start=$('start'), flip=$('flip'), mic=$('mic'), density=$('density'), background=$('background'), timer=$('timer'), status=$('status');
const SIZE=720, MAX_MS=60000, BGSIZE=360;
let cameraStream=null, facing='user', micEnabled=true, state='idle', mode=null, recorder=null, recordingStream=null, chunks=[], file=null, fileURL=null, importURL=null, importDuration=0, captureLimit=MAX_MS, startedAt=0, stopDeadline=null, animation=0, lastFrame=performance.now();
let audioContext=null, importAudioNode=null, importAudioDestination=null, focus={x:360,y:365}, requestedVideo=0;
const bgCanvas=document.createElement('canvas');bgCanvas.width=bgCanvas.height=BGSIZE;
const bgCtx=bgCanvas.getContext('2d');
// Everything runs inside the local app: no microphone samples or frames leave the device.
let triggerAt=null, previewEnabled=false, snapCtx=null, snapInput=null, snapAnalyser=null, snapGain=null, snapBaseline=.005, snapTimeSamples=null, snapFreqSamples=null;
let segmentedMaskReady=false, segmentBusy=false, segmenter=null, segmentLast=0, segmentFailed=false;
const segInput=document.createElement('canvas'), segMask=document.createElement('canvas');segInput.width=segInput.height=segMask.width=segMask.height=BGSIZE;
const segInputCtx=segInput.getContext('2d'), segMaskCtx=segMask.getContext('2d');
function initSegmentation(){
  if(!window.SelfieSegmentation||segmenter||segmentFailed)return;
  try{
    segmenter=new window.SelfieSegmentation({locateFile:file=>'segmentation/'+file});
    segmenter.setOptions({modelSelection:1});
    segmenter.onResults(r=>{
      if(!r.segmentationMask)return;
      segMaskCtx.clearRect(0,0,BGSIZE,BGSIZE);segMaskCtx.drawImage(r.segmentationMask,0,0,BGSIZE,BGSIZE);segmentedMaskReady=true;
    });
  }catch(e){segmentFailed=true;segmenter=null}
}
function updateSegmentation(video,mirror,now){
  if(!segmenter||segmentFailed||segmentBusy||now-segmentLast<90||!video||video.readyState<2)return;
  segmentLast=now;segInputCtx.clearRect(0,0,BGSIZE,BGSIZE);if(!drawCropped(segInputCtx,video,BGSIZE,mirror))return;
  segmentBusy=true;
  segmenter.send({image:segInput}).catch(()=>{segmentFailed=true;segmentedMaskReady=false}).finally(()=>{segmentBusy=false});
}
function activateSnow(manual=false){
  if(triggerAt!==null||state!=='recording')return;
  triggerAt=performance.now();$('snapInfo').textContent=manual?'Снег включён вручную':'Щелчок распознан — снег пошёл!';$('manualSnow').hidden=true;
}
function resetTrigger(){
  triggerAt=null;previewEnabled=false;snapBaseline=.005;
  $('snapInfo').textContent='Щёлкни пальцами, чтобы запустить снег.';
  $('manualSnow').hidden=false;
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
  if(!snapAnalyser||state!=='recording'||triggerAt!==null||now-startedAt<350)return;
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
// A small atlas of irregular, feathered snow clumps. Pre-rendered textures
// keep the effect inexpensive on a phone while avoiding identical circles.
const snowAtlas=Array.from({length:3},(_,layer)=>Array.from({length:9},()=>makeSnowTexture(layer)));
function makeSnowTexture(layer){
  const c=document.createElement('canvas');c.width=c.height=96;
  const g=c.getContext('2d');
  const angle0=Math.random()*Math.PI*2;
  const lobes=5+Math.floor(Math.random()*7);
  const pts=Array.from({length:lobes},(_,i)=>{
    const a=angle0+i*2*Math.PI/lobes;
    const r=11+Math.random()*13;
    return [48+Math.cos(a)*r,48+Math.sin(a)*r];
  });
  const clump=(x,y,r,alpha)=>{
    g.globalAlpha=alpha;g.fillStyle='#f4f7fb';
    g.beginPath();g.ellipse(x,y,r,r*(.58+Math.random()*.42),Math.random()*Math.PI,0,Math.PI*2);g.fill();
  };
  if(layer===2)g.filter='blur(5px)';
  else if(layer===0)g.filter='blur(1.7px)';
  else g.filter='blur(0.65px)';
  g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();
  g.globalAlpha=layer===2?.37:.64;g.fillStyle='#f6f7fa';g.fill();
  // Partially overlapping lobes create a natural powdery silhouette.
  pts.forEach(([x,y])=>clump(x,y,5+Math.random()*9,.25+Math.random()*.42));
  clump(48,48,13+Math.random()*6,.58);
  if(layer===1){
    g.filter='blur(1.2px)';
    for(let i=0;i<5;i++)clump(39+Math.random()*20,38+Math.random()*20,3+Math.random()*5,.22+Math.random()*.25);
  }
  g.globalAlpha=1;
  return c;
}
const particles=Array.from({length:240},()=>makeFlake(true));
function makeFlake(initial=false){
  const q=Math.random(), layer=q<.42?0:q<.94?1:2;
  const size=layer===0?5+Math.random()*7:layer===1?12+Math.random()*20:34+Math.random()*44;
  const speed=layer===0?30+Math.random()*38:layer===1?56+Math.random()*80:110+Math.random()*120;
  return {x:Math.random()*(SIZE+160)-80,y:initial?Math.random()*SIZE:-25-Math.random()*90,layer,size,speed,
    drift:5+Math.random()*38,wobble:12+Math.random()*35,phase:Math.random()*Math.PI*2,angle:Math.random()*Math.PI*2,spin:(Math.random()-.5)*1.8,
    alpha:layer===0?.37+Math.random()*.32:layer===1?.55+Math.random()*.38:.22+Math.random()*.43,
    sprite:Math.floor(Math.random()*9)};
}
function drawCropped(target,video,size,mirror=false){
  if(!video||video.readyState<2||!video.videoWidth)return false;
  const sw=video.videoWidth,sh=video.videoHeight,crop=Math.min(sw,sh), sx=(sw-crop)/2,sy=(sh-crop)/2;
  target.save();if(mirror){target.translate(size,0);target.scale(-1,1)}
  target.drawImage(video,sx,sy,crop,crop,0,0,size,size);target.restore();
  return true;
}
function fogGlow(g,x,y,radius,opacity){
  const grad=g.createRadialGradient(x,y,0,x,y,radius);
  grad.addColorStop(0,'rgba(226,240,255,'+opacity+')');
  grad.addColorStop(0.55,'rgba(196,220,239,'+(opacity*.53)+')');
  grad.addColorStop(1,'rgba(174,209,232,0)');
  g.fillStyle=grad;g.fillRect(0,0,BGSIZE,BGSIZE);
}
function stormBackground(video,now,mirror,effect){
  const g=bgCtx, t=Number(background.value)/100*effect;
  if(t<=0)return;
  g.clearRect(0,0,BGSIZE,BGSIZE);
  const base=g.createLinearGradient(0,0,BGSIZE*.75,BGSIZE);
  base.addColorStop(0,'#4c687f');base.addColorStop(.42,'#9bbed0');base.addColorStop(1,'#d7e5ed');
  g.fillStyle=base;g.fillRect(0,0,BGSIZE,BGSIZE);
  // Retain a little of the original light and texture without the grey detail.
  g.save();g.globalAlpha=.18;g.filter='blur(13px) saturate(.35)';drawCropped(g,video,BGSIZE,mirror);g.restore();
  fogGlow(g,BGSIZE*(.12+.18*Math.sin(now*.00032)),BGSIZE*.3,BGSIZE*.65,.47);
  fogGlow(g,BGSIZE*(.87+.13*Math.cos(now*.00029)),BGSIZE*.78,BGSIZE*.58,.40);
  fogGlow(g,BGSIZE*.55,BGSIZE*(.18+.1*Math.sin(now*.00025+1)),BGSIZE*.45,.18);
  // Dense, soft flakes are behind the clear central portrait region.
  const scale=BGSIZE/SIZE;
  for(let i=0;i<particles.length;i++){
    const p=particles[i];if(p.layer===2)continue;
    const px=p.x*scale,py=p.y*scale,sz=p.size*scale*1.14;
    g.save();g.translate(px,py);g.rotate(p.angle);g.globalAlpha=.30+p.alpha*.48;
    g.drawImage(snowAtlas[p.layer][p.sprite],-sz/2,-sz/2,sz,sz*1.24);g.restore();
  }
  // An editable soft aperture retains the face rather than covering it in fog.
  // This is a soft portrait mask, not a neural subject cutout.
  g.save();g.globalCompositeOperation='destination-out';
  if(segmentedMaskReady){
    g.drawImage(segMask,0,0,BGSIZE,BGSIZE);
  }else{
    g.translate(focus.x*scale,focus.y*scale);g.scale(BGSIZE*.32,BGSIZE*.45);
    const mask=g.createRadialGradient(0,0,0,0,0,1.4);
    mask.addColorStop(0,'rgba(0,0,0,1)');mask.addColorStop(.69,'rgba(0,0,0,1)');
    mask.addColorStop(.90,'rgba(0,0,0,.98)');mask.addColorStop(1.13,'rgba(0,0,0,.43)');mask.addColorStop(1.40,'rgba(0,0,0,0)');
    g.fillStyle=mask;g.fillRect(-3,-3,6,6);
  }
  g.restore();
  ctx.save();ctx.globalAlpha=t;ctx.drawImage(bgCanvas,0,0,SIZE,SIZE);ctx.restore();
}
function draw(now){
  const dt=Math.min(.06,(now-lastFrame)/1000);lastFrame=now;
  const activeVideo=mode==='import'?imported:mode==='camera'&&cameraStream?source:null, mirror=mode==='camera'&&facing==='user';
  ctx.fillStyle='#101522';ctx.fillRect(0,0,SIZE,SIZE);
  ctx.save();ctx.beginPath();ctx.arc(SIZE/2,SIZE/2,SIZE/2,0,Math.PI*2);ctx.clip();
  const drawn=drawCropped(ctx,activeVideo,SIZE,mirror);
  if(!drawn){
    const g=ctx.createRadialGradient(320,270,5,320,270,530);g.addColorStop(0,'#2d4d70');g.addColorStop(1,'#101522');ctx.fillStyle=g;ctx.fillRect(0,0,SIZE,SIZE);
  }
  if(drawn)updateSegmentation(activeVideo,mirror,now);
  detectSnap(now);
  const effect=!drawn?1:state==='recording'?(triggerAt===null?0:Math.min(1,(now-triggerAt)/700)):previewEnabled?1:0;
  const amount=Math.round(Number(density.value)/100*particles.length*effect);
  const wind=18*Math.sin(now*.00063)+9*Math.sin(now*.00031+1.5);
  for(let i=0;i<particles.length;i++){
    let p=particles[i];
    const down=p.speed*(.89+.15*Math.sin(now*.0018+p.phase));
    const across=wind+p.drift+p.wobble*Math.sin(now*.0024+p.phase);
    p.y+=down*dt;p.x+=across*dt;p.angle+=p.spin*dt;
    if(p.y>SIZE+80||p.x<-100||p.x>SIZE+100){particles[i]=makeFlake(false);p=particles[i]}
  }
  if(drawn&&effect>0)stormBackground(activeVideo,now,mirror,effect);
  // A sparse foreground layer and more snow away from the face.
  for(let layer=0;layer<3;layer++){
    for(let i=0;i<amount;i++){
      const p=particles[i];if(p.layer!==layer)continue;
      const sprite=snowAtlas[p.layer][p.sprite];
      const distance=Math.hypot((p.x-focus.x)/(SIZE*.30),(p.y-focus.y)/(SIZE*.40));
      const faceFactor=drawn ? .23+.77*Math.min(1,distance*distance) : 1;
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.angle);
      const size=p.size;
      ctx.globalAlpha=p.alpha*faceFactor;ctx.drawImage(sprite,-size/2,-size/2,size,size*(1.06+p.layer*.08));
      ctx.restore();
    }
  }
  ctx.globalAlpha=1;ctx.restore();
  if(state==='recording'){
    const elapsed=mode==='import'?Math.min(captureLimit,imported.currentTime*1000):Math.min(captureLimit,performance.now()-startedAt);
    $('seconds').textContent=fmtTime(elapsed/1000);
    if(elapsed>=captureLimit-.5 || (mode==='import'&&imported.ended))stopRecording();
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
  $('inputs').hidden=state!=='idle'; $('effects').hidden=done||state==='idle'||state==='loading';
  $('replace').disabled=rec||pending;
  $('newCapture').disabled=rec||pending;
  $('focusTip').hidden=!ready;
  $('previewSnow').hidden=!ready;$('previewSnow').textContent=previewEnabled?'Остановить предпросмотр':'❄ Предпросмотр снега';
  $('manualSnow').hidden=!rec||triggerAt!==null;
  $('sensitivity').disabled=rec||pending;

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
  imported.pause();imported.removeAttribute('src');imported.load();releaseImportAudio();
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
    focus={x:360,y:365};setState('ready');
    message(importDuration>60?'Обработаются первые 60 секунд. Настрой фон и нажми «Обработать видео».':'Видео открыто. Настрой метель и нажми «Обработать видео».');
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
  setState('processing');message(exporting?'Подготавливаю обработку…':'Подготавливаю запись…');resetTrigger();
  let audioOK=true;
  try{
    recordingStream=canvas.captureStream(30);
    captureLimit=exporting?Math.min(MAX_MS,importDuration*1000):MAX_MS;
    if(exporting){
      imported.pause();if(imported.currentTime>.01)imported.currentTime=0;
      audioOK=await addImportedAudio(recordingStream);
    }else if(micEnabled)cameraStream.getAudioTracks().forEach(t=>recordingStream.addTrack(t));
    const snapOK=await armSnap(exporting);
    recorder=chooseRecorder(recordingStream);chunks=[];
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    recorder.onerror=e=>{clearTimeout(stopDeadline);imported.pause();releaseSnap();releaseImportAudio();message('Ошибка записи. Попробуй ещё раз.',true);setState('ready');if(recordingStream)recordingStream.getVideoTracks().forEach(t=>t.stop());};
    recorder.onstop=finishRecording;
    recorder.start();startedAt=performance.now();$('seconds').textContent='00:00';$('timer').querySelector('.limit').textContent='/ '+fmtTime(Math.ceil(captureLimit/1000));setState('recording');
    message(exporting?'Обработка идёт — ждём щелчка на видео.':'Идёт запись — щёлкни пальцами.',!audioOK);
    if(!snapOK)$('snapInfo').textContent='Детектор звука недоступен. Нажми кнопку снега вручную.';
    if(exporting)await imported.play();
    stopDeadline=setTimeout(stopRecording,captureLimit+400);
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
  setState('done');message(mp4?'MP4 готов. Нажми «Поделиться» и выбери Viber.':'Видео готово в WebM. Если Viber не примет файл, потребуется конвертация в MP4.');
}
$('choose').addEventListener('click',()=>$('videoFile').click());
$('replace').addEventListener('click',()=>$('videoFile').click());
$('newCapture').addEventListener('click',openCamera);
$('newCaptureDone').addEventListener('click',openCamera);
$('capture').addEventListener('click',openCamera);
$('previewSnow').addEventListener('click',()=>{if(state!=='ready')return;previewEnabled=!previewEnabled;$('previewSnow').textContent=previewEnabled?'Остановить предпросмотр':'❄ Предпросмотр снега';});
$('manualSnow').addEventListener('click',()=>activateSnow(true));
$('sensitivity').addEventListener('input',()=>{const v=Number($('sensitivity').value);$('sensitivityText').value=v<35?'Низкая':v>75?'Высокая':'Средняя'});
$('live').addEventListener('click',openCamera);
for(const id of ['videoFile','captureFile'])$(id).addEventListener('change',e=>{const f=e.target.files?.[0];e.target.value='';if(f)loadImport(f)});
start.addEventListener('click',()=>{if(state==='ready')beginRecording();else if(state==='recording')stopRecording()});
flip.addEventListener('click',()=>{if(state!=='ready'||mode!=='camera')return;facing=facing==='user'?'environment':'user';openCamera()});
mic.addEventListener('click',()=>{if(state!=='idle'&&state!=='ready')return;micEnabled=!micEnabled;mic.setAttribute('aria-pressed',String(micEnabled));mic.querySelector('span').textContent=micEnabled?'Звук вкл.':'Звук выкл.';if(state==='ready'&&mode==='camera')openCamera()});
density.addEventListener('input',()=>{$('densityText').value=density.value+'%'});
background.addEventListener('input',()=>{$('backgroundText').value=background.value+'%'});
canvas.addEventListener('pointerdown',e=>{if(state!=='ready')return;const r=canvas.getBoundingClientRect();focus={x:Math.max(100,Math.min(620,(e.clientX-r.left)/r.width*SIZE)),y:Math.max(100,Math.min(620,(e.clientY-r.top)/r.height*SIZE))};message('Центр портрета обновлён. Настрой фон.');});
imported.addEventListener('ended',()=>{if(state==='recording'&&mode==='import')stopRecording()});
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
    message(share?'Видео сохранено. Выбери Viber в меню отправки.':'Видео сохранено в Movies/SnowCircle.');
  }catch(e){try{window.AndroidSnow.abortExport()}catch{}message(e.message||'Не удалось сохранить.',true)}
  finally{exportingNative=false;$('share').disabled=false;$('download').disabled=false}
}
$('share').addEventListener('click',()=>nativeExport(true));
$('download').addEventListener('click',()=>nativeExport(false));
$('retake').addEventListener('click',()=>{
  result.pause();result.removeAttribute('src');result.load();if(fileURL)URL.revokeObjectURL(fileURL);fileURL=null;file=null;
  if(mode==='import'&&importURL){imported.pause();imported.currentTime=0;setState('ready');message('Измени эффект и обработай видео снова.')}
  else{mode=null;setState('idle');message('Выбери видео или включи камеру.')}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='recording')stopRecording()});
window.addEventListener('pagehide',()=>{if(state==='recording')stopRecording();stopCamera();unloadImport();if(audioContext)audioContext.close().catch(()=>{});cancelAnimationFrame(animation)});
setState('idle');initSegmentation();animation=requestAnimationFrame(draw);
