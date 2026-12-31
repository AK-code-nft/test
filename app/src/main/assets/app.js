'use strict';
const $=id=>document.getElementById(id);
const canvas=$('canvas'), ctx=canvas.getContext('2d',{alpha:true}), source=$('source'), previewVideo=$('importSource'), renderVideo=$('renderSource'), result=$('result'), rim=$('rim');
let imported=previewVideo;
const start=$('start'), flip=$('flip'), mic=$('mic'), density=$('density'), background=$('background'), ramp=$('ramp'), timer=$('timer'), status=$('status');
const SIZE=720, MAX_MS=60000, BGSIZE=360;
let cameraStream=null, facing='user', micEnabled=true, state='idle', mode=null, recorder=null, recordingStream=null, chunks=[], file=null, fileURL=null, importURL=null, importDuration=0, captureLimit=MAX_MS, startedAt=0, stopDeadline=null, animation=0, lastFrame=performance.now();
let audioContext=null, importAudioNode=null, importAudioDestination=null, importAudioInput=null, importAudioLimiter=null, requestedVideo=0;
let triggerMode='auto', selectedSnowTime=0, editorPlaying=false, effectStartTime=null, exportOnset=null, editorStartToken=0, editorStarting=false;
let autoTime=null, snapCandidates=[], audioPeaks=null, scanState='waiting', scanError='';
let finalEnabled=false,guestHat='black',guestSantaFailed=false;
let bgPhoto=null,bgPhotoURL=null,bgDrawable=null,bgPhotoRequest=0,bgRenderZoom=1.05,motionJob=null,motionPath=null,motionError='';

