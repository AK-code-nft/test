from PIL import Image,ImageFilter
from pathlib import Path
import numpy as np,json,math,os
p=Path(os.environ.get('SC_RENDER_DIR','/tmp/snowcircle-rig'));out=Path(__file__).resolve().parents[1]/'app/src/main/assets'
N=224;cols=12
actions={'idle':12,'run':20,'air':12,'fall':16,'land':12,'roll':20,'flop':14,'sitdown':12,'sit':8}
data={'cell':N,'cols':cols,'base':round(211*N/248,2),'pivot':round(100*N/248,2),'unit':round(174*N/248,2),'actions':{},'bases':{},'total':sum(actions.values())}
idx=0
for a,n in actions.items():
 data['actions'][a]={'start':idx,'n':n,'loop':a in ['idle','run','fall','sit']};idx+=n
for kind in ['santa','guest']:
 atlas=Image.new('RGBA',(cols*N,math.ceil(idx/cols)*N),(0,0,0,0));bases=[]
 for action,n in actions.items():
  bs=[]
  for i in range(n):
   f=p/f'{kind}-{action}-{i:02}.png'
   if not f.exists() and kind=='guest' and action in ['idle','sitdown','sit']:f=p/'guest-run-00.png'
   assert f.exists(),f
   im=Image.open(f).convert('RGBA')
   arr=np.asarray(im);y,x=np.where(arr[:,:,3]>128);assert len(y)>1000
   # Lock lower silhouette to its snow contact during the actual tumble.
   # Airborne poses keep a consistent world pivot instead of shifting
   # up/down with their tucked legs.
   b=float(np.percentile(y,99.7))+2
   bs.append(b)
   i2=data['actions'][action]['start']+i
   im=im.resize((N,N),Image.Resampling.LANCZOS)
   atlas.paste(im,(i2%cols*N,i2//cols*N))
   if kind=='santa' and action=='idle' and i==0:
    crop=im.crop(im.getbbox());crop.resize((round(crop.width*200/crop.height),200),Image.Resampling.LANCZOS).save(out/'sheep.webp',quality=90)
  v=np.asarray(bs)
  if action in ['fall','air']:v[:]=211
  elif action=='run':
   v=np.clip(v,208,215)
   v=(np.roll(v,1)*.18+v*.64+np.roll(v,-1)*.18)
  else:
   v=(np.r_[v[0],v[:-1]]*.15+v*.7+np.r_[v[1:],v[-1]]*.15)
  bases+=list(np.round(v*N/248,2))
 data['bases'][kind]=bases
 f=out/('lamb-rig.webp' if kind=='santa' else 'lamb-guest-rig.webp');atlas.save(f,quality=84,method=4)
 print(kind,atlas.size,f.stat().st_size)
(out/'lamb-rig.js').write_text('/* Original 3D rig, frame clips and ground-contact anchors. */\n(function(root){const rig='+json.dumps(data,separators=(',',':'))+';root.LambRig=rig;if(typeof module!=="undefined")module.exports=rig;})(typeof globalThis!=="undefined"?globalThis:this);\n')
print(data['actions'],data['total'])
