"""Pack the rendered plush character frames with a small separately indexed guest atlas."""
from PIL import Image,ImageFilter
from pathlib import Path
import numpy as np,json,math,os
p=Path(os.environ.get('SC_RENDER_DIR','/tmp/snowcircle-rig'));out=Path(__file__).resolve().parents[1]/'app/src/main/assets'
N=224;cols=12
actions={'idle':12,'run':20,'air':12,'fall':16,'land':12,'roll':20,'flop':14,'sitdown':12,'sit':8}
data={'cell':N,'cols':cols,'base':round(210*N/248,2),'pivot':round(98*N/248,2),'unit':round(176*N/248,2),'actions':{},'bases':{},'total':sum(actions.values()),'guestCols':5}
idx=0
for a,n in actions.items():
 data['actions'][a]={'start':idx,'n':n,'loop':a in ['idle','run','fall','sit']};idx+=n
for kind in ['santa','guest']:
 active=actions if kind=='santa' else {'run':actions['run']}
 c=cols if kind=='santa' else data['guestCols']
 atlas=Image.new('RGBA',(c*N,math.ceil(sum(active.values())/c)*N),(0,0,0,0));bases=[]
 for action,n in active.items():
  bs=[]
  for i in range(n):
   f=p/f'{kind}-{action}-{i:02}.png';assert f.exists(),f
   im=Image.open(f).convert('RGBA')
   arr=np.asarray(im);y,x=np.where(arr[:,:,3]>128);assert len(y)>1000
   # Lock lower silhouette to its snow contact during the actual tumble.
   b=float(np.percentile(y,99.7))+2;bs.append(b)
   i2=data['actions'][action]['start']+i if kind=='santa' else i
   im=im.resize((N,N),Image.Resampling.LANCZOS)
   atlas.paste(im,(i2%c*N,i2//c*N))
   if kind=='santa' and action=='idle' and i==0:
    crop=im.crop(im.getbbox());crop.resize((round(crop.width*200/crop.height),200),Image.Resampling.LANCZOS).save(out/'sheep.webp',quality=92)
  v=np.asarray(bs)
  if action in ['fall','air']:v[:]=210
  elif action=='run':
   v=np.clip(v,205,216)
   v=(np.roll(v,1)*.18+v*.64+np.roll(v,-1)*.18)
  else:v=(np.r_[v[0],v[:-1]]*.15+v*.7+np.r_[v[1:],v[-1]]*.15)
  bases+=list(np.round(v*N/248,2))
 data['bases'][kind]=bases
 f=out/('lamb-rig.webp' if kind=='santa' else 'lamb-guest-rig.webp');atlas.save(f,quality=88,method=4)
 print(kind,atlas.size,f.stat().st_size)
(out/'lamb-rig.js').write_text('/* Original plush 3D rig, frame clips and ground-contact anchors. */\n(function(root){const rig='+json.dumps(data,separators=(',',':'))+';root.LambRig=rig;if(typeof module!=="undefined")module.exports=rig;})(typeof globalThis!=="undefined"?globalThis:this);\n')
print(data['actions'],data['total'])