const clamp=(v,min=0,max=1)=>Math.min(max,Math.max(min,v));
function smoothstep(a,b,x){const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
function elapsedSeconds(){return mode==='import'?clamp(imported.currentTime,0,captureLimit/1000):Math.max(0,(performance.now()-startedAt)/1000)}
function effectAt(time,onset,duration=.8){return onset===null?0:smoothstep(onset,onset+duration,time)}
function rampSeconds(){return clamp(Number(ramp.value)||4,1,30)}
function onsetTime(){return triggerMode==='manual'?selectedSnowTime:autoTime}
function finalSeconds(){return Math.max(.05,Math.min(captureLimit/1000,clamp(Number($('finalDuration').value)||5,2,10)))}
function finalStart(){return Math.max(0,captureLimit/1000-finalSeconds())}
function finalProgress(t){return finalEnabled?clamp((t-finalStart())/finalSeconds()):0}
function canExport(){return (!bgPhoto||(!motionJob&&!segmentFailed))&&(onsetTime()!==null||(finalEnabled&&sheepEngine.ready())||!!bgPhoto)}
function updateFinalUI(){
  $('finalToggle').setAttribute('aria-checked',String(finalEnabled));
  $('finalSettings').hidden=!finalEnabled;
  $('finalDurationText').value=String(Math.round(finalSeconds()*10)/10).replace('.',',')+' с';
  $('sheepCountText').value=$('sheepCount').value;
  $('sheepSizeText').value=$('sheepSize').value+'%';
  const percent=Number($('guestVisibility').value),plan=$('guestPlan').value,off=percent===0;
  $('guestVisibilityText').value=percent+'%';
  $('guestSummary').textContent=off?'Выкл.':percent+'% · '+({auto:'Авто',far:'Дальний',middle:'Средний',front:'Передний'}[plan]);
  const guestSeconds=SheepEngine.guestSeconds(finalSeconds(),percent/100);
  $('guestDurationNote').textContent=off?'Вместо пасхалки — обычная овечка.':'Маршрут ≈ '+guestSeconds.toFixed(1).replace('.',',')+' с (вход и выход). Ограничено длиной финала.';
  const locked=state==='done'||state==='loading'||state==='processing'||state==='recording';
  for(const [id,hat] of [['guestHatBlack','black'],['guestHatSanta','santa']]){
    $(id).classList.toggle('selected',guestHat===hat);$(id).setAttribute('aria-pressed',String(guestHat===hat));
    $(id).disabled=locked||off||(hat==='santa'&&guestSantaFailed);
  }
  $('guestPlan').disabled=locked||off;$('guestVisibility').disabled=locked;
  for(const button of document.querySelectorAll('.step-button')){
    const input=$(button.dataset.stepTarget),dir=Number(button.dataset.stepDir);
    button.disabled=locked||!finalEnabled||input.disabled||(dir<0?Number(input.value)<=Number(input.min):Number(input.value)>=Number(input.max));
  }
  $('flockSubtab').disabled=locked;$('guestSubtab').disabled=locked;
  $('finalNote').textContent='Начало: '+fmtFine(finalStart())+'.'+(onsetTime()===null?' Без выбранного начала снега будет только финал.':'');
  if(state==='ready'&&mode==='import')start.disabled=!canExport();
}
function setTriggerMode(m){triggerMode=m;previewEnabled=false;syncTimeline();refreshSnapUI()}
function syncTimeline(){
  const time=mode==='import'?clamp(seekTimer?film.scrollLeft/pixelsPerSecond:imported.currentTime,0,captureLimit/1000):0,onset=onsetTime();
  $('timeline').value=time;$('timelineTime').textContent=fmtFine(time)+' / '+fmtTime(Math.ceil(captureLimit/1000));
  $('snowTime').value=selectedSnowTime;$('triggerTime').textContent=onset===null?'Не выбран':fmtFine(onset);
  $('autoMode').classList.toggle('selected',triggerMode==='auto');$('manualMode').classList.toggle('selected',triggerMode==='manual');
  $('autoMode').setAttribute('aria-pressed',String(triggerMode==='auto'));$('manualMode').setAttribute('aria-pressed',String(triggerMode==='manual'));
  $('sensitivity').disabled=state!=='ready'||triggerMode==='manual';
  $('playPreview').textContent=editorPlaying?'Ⅱ':'▶';$('playPreview').setAttribute('aria-label',editorPlaying?'Пауза':'Воспроизвести');
  $('nudgeBack').disabled=onset===null;$('nudgeNext').disabled=onset===null;
  if(state==='ready'&&mode==='import'){start.disabled=!canExport();syncFilm(time,onset)}
}
function fmtFine(sec){const hundredths=Math.max(0,Math.round(sec*100));return fmtTime(hundredths/100)+'.'+String(hundredths%100).padStart(2,'0')}
function stopEditor(){editorStartToken++;editorStarting=false;editorPlaying=false;previewVideo.pause();previewVideo.muted=true;soundEngine.stop()}
function seekEditor(t,fromFilm=false){if(state!=='ready'||mode!=='import')return;imported.currentTime=clamp(t,0,captureLimit/1000);segmentedMaskReady=false;if(!fromFilm)syncTimeline()}
function configureTimeline(){
  const len=captureLimit/1000;
  $('timeline').max=len;$('snowTime').max=Math.max(0,len-.05);$('snowTimeMax').textContent=fmtTime(Math.ceil(len));
  selectedSnowTime=0;triggerMode='auto';autoTime=null;editorPlaying=false;
  snapCandidates=[];audioPeaks=null;scanState='waiting';scanError='';
  resetFilm();sheepEngine.reset();selectTab('moment');refreshSnapUI();updateFinalUI();syncTimeline();
}
function selectFinalSection(guest){
  $('flockSettings').hidden=guest;$('guestSettings').hidden=!guest;
  for(const [id,on] of [['flockSubtab',!guest],['guestSubtab',guest]]){
    $(id).classList.toggle('selected',on);$(id).setAttribute('aria-pressed',String(on));
  }
  document.querySelector('.editor-settings').scrollTop=0;
}
function selectTab(tab){
  $('momentPanel').hidden=tab!=='moment';$('effectPanel').hidden=tab!=='effect';$('bgPanel').hidden=tab!=='bg';$('finalPanel').hidden=tab!=='final';$('soundPanel').hidden=tab!=='sound';
  document.querySelector('.editor-settings').scrollTop=0;
  for(const [id,on] of [['momentTab',tab==='moment'],['effectTab',tab==='effect'],['bgTab',tab==='bg'],['finalTab',tab==='final'],['soundTab',tab==='sound']]){$(id).classList.toggle('selected',on);$(id).setAttribute('aria-pressed',String(on))}
}
function refreshSnapUI(){
  const auto=triggerMode==='auto', options=SnapEngine.select(snapCandidates,Number($('sensitivity').value));
  $('snapPanel').hidden=!auto;
  const list=$('snapChoices');list.replaceChildren();
  $('snapInfo').textContent=scanState==='waiting'?'Ищу щелчок в аудиодорожке…':scanError?scanError:!options.length?'Щелчок не найден. Увеличь чувствительность или выбери момент.':options.length===1?'Щелчок найден. Проверь метку на видео.':'Проверь метку. Выбери подходящий щелчок:';
  for(const c of options){
    const button=document.createElement('button');button.type='button';button.className='secondary snap-choice';
    button.textContent=fmtFine(c.time);button.classList.toggle('selected',autoTime===c.time);
    button.addEventListener('click',()=>{autoTime=c.time;stopEditor();seekEditor(c.time);refreshSnapUI();syncTimeline()});list.appendChild(button)
  }
  if(state==='ready'&&mode==='import')start.disabled=!canExport();updateFinalUI();
}
function applyCandidates(reselect=true){
  const options=SnapEngine.select(snapCandidates,Number($('sensitivity').value));
  if(reselect)autoTime=options.length?clamp(options[0].time,0,Math.max(0,captureLimit/1000-.05)):null;
  refreshSnapUI();syncTimeline();
}
window.onSnowAudio=(request,encoded,error)=>{
  if(request!==requestedVideo||mode!=='import')return;
  scanState='done';scanError=error||'';
  try{if(encoded){const raw=atob(encoded),features=Uint8Array.from(raw,c=>c.charCodeAt(0)),scan=SnapEngine.detect(features);snapCandidates=scan.candidates.filter(c=>c.time<captureLimit/1000-.03);audioPeaks=scan.peaks}}catch(e){scanError='Не удалось проанализировать звук.'}
  applyCandidates();drawWaveform();
  if(triggerMode==='auto'&&autoTime!==null&&!editorPlaying&&state==='ready'&&previewVideo.currentTime<.08){seekEditor(autoTime);syncTimeline()}
};
function startAudioScan(){
  if(window.AndroidSnow?.analyzeAudio){try{window.AndroidSnow.analyzeAudio(requestedVideo);return}catch{}}
  scanState='done';scanError='Автопоиск недоступен. Выбери момент вручную.';refreshSnapUI();
}
function chooseManual(t,seek=true){
  if(seekTimer){clearTimeout(seekTimer);seekTimer=null}
  selectedSnowTime=clamp(Math.round(t*100)/100,0,Math.max(0,captureLimit/1000-.05));setTriggerMode('manual');
  if(seek){stopEditor();seekEditor(selectedSnowTime)}syncTimeline();
}
$('momentTab').addEventListener('click',()=>selectTab('moment'));
$('effectTab').addEventListener('click',()=>selectTab('effect'));
$('bgTab').addEventListener('click',()=>{selectTab('bg');updateBgUI()});
$('finalTab').addEventListener('click',()=>{selectTab('final');updateFinalUI()});
$('soundTab').addEventListener('click',()=>selectTab('sound'));
for(const id of ['windVolume','sheepVolume'])$(id).addEventListener('input',()=>{$(id+'Text').value=$(id).value+'%'});
$('finalToggle').addEventListener('click',()=>{
  finalEnabled=!finalEnabled;sheepEngine.reset();updateFinalUI();syncTimeline();
});
$('flockSubtab').addEventListener('click',()=>selectFinalSection(false));
$('guestSubtab').addEventListener('click',()=>selectFinalSection(true));
// Click only: no change on pointerdown, drag, scroll or cancelled touch.
for(const button of document.querySelectorAll('.step-button')){
  button.addEventListener('click',()=>{
    if(button.disabled)return;
    const input=$(button.dataset.stepTarget),delta=Number(button.dataset.stepDir)*Number(input.step);
    if(input.disabled)return;
    const next=clamp(Number(input.value)+delta,Number(input.min),Number(input.max));
    if(next===Number(input.value))return;
    input.value=String(next);input.dispatchEvent(new Event('input',{bubbles:true}));
  });
}
$('finalDuration').addEventListener('input',()=>{sheepEngine.reset();updateFinalUI();syncTimeline()});
$('sheepCount').addEventListener('input',updateFinalUI);
$('sheepSize').addEventListener('input',updateFinalUI);
function applyGuestSettings(){sheepEngine.setGuestOptions(guestHat,Number($('guestVisibility').value)/100,$('guestPlan').value);updateFinalUI()}
$('guestHatBlack').addEventListener('click',()=>{guestHat='black';applyGuestSettings()});
$('guestHatSanta').addEventListener('click',()=>{if(!guestSantaFailed){guestHat='santa';applyGuestSettings()}});
$('guestVisibility').addEventListener('input',applyGuestSettings);
$('guestPlan').addEventListener('change',applyGuestSettings);
$('previewFinal').addEventListener('click',()=>{
  if(state!=='ready'||mode!=='import'||!finalEnabled)return;
  stopEditor();sheepEngine.reset();seekEditor(finalStart());$('playPreview').click();
});

// A horizontally scrollable filmstrip, fixed playhead, sampled thumbnails at
// the current zoom, and a waveform drawn directly from decoded audio peaks.
const film=$('filmstrip'), filmTrack=$('filmTrack'), filmContent=$('filmContent'), filmFrames=$('filmFrames'), filmMarker=$('filmMarker');
let zoom=1, pixelsPerSecond=1, expectedScroll=0, filmTimer=null, frameJob=0, framesPending=null, framesCache=new Map(), seekTimer=null, pinch=null, touchStart=null;
function resetFilm(){
  clearTimeout(filmTimer);filmTimer=null;clearTimeout(seekTimer);seekTimer=null;zoom=1;framesCache.clear();framesPending=null;frameJob++;filmFrames.replaceChildren();film.scrollLeft=0;expectedScroll=0;
}
function fitFilm(t=previewVideo.currentTime||0){
  if(mode!=='import'||state!=='ready'||!film.clientWidth)return;
  const w=film.clientWidth, len=captureLimit/1000, contentWidth=w*zoom;
  pixelsPerSecond=contentWidth/Math.max(.05,len);
  filmTrack.style.width=(contentWidth+w)+'px';filmContent.style.width=contentWidth+'px';filmContent.style.left=w/2+'px';
  $('zoomText').textContent=zoom+'×';$('zoomMinus').disabled=zoom<=1;$('zoomPlus').disabled=zoom>=64;
  drawWaveform();syncFilm(t,onsetTime());requestFramesSoon();
}
function syncFilm(t,onset){
  if(!film.clientWidth)return;
  if(!filmTrack.style.width){fitFilm(t);return}
  if(!seekTimer&&!pinch){const x=t*pixelsPerSecond;if(Math.abs(film.scrollLeft-x)>1){expectedScroll=x;film.scrollLeft=x}}
  filmMarker.hidden=onset===null;if(onset!==null)filmMarker.style.left=(onset*pixelsPerSecond)+'px';
  $('finalMarker').hidden=!finalEnabled;if(finalEnabled)$('finalMarker').style.left=(finalStart()*pixelsPerSecond)+'px';
  requestFramesSoon();
}
function drawWaveform(){
  const c=$('waveform'),w=Math.min(4096,Math.max(600,Math.ceil(captureLimit/1000/.02))),h=36;
  c.width=w;c.height=h;const g=c.getContext('2d');g.clearRect(0,0,w,h);if(!audioPeaks?.length)return;
  const len=Math.max(1,Math.ceil(captureLimit/1000/.005));
  g.fillStyle='#73b5dc';
  for(let x=0;x<w;x++){
    let max=-80;for(let i=Math.floor(x*len/w);i<Math.min(audioPeaks.length,Math.ceil((x+1)*len/w));i++)max=Math.max(max,audioPeaks[i]);
    const amp=Math.max(1,Math.pow(clamp((max+70)/70),1.6)*h);g.fillRect(x,(h-amp)/2,1,amp)
  }
}
function requestFramesSoon(){
  if(filmTimer||framesPending||!window.AndroidSnow?.requestFrames||state!=='ready'||mode!=='import')return;
  filmTimer=setTimeout(()=>{filmTimer=null;requestVisibleFrames()},165)
}
function requestVisibleFrames(){
  if(framesPending||state!=='ready'||!film.clientWidth)return;
  const len=captureLimit/1000,w=film.clientWidth, tile=70, left=film.scrollLeft-w/2,right=left+w;
  const first=Math.max(0,Math.floor(left/tile)-1),last=Math.min(Math.ceil(w*zoom/tile)-1,Math.ceil(right/tile)+1);
  const items=[];
  for(let i=first;i<=last;i++){
    const key=zoom+':'+i;if(framesCache.has(key))continue;
    items.push({key,left:i*tile,width:Math.min(tile,w*zoom-i*tile),time:Math.min(Math.max(0,len-.025),(i*tile+tile/2)/pixelsPerSecond)})
  }
  if(!items.length)return;
  const job=++frameJob;framesPending={job,items,zoom};
  try{window.AndroidSnow.requestFrames(requestedVideo,job,JSON.stringify(items.map(i=>i.time)))}catch{framesPending=null;return}
  setTimeout(()=>{if(framesPending?.job===job){framesPending=null;requestFramesSoon()}},15000);
}
window.onSnowFrames=(request,job,images)=>{
  if(request!==requestedVideo||framesPending?.job!==job)return;
  const batch=framesPending;framesPending=null;
  if(batch.zoom===zoom){
    for(let i=0;i<batch.items.length;i++){
      const item=batch.items[i];if(!images[i]){framesCache.set(item.key,null);continue}
      const img=document.createElement('img');img.className='film-frame';img.alt='';img.src='data:image/jpeg;base64,'+images[i];img.style.left=item.left+'px';img.style.width=item.width+'px';filmFrames.appendChild(img);framesCache.set(item.key,img);
    }
    while(framesCache.size>100){const key=framesCache.keys().next().value;framesCache.get(key)?.remove();framesCache.delete(key)}
  }
  requestFramesSoon()
};
function changeZoom(value){
  const z=clamp(Math.round(value),1,64);if(z===zoom)return;
  const t=previewVideo.currentTime;zoom=z;framesCache.clear();filmFrames.replaceChildren();framesPending=null;frameJob++;fitFilm(t);
}
$('zoomMinus').addEventListener('click',()=>changeZoom(zoom/2));$('zoomPlus').addEventListener('click',()=>changeZoom(zoom*2));
film.addEventListener('scroll',()=>{
  if(state!=='ready'||mode!=='import'||pinch||Math.abs(film.scrollLeft-expectedScroll)<2)return;
  if(editorPlaying)stopEditor();
  const t=clamp(film.scrollLeft/pixelsPerSecond,0,captureLimit/1000);
  $('timelineTime').textContent=fmtFine(t)+' / '+fmtTime(Math.ceil(captureLimit/1000));
  if(!seekTimer)seekTimer=setTimeout(()=>{seekTimer=null;expectedScroll=film.scrollLeft;seekEditor(film.scrollLeft/pixelsPerSecond);syncTimeline();requestFramesSoon()},55)
},{passive:true});
film.addEventListener('pointerdown',e=>{touchStart={x:e.clientX,scroll:film.scrollLeft};});
film.addEventListener('pointerup',e=>{
  if(!touchStart||pinch||Math.abs(e.clientX-touchStart.x)>7||Math.abs(film.scrollLeft-touchStart.scroll)>5){touchStart=null;return}
  const x=e.clientX-film.getBoundingClientRect().left-film.clientWidth/2;touchStart=null;stopEditor();seekEditor((film.scrollLeft+x)/pixelsPerSecond);syncTimeline()
});
film.addEventListener('touchstart',e=>{
  if(e.touches.length===2){e.preventDefault();touchStart=null;pinch={d:Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY),zoom};stopEditor()}
},{passive:false});
film.addEventListener('touchmove',e=>{
  if(!pinch||e.touches.length!==2)return;e.preventDefault();
  const d=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
  changeZoom(pinch.zoom*d/Math.max(1,pinch.d))
},{passive:false});
film.addEventListener('touchend',e=>{if(pinch&&e.touches.length<2){pinch=null;fitFilm();touchStart=null}});
film.addEventListener('touchcancel',()=>{pinch=null;touchStart=null;fitFilm()});
window.addEventListener('resize',()=>{if(state==='ready'&&mode==='import'){framesCache.clear();filmFrames.replaceChildren();framesPending=null;fitFilm()}});
function updateMaskTip(){
  const el=$('focusTip'),msg=segmentedMaskReady?(bgPhoto?'Снег позади человека на выбранном фоне.':'Снег позади человека. Исходный фон не меняется.'):segmentFailed?'Маска недоступна: только снег перед камерой.':'Отделяю человека от фона…';
  if(el.textContent!==msg)el.textContent=msg;
  if(bgPhoto){const out=$('bgMaskStatus'),note=segmentFailed?'Не удалось отделить человека. Верни оригинальный фон.':motionJob?'Предпросмотр обновится после анализа.':segmentedMaskReady?'Фон применён.':'Отделяю человека от фона…';if(out.textContent!==note)out.textContent=note;}
}

const snowEngine=new SnowEngine(SIZE);
const sheepSprite=new Image();sheepSprite.src='lamb-plush.webp';
const sheepEngine=new SheepEngine(SIZE,sheepSprite);
const guestSprite=new Image();sheepEngine.altSprite=guestSprite;guestSprite.src='lamb-guest-plush.webp';
const guestSantaSprite=new Image();sheepEngine.santaSprite=guestSantaSprite;guestSantaSprite.src='lamb-guest-santa.webp';
const winterField=new Image();winterField.src='winter-field.webp';sheepEngine.scene=winterField;
const soundEngine=new SoundEngine();
function getAudioContext(){
  if(!audioContext){const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)throw Error('Audio unavailable');audioContext=new Ctx({latencyHint:'interactive'})}
  return audioContext
}
function effectConfig(){
  const count=Number($('sheepCount').value)||28;
  return {snowOnset:(state==='recording'||state==='processing')?(effectStartTime??exportOnset):onsetTime(),
    windVolume:Number($('windVolume').value)/100,sheepVolume:Number($('sheepVolume').value)/100,
    front:Number(density.value)/100,rear:Number(background.value)/100,ramp:rampSeconds(),
    finalOn:finalEnabled,finalStart:finalStart(),finalDuration:finalSeconds(),finalSweep:SheepEngine.sweepSeconds(finalSeconds()),layout:finalEnabled?sheepEngine.layout(count,finalSeconds()):[]}
}
function wantsEffects(){const c=effectConfig();return (c.windVolume>0&&(c.snowOnset!==null||c.finalOn))||(c.sheepVolume>0&&c.finalOn)}
async function preparePreviewEffects(){
  try{const c=getAudioContext();await c.resume();return await soundEngine.load(c)?c:null}catch{return null}
}
sheepSprite.addEventListener('load',()=>{updateFinalUI()});
guestSprite.addEventListener('load',()=>{updateFinalUI()});
guestSprite.addEventListener('error',()=>{sheepEngine.altSprite=null;updateFinalUI()});
guestSantaSprite.addEventListener('load',updateFinalUI);
guestSantaSprite.addEventListener('error',()=>{guestSantaFailed=true;sheepEngine.santaSprite=null;if(guestHat==='santa')guestHat='black';applyGuestSettings()});
sheepSprite.addEventListener('error',()=>{finalEnabled=false;updateFinalUI();message('Не удалось загрузить эффект овечек.',true)});
// Everything runs inside the local app: no microphone samples or frames leave the device.
let triggerAt=null, previewEnabled=false, previewSnowStart=0, snapCtx=null, snapInput=null, snapAnalyser=null, snapGain=null, snapBaseline=.005, snapTimeSamples=null, snapFreqSamples=null;
let segmentedMaskReady=false, segmentBusy=false, segmenter=null, segmentLast=0, segmentFailed=false;
const segInput=document.createElement('canvas'), segMask=document.createElement('canvas');segInput.width=segInput.height=segMask.width=segMask.height=BGSIZE;
const segInputCtx=segInput.getContext('2d'), segMaskCtx=segMask.getContext('2d',{willReadFrequently:true});
let segmentJob=null,lastMaskVideo=null,lastMaskTime=-1;
// Photo background is local to this editing session; the Android picker keeps
// the source video URI intact for waveform and thumbnails.
const foregroundLayer=document.createElement('canvas');foregroundLayer.width=foregroundLayer.height=SIZE;
const foregroundCtx=foregroundLayer.getContext('2d');
const TRACKSIZE=128,MATTESIZE=256;
let motionMattes=[],liveMatte=null,drawnMatte=null,alignedTime=-1,alignedVideo=null;
const matteCanvas=document.createElement('canvas'),alignedMask=document.createElement('canvas'),subjectCanvas=document.createElement('canvas');
matteCanvas.width=matteCanvas.height=MATTESIZE;
alignedMask.width=alignedMask.height=BGSIZE;
subjectCanvas.width=subjectCanvas.height=TRACKSIZE;
const matteCtx=matteCanvas.getContext('2d',{willReadFrequently:true}),alignedCtx=alignedMask.getContext('2d'),subjectCtx=subjectCanvas.getContext('2d',{willReadFrequently:true});
const matteImage=matteCtx.createImageData(MATTESIZE,MATTESIZE);
function grayOf(input){
  subjectCtx.drawImage(input,0,0,TRACKSIZE,TRACKSIZE);
  return BackgroundEngine.grayFromRGBA(subjectCtx.getImageData(0,0,TRACKSIZE,TRACKSIZE).data);
}
function getMatte(mask,t,gray){
  const small=readTrackingMask(mask,matteCanvas,MATTESIZE),raw=readTrackingMask(mask,subjectCanvas,TRACKSIZE);
  drawnMatte=null;
  return {t,gray,inside:BackgroundEngine.subjectMask(raw),alpha:BackgroundEngine.refineMatte(small,MATTESIZE)};
}
function alignPhotoMask(video,mirror){
  if(!bgPhoto||!video||video.readyState<2||video.seeking)return false;
  const time=video.currentTime,f=BackgroundEngine.nearestMatte(motionMattes,time,.27)
    ||(liveMatte?.video===video&&Math.abs(time-liveMatte.t)<=.36?liveMatte:null);
  if(!f)return false;
  if(drawnMatte===f&&alignedVideo===video&&Math.abs(alignedTime-time)<.008)return true;
  if(drawnMatte!==f){
    for(let i=0,j=0;i<f.alpha.length;i++,j+=4){matteImage.data[j]=matteImage.data[j+1]=matteImage.data[j+2]=255;matteImage.data[j+3]=f.alpha[i]}
    matteCtx.putImageData(matteImage,0,0);drawnMatte=f;
  }
  let step=null;
  if(Math.abs(time-f.t)>.012&&drawCropped(subjectCtx,video,TRACKSIZE,mirror)){
    const gray=BackgroundEngine.grayFromRGBA(subjectCtx.getImageData(0,0,TRACKSIZE,TRACKSIZE).data);
    step=BackgroundEngine.alignSubject(f.gray,gray,f.inside,TRACKSIZE,time-f.t);
  }
  alignedCtx.clearRect(0,0,BGSIZE,BGSIZE);
  alignedCtx.save();
  if(step){alignedCtx.translate(BGSIZE*(.5+step.dx/TRACKSIZE),BGSIZE*(.5+step.dy/TRACKSIZE));alignedCtx.rotate(step.angle);alignedCtx.scale(Math.exp(step.logScale),Math.exp(step.logScale));alignedCtx.drawImage(matteCanvas,-BGSIZE/2,-BGSIZE/2,BGSIZE,BGSIZE)}
  else alignedCtx.drawImage(matteCanvas,0,0,BGSIZE,BGSIZE);
  alignedCtx.restore();alignedVideo=video;alignedTime=time;lastMaskVideo=video;return true;
}
function bgHasMotion(){return $('bgMotion').checked&&mode==='import'}
function bgStrength(){return bgHasMotion()?Number($('bgMotionStrength').value)/100:0}
function recalcBgZoom(){
  if(!bgDrawable)return;
  bgRenderZoom=BackgroundEngine.overscan(bgDrawable.width,bgDrawable.height,motionPath?.samples,bgStrength(),Number($('bgZoom').value)/100);
}
function prepareBgDrawable(){
  if(!bgPhoto)return;
  const w=bgPhoto.naturalWidth,h=bgPhoto.naturalHeight,k=Math.min(1,2400/Math.max(w,h));
  const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));
  const g=c.getContext('2d');g.drawImage(bgPhoto,0,0,c.width,c.height);
  const blur=Number($('bgBlur').value);
  if(blur>0&&'filter' in g){g.filter='blur('+(blur*Math.min(c.width,c.height)/SIZE).toFixed(2)+'px)';g.drawImage(bgPhoto,0,0,c.width,c.height);g.filter='none'}
  bgDrawable=c;recalcBgZoom();
}
function paintPhoto(target,t){
  if(!bgDrawable)return false;
  const pose=BackgroundEngine.poseAt(motionPath?.samples,t);
  return BackgroundEngine.drawPhoto(target,bgDrawable,SIZE,pose,bgStrength(),bgRenderZoom);
}
function compositePhoto(target,video,mirror,t){
  if(!bgDrawable||!segmentedMaskReady)return false;
  foregroundCtx.clearRect(0,0,SIZE,SIZE);
  if(!drawCropped(foregroundCtx,video,SIZE,mirror))return false;
  foregroundCtx.save();foregroundCtx.globalCompositeOperation='destination-in';
  foregroundCtx.drawImage(alignedMask,0,0,SIZE,SIZE);foregroundCtx.restore();
  if(!paintPhoto(target,t))return false;
  target.drawImage(foregroundLayer,0,0);return true;
}
function updateBgUI(){
  const has=!!bgPhoto,working=!!motionJob;
  $('bgThumbnail').hidden=!has;$('removeBg').hidden=!has;
  $('bgSettings').hidden=!has;$('bgEmptyNote').hidden=has;
  $('bgMotionStrengthRow').hidden=!$('bgMotion').checked;
  $('bgMotionStrengthText').value=$('bgMotionStrength').value+'%';
  $('bgZoomText').value=$('bgZoom').value+'%';$('bgBlurText').value=$('bgBlur').value;
  $('bgProgress').hidden=!working;
  $('playPreview').disabled=working;
  if(state==='ready'&&mode==='import')start.disabled=!canExport();
  if(!has)return;
  let m='';
  if(working)m='Контуры и движение камеры… '+Math.round(motionJob.progress*100)+'%';
  else if(!$('bgMotion').checked)m='Фон неподвижен.';
  else if(mode!=='import')m='Движение определяется после записи или импорта видео.';
  else if(motionError)m=motionError;
  else if(motionPath)m=motionPath.quality>=.4?'Движение рассчитано. Можно перематывать видео.':'Мало заметных деталей фона. Ненадёжные участки останутся неподвижными.';
  else m='Ожидаю видео для анализа.';
  $('bgTrackStatus').textContent=m;
  if(working)$('bgProgress').value=Math.round(motionJob.progress*100);
}
function stopMotionAnalysis(clear=true){
  if(motionJob){motionJob.cancelled=true;try{motionJob.video?.pause()}catch{}motionJob=null}
  if(clear){motionPath=null;motionError='';motionMattes=[];liveMatte=null;drawnMatte=null;alignedTime=-1;alignedVideo=null}
  recalcBgZoom();updateBgUI();
}
function readTrackingMask(mask,c,n=TRACKSIZE){
  const g=c.getContext('2d',{willReadFrequently:true});g.clearRect(0,0,n,n);g.drawImage(mask,0,0,n,n);
  const p=g.getImageData(0,0,n,n).data,out=new Uint8Array(n*n);
  let min=255,max=0;for(let i=3;i<p.length;i+=16){min=Math.min(min,p[i]);max=Math.max(max,p[i])}
  const alpha=max-min>20;
  for(let i=0,j=0;i<p.length;i+=4,j++)out[j]=alpha?p[i+3]:Math.max(p[i],p[i+1],p[i+2]);
  return out;
}
const nap=ms=>new Promise(r=>setTimeout(r,ms));
async function getTrackingMask(input,maskCanvas,job,t,gray){
  if(!segmenter||segmentFailed)return null;
  let wait=0;while(segmentBusy&&!job.cancelled&&wait<250){wait++;await nap(12)}
  if(segmentBusy||job.cancelled||segmentFailed)return null;
  const task={kind:'motion',request:job.request,job,mask:null,matte:null,canvas:maskCanvas,t,gray};
  segmentJob=task;segmentBusy=true;
  let timer=null;
  try{
    await Promise.race([segmenter.send({image:input}),new Promise((_,j)=>{timer=setTimeout(()=>j(Error('mask timeout')),12000)})]);
    return task;
  }catch(e){segmentFailed=true;segmentedMaskReady=false;return null}
  finally{clearTimeout(timer);segmentBusy=false;if(segmentJob===task)segmentJob=null}
}
function waitScanFrame(video){
  return new Promise(resolve=>{
    let done=false,id=null;
    const finish=t=>{if(done)return;done=true;clearTimeout(timer);if(id!==null)try{video.cancelVideoFrameCallback(id)}catch{}resolve(t)};
    const timer=setTimeout(()=>finish(video.currentTime),85);
    if(video.requestVideoFrameCallback)id=video.requestVideoFrameCallback((now,meta)=>finish(meta.mediaTime));
  })
}
async function analyseMotion(){
  if(!bgPhoto||!importURL||state!=='ready')return;
  if(motionPath&&motionMattes.length>=2&&!motionError){recalcBgZoom();updateBgUI();return}
  stopMotionAnalysis(true);
  stopEditor();initSegmentation();
  const job={request:requestedVideo,cancelled:false,progress:0,video:null};motionJob=job;
  const scan=document.createElement('video');job.video=scan;scan.muted=true;scan.playsInline=true;scan.preload='auto';
  scan.style.cssText='position:fixed;left:-1000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
  document.body.appendChild(scan);
  updateBgUI();
  const input=document.createElement('canvas'),mc=document.createElement('canvas'),modelInput=document.createElement('canvas');
  input.width=input.height=mc.width=mc.height=TRACKSIZE;modelInput.width=modelInput.height=BGSIZE;
  const modelCtx=modelInput.getContext('2d'),g=input.getContext('2d',{willReadFrequently:true}),track=new BackgroundEngine.MotionTrack(TRACKSIZE),len=captureLimit/1000;
  const mattes=[];let last=-1,rate=1.35,stalled=0,previousClock=-1;
  async function sample(t){
    if(job.cancelled||scan.readyState<2||scan.seeking||t<=last+.074)return false;
    if(!drawCropped(modelCtx,scan,BGSIZE,false))return false;
    g.drawImage(modelInput,0,0,TRACKSIZE,TRACKSIZE);
    const pixels=BackgroundEngine.grayFromRGBA(g.getImageData(0,0,TRACKSIZE,TRACKSIZE).data);
    const started=performance.now(),result=await getTrackingMask(modelInput,mc,job,t,pixels);
    if(job.cancelled||job.request!==requestedVideo)return false;
    track.add(t,pixels,result?.mask);if(result?.matte)mattes.push(result.matte);last=t;
    const spent=(performance.now()-started)/1000;
    if(spent>0.025){rate=rate*.70+clamp(.105/Math.max(.042,spent),.55,1.65)*.30;scan.playbackRate=rate}
    job.progress=clamp(t/Math.max(.05,len));updateBgUI();return true;
  }
  try{
    scan.src=importURL;scan.load();await waitVideoReady(scan);await seekToStart(scan);
    if(job.cancelled)return;
    await sample(0);if(job.cancelled)return;
    scan.playbackRate=rate;await scan.play();
    while(!job.cancelled&&job.request===requestedVideo&&!scan.ended&&scan.currentTime<len-.015){
      const t=await waitScanFrame(scan);if(job.cancelled)break;
      if(Math.abs(scan.currentTime-previousClock)<.002){if(++stalled>150)throw new Error('tracking stalled')}else stalled=0;
      previousClock=scan.currentTime;
      if(Number.isFinite(t)&&t<len)await sample(t);
      else if(scan.currentTime<len)await sample(scan.currentTime);
    }
    if(!job.cancelled&&job.request===requestedVideo){
      const end=Math.min(len,scan.currentTime);if(end>last+.04)await sample(end);
      motionPath=track.finish();motionMattes=mattes;
      if(motionPath.count<2)motionError='Недостаточно кадров для отслеживания; фон неподвижен.';
    }
  }catch(e){
    if(!job.cancelled){motionPath=track.finish();motionMattes=mattes;motionError='Не удалось закончить анализ. Движение ограничено доступными кадрами.'}
  }finally{
    try{scan.pause();scan.removeAttribute('src');scan.load();scan.remove()}catch{}
    if(motionJob===job){motionJob=null;segmentedMaskReady=false;lastMaskTime=-1;recalcBgZoom();updateBgUI();syncTimeline()}
  }
}
async function loadBgPhoto(file){
  if(!file)return;const req=++bgPhotoRequest;
  stopEditor();const url=URL.createObjectURL(file),img=new Image();
  try{
    await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url});
    if(req!==bgPhotoRequest){URL.revokeObjectURL(url);return}
    if(!img.naturalWidth||!img.naturalHeight)throw Error('image');
    if(bgPhotoURL)URL.revokeObjectURL(bgPhotoURL);bgPhotoURL=url;bgPhoto=img;$('bgThumbnail').src=url;
    prepareBgDrawable();selectTab('bg');updateBgUI();initSegmentation();
    analyseMotion();
  }catch(e){URL.revokeObjectURL(url);message('Не удалось открыть фото. Попробуй JPG или PNG.',true)}
}
function removeBgPhoto(){
  ++bgPhotoRequest;stopMotionAnalysis(false);if(bgPhotoURL)URL.revokeObjectURL(bgPhotoURL);
  bgPhotoURL=null;bgPhoto=bgDrawable=null;segmentedMaskReady=false;lastMaskVideo=null;lastMaskTime=-1;$('bgThumbnail').removeAttribute('src');updateBgUI();syncTimeline();
}
$('chooseBg').addEventListener('click',()=>$('bgPhotoFile').click());
$('bgPhotoFile').addEventListener('change',e=>{const f=e.target.files?.[0];e.target.value='';if(f)loadBgPhoto(f)});
$('removeBg').addEventListener('click',removeBgPhoto);
$('bgMotion').addEventListener('change',()=>{if(!motionJob)analyseMotion();recalcBgZoom();updateBgUI()});
for(const id of ['bgMotionStrength','bgZoom'])$(id).addEventListener('input',()=>{recalcBgZoom();updateBgUI()});
$('bgBlur').addEventListener('input',()=>{prepareBgDrawable();updateBgUI()});
async function waitBackgroundMask(video,mirror){
  if(!bgPhoto)return true;
  const end=performance.now()+12000;
  while(performance.now()<end&&!segmentFailed){
    if(alignPhotoMask(video,mirror)){segmentedMaskReady=true;return true}
    updateSegmentation(video,mirror,performance.now());await nap(35);
  }
  return false;
}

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
  if(!bgPhoto&&(foreground< BGSIZE*BGSIZE*.005||foreground>BGSIZE*BGSIZE*.995))return false;
  segMaskCtx.putImageData(data,0,0);return true;
}
function initSegmentation(){
  if(segmenter||segmentFailed)return;if(!window.SelfieSegmentation){segmentFailed=true;return}
  try{
    segmenter=new window.SelfieSegmentation({locateFile:file=>'segmentation/'+file});
    segmenter.setOptions({modelSelection:1});
    segmenter.onResults(r=>{
      if(!r.segmentationMask||!segmentJob||segmentJob.request!==requestedVideo)return;
      if(segmentJob.kind==='motion'){
        if(!segmentJob.job.cancelled)try{segmentJob.mask=readTrackingMask(r.segmentationMask,segmentJob.canvas);segmentJob.matte=getMatte(r.segmentationMask,segmentJob.t,segmentJob.gray)}catch{}
        return;
      }
      if(mode==='import'&&(segmentJob.video!==imported||Math.abs(imported.currentTime-segmentJob.time)>.60))return;
      try{if(bgPhoto&&segmentJob.gray){liveMatte={...getMatte(r.segmentationMask,segmentJob.time,segmentJob.gray),video:segmentJob.video};segmentedMaskReady=true}else segmentedMaskReady=normalizeMask(r.segmentationMask)}catch(e){segmentFailed=true;segmentedMaskReady=false}
    });
  }catch(e){segmentFailed=true;segmenter=null}
}
function updateSegmentation(video,mirror,now){
  if(motionJob||!segmenter||segmentFailed||segmentBusy||now-segmentLast<(bgPhoto?55:90)||!video||video.readyState<2||video.seeking)return;
  if(bgPhoto&&BackgroundEngine.nearestMatte(motionMattes,video.currentTime,.27))return;
  if(video.paused&&segmentedMaskReady&&lastMaskVideo===video&&Math.abs(video.currentTime-lastMaskTime)<.008&&(!bgPhoto||liveMatte?.video===video))return;
  segmentLast=now;segInputCtx.clearRect(0,0,BGSIZE,BGSIZE);if(!drawCropped(segInputCtx,video,BGSIZE,mirror))return;
  segmentBusy=true;segmentJob={request:requestedVideo,time:video.currentTime,video,gray:bgPhoto?grayOf(segInput):null};lastMaskVideo=video;lastMaskTime=video.currentTime;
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
  if(mode==='import'||triggerMode!=='auto'||!snapAnalyser||state!=='recording'||effectStartTime!==null||now-startedAt<350)return;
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
function drawCropped(target,video,size,mirror=false){
  if(!video||video.readyState<2||!video.videoWidth)return false;
  const sw=video.videoWidth,sh=video.videoHeight,crop=Math.min(sw,sh), sx=(sw-crop)/2,sy=(sh-crop)/2;
  target.save();if(mirror){target.translate(size,0);target.scale(-1,1)}
  target.drawImage(video,sx,sy,crop,crop,0,0,size,size);target.restore();
  return true;
}
function draw(now){
  if(state==='done'){animation=requestAnimationFrame(draw);return}
  // Do not render a 30 fps export or preview overlay at the device's 60/120 Hz
  // display refresh rate. Native preview video continues playing independently.
  if((state==='ready'||state==='recording')&&now-lastFrame<28){animation=requestAnimationFrame(draw);return}
  lastFrame=now;
  const activeVideo=mode==='import'?imported:mode==='camera'&&cameraStream?source:null, mirror=mode==='camera'&&facing==='user';
  // During ordinary preview, WebView presents the original <video> element
  // directly with its original sound. Canvas contains ONLY transparent snow.
  // Preserve direct native audio. Photo compositing alone needs video pixels.
  const directPreview=!bgPhoto&&mode==='import'&&state==='ready'&&imported===previewVideo&&previewVideo.readyState>=2&&previewVideo.videoWidth>0;
  ctx.clearRect(0,0,SIZE,SIZE);
  if(!directPreview){ctx.fillStyle='#101010';ctx.fillRect(0,0,SIZE,SIZE)}
  const aperture=SIZE/2-2;
  ctx.save();ctx.beginPath();ctx.arc(SIZE/2,SIZE/2,aperture,0,Math.PI*2);ctx.clip();
  const drawn=directPreview?true:drawCropped(ctx,activeVideo,SIZE,mirror);
  if(!drawn){const g=ctx.createRadialGradient(320,270,5,320,270,530);g.addColorStop(0,'#2d4d70');g.addColorStop(1,'#101522');ctx.fillStyle=g;ctx.fillRect(0,0,SIZE,SIZE)}
  const finalCovered=drawn&&mode==='import'&&finalEnabled&&sheepEngine.ready()&&(state==='ready'||state==='recording')&&sheepEngine.coverage(finalProgress(imported.currentTime),finalSeconds());
  if(drawn&&!finalCovered)updateSegmentation(activeVideo,mirror,now);
  const planned=mode==='import'?(state==='recording'?exportOnset:onsetTime()):triggerMode==='manual'?selectedSnowTime:null;
  if(state==='recording'&&planned!==null&&effectStartTime===null&&elapsedSeconds()>=planned){
    effectStartTime=planned;triggerAt=now;$('manualSnow').disabled=true;$('manualSnow').textContent='❄ Метель включена · '+fmtFine(effectStartTime);
  }
  detectSnap(now);
  const sourceSec=mode==='import'&&drawn?imported.currentTime:state==='recording'?elapsedSeconds():now/1000;
  let snowAge=null;
  if(!drawn)snowAge=Math.max(8,sourceSec);
  else if(state==='recording'&&effectStartTime!==null)snowAge=sourceSec-effectStartTime;
  else if(state==='ready'&&mode==='import'&&onsetTime()!==null)snowAge=sourceSec-onsetTime();
  else if(previewEnabled)snowAge=(now-previewSnowStart)/1000;
  const foreground=Number(density.value)/100,rear=Number(background.value)/100;
  const hasMask=drawn&&(bgPhoto&&!finalCovered?alignPhotoMask(activeVideo,mirror):segmentedMaskReady);
  if(bgPhoto&&!finalCovered&&hasMask)segmentedMaskReady=true;
  const finalU=drawn&&mode==='import'&&(state==='ready'||state==='recording')?finalProgress(sourceSec):0;
  // The finale gradually covers the circle with moving snow, then reveals toys.
  // Leave the original snowfall/segmentation untouched before the finale.
  if(drawn&&bgPhoto&&hasMask&&!finalCovered)compositePhoto(ctx,activeVideo,mirror,sourceSec);
  if(snowAge!==null&&snowAge>0&&hasMask&&!finalCovered)
    snowEngine.behind(ctx,bgPhoto?alignedMask:segMask,snowAge,rear,rampSeconds());
  if(finalU>0)sheepEngine.draw(ctx,finalU,Number($('sheepCount').value)||28,finalSeconds(),Number($('sheepSize').value)/100,bgPhoto&&$('bgInFinal').checked?(g=>paintPhoto(g,sourceSec)):null);
  if(snowAge!==null&&snowAge>0&&!finalCovered)snowEngine.front(ctx,snowAge,foreground,effectAt(snowAge,0,.8));
  ctx.globalAlpha=1;ctx.restore();
  // A clean neutral circular video rim (not a messenger-specific interface).
  // The actual shared attachment is still a standard square video file.
  ctx.save();ctx.lineWidth=2;ctx.strokeStyle='rgba(236,239,241,.62)';
  ctx.beginPath();ctx.arc(SIZE/2,SIZE/2,aperture-1,0,Math.PI*2);ctx.stroke();
  if(drawn&&(mode==='import'||state==='recording')){
    const progress=clamp(sourceSec/Math.max(.05,captureLimit/1000));
    if(progress>.002){ctx.lineWidth=3.0;ctx.strokeStyle='rgba(255,255,255,.92)';
      ctx.lineCap='round';ctx.beginPath();ctx.arc(SIZE/2,SIZE/2,aperture-1,-Math.PI/2,-Math.PI/2+progress*Math.PI*2);ctx.stroke()}
  }
  ctx.restore();
  if(drawn&&mode==='import'&&soundEngine.active&&((state==='recording'&&!imported.paused)||(state==='ready'&&editorPlaying)))soundEngine.update(sourceSec,effectConfig());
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
  state=next;document.querySelector('.app').dataset.state=state;
  const rec=state==='recording', ready=state==='ready', done=state==='done', pending=state==='loading'||state==='processing';
  $('empty').hidden=state!=='idle'&&state!=='loading';
  canvas.hidden=done;result.hidden=!done;previewVideo.hidden=!(mode==='import'&&(ready||next==='loading'));timer.hidden=!rec;rim.classList.toggle('recording',rec);
  flip.hidden=mode!=='camera';flip.disabled=!ready;mic.disabled=rec||pending||done;
  density.disabled=done||pending||rec; background.disabled=done||pending||rec; ramp.disabled=done||pending||rec;
  $('finalToggle').disabled=done||pending||rec;$('finalDuration').disabled=done||pending||rec;$('sheepCount').disabled=done||pending||rec;$('sheepSize').disabled=done||pending||rec;
  updateFinalUI();
  $('windVolume').disabled=done||pending||rec;$('sheepVolume').disabled=done||pending||rec;
  for(const id of ['chooseBg','removeBg','bgMotion','bgMotionStrength','bgZoom','bgBlur','bgInFinal'])$(id).disabled=done||pending||rec;
  $('inputs').hidden=state!=='idle'; $('effects').hidden=done||rec||state==='idle'||state==='loading';
  $('replace').disabled=rec||pending;
  $('newCapture').disabled=rec||pending;
  $('focusTip').hidden=!ready;
  $('timelineEditor').hidden=!(ready&&mode==='import');
  $('processingBar').hidden=!rec;
  $('processProgress').max=captureLimit/1000;
  $('previewSnow').hidden=!ready||mode==='import';$('previewSnow').textContent=previewEnabled?'Остановить предпросмотр':'❄ Предпросмотр снега';
  $('manualSnow').hidden=!rec;$('manualSnow').disabled=effectStartTime!==null;
  $('sensitivity').disabled=rec||pending||triggerMode==='manual';

  start.hidden=done||state==='idle'||state==='loading';start.disabled=pending||(ready&&mode==='import'&&!canExport());
  start.classList.toggle('is-recording',rec);
  start.querySelector('span:last-child').textContent=rec?(mode==='import'?'Остановить обработку':'Остановить запись'):ready?(mode==='import'?'Обработать видео':'Записать кружочек'):state==='processing'?'Сохраняю видео…':'Обработать видео';
  $('actions').hidden=!done;
}
function stopCamera(){if(cameraStream){cameraStream.getTracks().forEach(t=>t.stop());cameraStream=null}source.srcObject=null}
function releaseImportAudio(){
  soundEngine.stop();
  if(importAudioNode&&importAudioInput){try{importAudioNode.disconnect(importAudioInput)}catch{}}
  for(const node of [importAudioInput,importAudioLimiter])try{node?.disconnect()}catch{}
  importAudioInput=importAudioLimiter=null;
  if(importAudioDestination){importAudioDestination.stream.getTracks().forEach(t=>t.stop());importAudioDestination=null}
}
function unloadImport(){
  ++bgPhotoRequest;stopMotionAnalysis(true);
  stopEditor();releaseImportAudio();
  for(const video of [previewVideo,renderVideo]){video.pause();video.muted=true;video.removeAttribute('src');video.load()}
  imported=previewVideo;lastMaskVideo=null;lastMaskTime=-1;
  if(importURL)URL.revokeObjectURL(importURL);importURL=null;importDuration=0;
}
function waitVideoReady(video){
  return new Promise((resolve,reject)=>{
    if(video.readyState>=2){resolve();return}
    const cleanup=()=>{clearTimeout(timeout);video.removeEventListener('loadeddata',ok);video.removeEventListener('error',fail)};
    const ok=()=>{cleanup();resolve()};const fail=()=>{cleanup();reject(new Error('invalid video'))};
    const timeout=setTimeout(()=>{cleanup();reject(new Error('video load timeout'))},12000);
    video.addEventListener('loadeddata',ok,{once:true});video.addEventListener('error',fail,{once:true});
    video.play().catch(()=>{});
  });
}
async function seekToStart(video){
  video.pause();
  if(video.currentTime<.004&&!video.seeking)return;
  await new Promise((resolve,reject)=>{
    const done=()=>{clearTimeout(timeout);video.removeEventListener('seeked',done);resolve()};
    const timeout=setTimeout(()=>{video.removeEventListener('seeked',done);reject(new Error('seek timeout'))},4500);
    video.addEventListener('seeked',done,{once:true});video.currentTime=0;
  });
}
async function prepareRenderVideo(){
  sheepEngine.reset();
  // A separate decoder is used for export only. The preview player is never
  // attached to a MediaElementAudioSourceNode, which would reroute its audio.
  imported=renderVideo;renderVideo.muted=true;
  if(renderVideo.getAttribute('src')!==importURL){renderVideo.src=importURL;renderVideo.load()}
  await waitVideoReady(renderVideo);await seekToStart(renderVideo);
  segmentedMaskReady=false;lastMaskVideo=null;lastMaskTime=-1;
}
function returnToPreview(){sheepEngine.reset();renderVideo.pause();renderVideo.muted=true;imported=previewVideo;segmentedMaskReady=false;lastMaskVideo=null;lastMaskTime=-1}

window.onNativeCaptureError=(error)=>message(error,error!=='Запись отменена.');
function fmtTime(sec){sec=Math.max(0,Math.floor(sec));return String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0')}
async function openCamera(){
  if(window.AndroidSnow?.armNativeCapture){
    try{window.AndroidSnow.armNativeCapture();$('captureFile').click();message('Открываю камеру Android…');return}
    catch(e){message('Не удалось открыть камеру Android.',true);return}
  }
  sheepEngine.newCostumeSeed();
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
  sheepEngine.newCostumeSeed();
  const req=++requestedVideo;stopCamera();unloadImport();releaseSnap();segmentedMaskReady=false;previewEnabled=false;triggerAt=null;mode='import';initSegmentation();setState('loading');message('Открываю видео…');
  try{
    importURL=URL.createObjectURL(selected);imported.muted=true;imported.src=importURL;imported.load();
    await waitVideoReady(previewVideo);await seekToStart(previewVideo);
    if(req!==requestedVideo)return;
    imported.pause();
    importDuration=Number.isFinite(imported.duration)?imported.duration:60;
    captureLimit=Math.min(MAX_MS,importDuration*1000);
    configureTimeline();setState('ready');fitFilm(0);syncTimeline();requestAnimationFrame(()=>fitFilm(previewVideo.currentTime));startAudioScan();
    message(importDuration>60?'Обработаются первые 60 секунд.':'Выбери момент запуска.');
    if(bgPhoto){updateBgUI();analyseMotion()}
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
  const fx=wantsEffects();
  if(!micEnabled&&!fx){imported.muted=true;return true}
  try{
    const c=getAudioContext();await c.resume();releaseImportAudio();
    importAudioDestination=c.createMediaStreamDestination();importAudioInput=c.createGain();importAudioInput.gain.value=1;
    importAudioLimiter=c.createDynamicsCompressor();importAudioLimiter.threshold.value=-4;importAudioLimiter.knee.value=5;importAudioLimiter.ratio.value=12;importAudioLimiter.attack.value=.003;importAudioLimiter.release.value=.12;
    importAudioInput.connect(importAudioLimiter);importAudioLimiter.connect(importAudioDestination);
    if(micEnabled){
      if(!importAudioNode)importAudioNode=c.createMediaElementSource(renderVideo);
      importAudioNode.connect(importAudioInput);imported.muted=false
    }else imported.muted=true;
    let ok=true;
    if(fx){ok=await soundEngine.load(c);if(ok)ok=soundEngine.start(c,importAudioInput)}
    if(!micEnabled&&!ok){releaseImportAudio();return false}
    importAudioDestination.stream.getAudioTracks().forEach(t=>stream.addTrack(t));return ok
  }catch(e){imported.muted=true;releaseImportAudio();return false}
}
async function beginRecording(){
  if((mode==='camera'&&!cameraStream)||(mode==='import'&&!importURL)||!canvas.captureStream||typeof MediaRecorder==='undefined'){message('Обработка видео на этом устройстве недоступна.',true);return}
  const exporting=mode==='import';
  if(exporting&&!canExport()){message(motionJob?'Дождись анализа движения камеры.':bgPhoto&&segmentFailed?'Верни исходный фон: маска недоступна.':'Выбери начало снега, фон или включи финал.',true);return}
  exportOnset=exporting?onsetTime():null;
  stopEditor();setState('processing');message(exporting?'Подготавливаю обработку…':'Подготавливаю запись…');resetTrigger();
  let audioOK=true;
  try{
    captureLimit=exporting?Math.min(MAX_MS,importDuration*1000):MAX_MS;
    if(exporting)await prepareRenderVideo();
    if(bgPhoto&&!await waitBackgroundMask(exporting?renderVideo:source,!exporting&&facing==='user'))throw new Error('background mask');
    // Allow an opaque first composition before captureStream starts.
    await new Promise(resolve=>requestAnimationFrame(resolve));
    recordingStream=canvas.captureStream(30);
    if(exporting)audioOK=await addImportedAudio(recordingStream);
    else if(micEnabled)cameraStream.getAudioTracks().forEach(t=>recordingStream.addTrack(t));
    const snapOK=!exporting&&triggerMode==='auto'?await armSnap(false):true;
    recorder=chooseRecorder(recordingStream);chunks=[];
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    recorder.onerror=e=>{clearTimeout(stopDeadline);imported.pause();releaseSnap();releaseImportAudio();if(exporting)returnToPreview();message('Ошибка записи. Попробуй ещё раз.',true);setState('ready');if(recordingStream)recordingStream.getVideoTracks().forEach(t=>t.stop());};
    recorder.onstop=finishRecording;
    recorder.start();startedAt=performance.now();$('seconds').textContent='00:00';$('timer').querySelector('.limit').textContent='/ '+fmtTime(Math.ceil(captureLimit/1000));setState('recording');
    message(exporting?(exportOnset===null?(finalEnabled?'Обработка финала…':'Обработка фона…'):'Метель начнётся на '+fmtFine(exportOnset)+'.'):triggerMode==='manual'?'Метель начнётся на '+fmtFine(selectedSnowTime)+'.':'Идёт запись — щёлкни пальцами.',!audioOK);
    if(!audioOK)message('Не удалось подключить часть звука. Проверь готовое видео.',true);
    if(!snapOK){$('snapInfo').textContent='Детектор звука недоступен.';message('Детектор щелчка недоступен. Включи метель кнопкой.',true)}
    if(exporting)await imported.play();
    stopDeadline=setTimeout(stopRecording,captureLimit+1500);
  }catch(e){
    imported.pause();releaseSnap();releaseImportAudio();
    if(recorder&&recorder.state!=='inactive'){recorder.onstop=null;recorder.stop()}
    if(recordingStream)recordingStream.getVideoTracks().forEach(t=>t.stop());if(exporting)returnToPreview();setState('ready');message(bgPhoto&&e.message==='background mask'?'Не удалось отделить человека. Верни оригинальный фон и попробуй снова.':'Не удалось начать обработку видео. Попробуй другое MP4.',true)
  }
}
function stopRecording(){if(state!=='recording')return;soundEngine.stop();clearTimeout(stopDeadline);if(mode==='import')imported.pause();setState('processing');message('Сохраняю видео…');if(recorder&&recorder.state!=='inactive')recorder.stop()}
function finishRecording(){
  if(recordingStream)recordingStream.getVideoTracks().forEach(t=>t.stop());
  recordingStream=null;releaseSnap();releaseImportAudio();
  if(mode==='import')returnToPreview();
  if(!chunks.length){setState('ready');message('Получился пустой файл. Попробуй ещё раз.',true);return}
  const raw=chunks[0]?.type||recorder?.mimeType||'video/webm', mp4=raw.includes('mp4'), type=mp4?'video/mp4':'video/webm',ext=mp4?'mp4':'webm';
  const stamp=new Date().toISOString().replace(/[:.]/g,'-');
  file=new File(chunks,'SnowCircle-'+stamp+'.'+ext,{type});
  if(fileURL)URL.revokeObjectURL(fileURL);fileURL=URL.createObjectURL(file);result.src=fileURL;result.load();
  if(mode==='camera')stopCamera();else stopEditor()
  setState('done');message(mp4?'MP4 готов. Нажми «Поделиться», чтобы выбрать приложение.':'Видео готово в WebM. Для некоторых приложений может потребоваться MP4.');
}
$('choose').addEventListener('click',()=>$('videoFile').click());
$('replace').addEventListener('click',()=>$('videoFile').click());
$('newCapture').addEventListener('click',openCamera);
$('newCaptureDone').addEventListener('click',openCamera);
$('capture').addEventListener('click',openCamera);
$('previewSnow').addEventListener('click',()=>{if(state!=='ready')return;previewEnabled=!previewEnabled;if(previewEnabled)previewSnowStart=performance.now();$('previewSnow').textContent=previewEnabled?'Остановить предпросмотр':'❄ Предпросмотр снега';});
$('manualSnow').addEventListener('click',()=>activateSnow(true));
$('finishEarly').addEventListener('click',()=>stopRecording());
$('timeline').addEventListener('input',e=>{stopEditor();seekEditor(Number(e.target.value))});
$('autoMode').addEventListener('click',()=>{setTriggerMode('auto');applyCandidates();if(autoTime!==null){stopEditor();seekEditor(autoTime)}});
$('manualMode').addEventListener('click',()=>chooseManual(onsetTime()??imported.currentTime,false));
$('snowTime').addEventListener('input',e=>chooseManual(Number(e.target.value)));
$('setSnowHere').addEventListener('click',()=>{const t=seekTimer?film.scrollLeft/pixelsPerSecond:imported.currentTime;chooseManual(t,true)});
$('nudgeBack').addEventListener('click',()=>chooseManual((onsetTime()??imported.currentTime)-.1));
$('nudgeNext').addEventListener('click',()=>chooseManual((onsetTime()??imported.currentTime)+.1));
$('playPreview').addEventListener('click',async()=>{
  if(state!=='ready'||mode!=='import'||motionJob)return;
  if(editorPlaying||editorStarting){stopEditor()}
  else {
    if(imported.currentTime>=captureLimit/1000-.05)imported.currentTime=0;
    try{
      const wanted=wantsEffects(),token=++editorStartToken;editorStarting=true;
      const fxContext=await preparePreviewEffects();
      if(token!==editorStartToken||state!=='ready'||mode!=='import')return;
      const fxOK=fxContext?soundEngine.start(fxContext,fxContext.destination):false;
      previewVideo.muted=!micEnabled;await previewVideo.play();
      if(token!==editorStartToken||state!=='ready'||mode!=='import')return;
      editorStarting=false;editorPlaying=true;
      if(wanted&&!fxOK)message('Звуки эффектов недоступны на этом устройстве.',true);
    }catch(e){stopEditor();message('Не удалось воспроизвести видео.',true)}
  }
  syncTimeline();
});
$('sensitivity').addEventListener('input',()=>{const v=Number($('sensitivity').value);$('sensitivityText').value=v<35?'Низкая':v>75?'Высокая':'Средняя';if(mode==='import'&&triggerMode==='auto'){applyCandidates();if(autoTime!==null&&!editorPlaying)seekEditor(autoTime)}});
$('live').addEventListener('click',openCamera);
for(const id of ['videoFile','captureFile'])$(id).addEventListener('change',e=>{const f=e.target.files?.[0];e.target.value='';if(f)loadImport(f)});
start.addEventListener('click',()=>{if(state==='ready')beginRecording();else if(state==='recording')stopRecording()});
flip.addEventListener('click',()=>{if(state!=='ready'||mode!=='camera')return;facing=facing==='user'?'environment':'user';openCamera()});
mic.addEventListener('click',()=>{if(state!=='idle'&&state!=='ready')return;micEnabled=!micEnabled;mic.setAttribute('aria-pressed',String(micEnabled));mic.querySelector('span').textContent=micEnabled?'Оригинал вкл.':'Оригинал выкл.';if(state==='ready'&&mode==='import'&&editorPlaying)previewVideo.muted=!micEnabled;if(state==='ready'&&mode==='camera')openCamera()});
density.addEventListener('input',()=>{$('densityText').value=density.value+'%'});
background.addEventListener('input',()=>{$('backgroundText').value=background.value+'%'});
ramp.addEventListener('input',()=>{$('rampText').value=String(rampSeconds()).replace('.',',')+' с'});
for(const video of [previewVideo,renderVideo])video.addEventListener('ended',()=>{if(video!==imported)return;if(state==='recording'&&mode==='import')stopRecording();else if(state==='ready'){stopEditor();syncTimeline()}});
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
  if(mode==='import'&&importURL){returnToPreview();imported.pause();imported.currentTime=0;editorPlaying=false;segmentedMaskReady=false;setState('ready');fitFilm(0);refreshSnapUI();syncTimeline();message('Измени момент запуска или эффект и обработай видео снова.')}
  else{mode=null;setState('idle');message('Выбери видео или включи камеру.')}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='recording')stopRecording()});
window.addEventListener('pagehide',()=>{if(state==='recording')stopRecording();if(bgPhotoURL)URL.revokeObjectURL(bgPhotoURL);stopCamera();unloadImport();soundEngine.stop();if(audioContext)audioContext.close().catch(()=>{});cancelAnimationFrame(animation)});
setState('idle');initSegmentation();animation=requestAnimationFrame(draw);
