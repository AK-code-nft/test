import bpy, math, random, os, sys, time
from mathutils import Vector
from mathutils.noise import noise_vector
from math import sin,cos,pi,sqrt,acos,atan2
random.seed(27)
OUT=os.environ.get("SC_RENDER_DIR","/tmp/snowcircle-rig")
os.makedirs(OUT,exist_ok=True)
def clamp(v,a,b):return max(a,min(b,v))
def smooth(a,b,t):
 x=clamp((t-a)/(b-a),0,1);return x*x*(3-2*x)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
def mat(name,color,rough=.52,metal=0,noise=False):
 m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True
 n=m.node_tree.nodes;bs=n.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color,1);bs.inputs['Roughness'].default_value=rough;bs.inputs['Metallic'].default_value=metal
 if noise:
  x=n.new('ShaderNodeTexNoise');x.inputs['Scale'].default_value=35;x.inputs['Detail'].default_value=3
  bump=n.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.22;bump.inputs['Distance'].default_value=.047;m.node_tree.links.new(x.outputs['Fac'],bump.inputs['Height']);m.node_tree.links.new(bump.outputs['Normal'],bs.inputs['Normal'])
  bs.inputs['Sheen Weight'].default_value=.28
 return m
wool=[mat('Cream boucle fleece '+str(i),c,rough=.92,noise=True) for i,c in enumerate([(.80,.68,.49),(.87,.75,.56),(.91,.80,.63),(.76,.64,.46),(.84,.72,.53)])]
face=mat('Beige velour plush',(.75,.53,.32),.88,noise=True)
cream=mat('Soft cream velour',(.84,.69,.49),.91,noise=True)
pink=mat('Dusty pink sewn lining',(.70,.40,.32),.89,noise=True)
nose=mat('Brown embroidery thread',(.19,.084,.04),.85,noise=True)
hoof=mat('Cappuccino sewn fabric feet',(.40,.24,.135),.90,noise=True)
eye=mat('Small black safety beads',(.008,.005,.003),.26)
iris=eye
white=mat('Eye sparkle',(1,1,1),.2)
red=mat('Deep crimson woven Santa velvet',(.40,.002,.007),.87,noise=True)
trim=mat('Cream plush cuff',(.92,.86,.73),.93,noise=True)
leather=mat('Black parade costume leather',(.025,.025,.031),.5,noise=True)
metal=mat('Silver decoration',(.70,.74,.78),.27,.85)
fiberMats=[mat('Fleece fiber '+str(i),c,rough=.93) for i,c in enumerate([(.85,.72,.53),(.89,.78,.59),(.80,.68,.49),(.84,.72,.53)])]
faceFiber=mat('Velour surface fiber',(.76,.56,.36),rough=.91)
trimFiber=mat('Trim fiber',(.96,.91,.80),rough=.92)
def empty(name,parent=None,loc=(0,0,0)):
 o=bpy.data.objects.new(name,None);bpy.context.collection.objects.link(o);o.parent=parent;o.location=loc;return o
def ell(name,loc,scale,material,parent=None,rot=None,segments=20,rings=12):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=segments,ring_count=rings,location=(0,0,0))
 o=bpy.context.object;o.name=name;o.parent=parent;o.location=loc;o.scale=scale
 if rot:o.rotation_euler=rot
 o.data.materials.append(material)
 for p in o.data.polygons:p.use_smooth=True
 return o
def torus(name,loc,major,minor,mat,parent,rot=(0,0,0),scale=(1,1,1)):
 bpy.ops.mesh.primitive_torus_add(major_segments=24,minor_segments=8,location=(0,0,0),major_radius=major,minor_radius=minor)
 o=bpy.context.object;o.name=name;o.parent=parent;o.location=loc;o.rotation_euler=rot;o.scale=scale;o.data.materials.append(mat)
 for p in o.data.polygons:p.use_smooth=True
 return o
def path(name,points,r,material,parent):
 c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.resolution_u=12;c.bevel_depth=r;c.bevel_resolution=3
 sp=c.splines.new('BEZIER');sp.bezier_points.add(len(points)-1)
 for bp,co in zip(sp.bezier_points,points):bp.co=co;bp.handle_left_type=bp.handle_right_type='AUTO'
 o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o);o.parent=parent;c.materials.append(material);return o
# Original fabric toy: continuous padded shapes, short curled boucle fibers,
# stitched fabric face and hanging ears. No large separate wool balls.
def surface(n,radii,organic):
 v=Vector(n);noise=0
 if organic:
  noise=.056*noise_vector(v*13.0)[0]+.026*noise_vector(v*28.0)[1]+.014*noise_vector(v*54.0)[2]
 return Vector((n[0]*radii[0]*(1+noise),n[1]*radii[1]*(1+noise),n[2]*radii[2]*(1+noise)))
def softmesh(name,loc,radii,material,parent,rot=None,organic=False):
 o=ell(name,loc,radii,material,parent,rot,segments=56,rings=36)
 if organic:
  for v in o.data.vertices:
   n=v.co.normalized();q=surface(n,radii,True);v.co=(q.x/radii[0],q.y/radii[1],q.z/radii[2])
 return o
def fibers(name,loc,radii,parent,count,length,thickness,materials,seed,organic=False,rot=None,region=None):
 if count<=0:return None
 rng=random.Random(seed)
 c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.resolution_u=1;c.bevel_depth=thickness;c.bevel_resolution=0
 for m in materials:c.materials.append(m)
 attempts=0
 for i in range(count):
  while True:
   z=rng.uniform(-1,1);a=rng.uniform(0,2*pi);r=sqrt(max(0,1-z*z));n=Vector((r*cos(a),r*sin(a),z))
   if region is None or region(n):break
   attempts+=1
  base=surface(n,radii,organic)
  normal=Vector((n.x/radii[0],n.y/radii[1],n.z/radii[2])).normalized()
  t=normal.cross(Vector((0,0,1)))
  if t.length<.05:t=normal.cross(Vector((0,1,0)))
  t.normalize();b=normal.cross(t);angle=rng.random()*2*pi
  L=length*rng.uniform(.52,1.35);curl=L*rng.uniform(.20,.36)
  # 6 points form a short hooked plush fibre with a soft eccentric curl.
  sp=c.splines.new('POLY');sp.points.add(5);sp.material_index=rng.randrange(len(materials))
  for j,pt in enumerate(sp.points):
   q=j/5;turn=angle+q*pi*1.65
   p=base+normal*(L*q*.78)+t*(curl*(cos(turn)-cos(angle)))+b*(curl*(sin(turn)-sin(angle)))
   pt.co=(*p,1);pt.radius=1.05-.70*q
 o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o);o.parent=parent;o.location=loc
 if rot:o.rotation_euler=rot
 return o
def plush(name,loc,radii,material,parent,count=0,l=.055,th=.0032,seed=5,fs=None,organic=False,rot=None,region=None):
 o=softmesh(name,loc,radii,material,parent,rot,organic)
 if count:fibers(name+' pile',loc,radii,parent,count,l,th,fs or fiberMats,seed,organic,rot,region)
 return o
def boucle(name,loc,radii,parent,num,seed,region=None):
 rng=random.Random(seed);verts=[];faces=[];materials=[]
 # A single mesh of shallow, imperfect curled clusters integrated in the fabric.
 for i in range(num):
  while True:
   z=rng.uniform(-1,1);a=rng.uniform(0,2*pi);r=sqrt(1-z*z);n=Vector((r*cos(a),r*sin(a),z))
   if region is None or region(n):break
  p=surface(n,radii,True);normal=Vector((n.x/radii[0],n.y/radii[1],n.z/radii[2])).normalized()
  t=normal.cross(Vector((0,0,1)));t=normal.cross(Vector((0,1,0))) if t.length<.05 else t;t.normalize();b=normal.cross(t)
  r0=rng.uniform(.034,.070);r1=r0*rng.uniform(.75,1.33);height=r0*rng.uniform(.40,.68)
  p-=normal*r0*.17
  start=len(verts);segments=9;rings=6
  for j in range(rings):
   theta=pi*j/(rings-1)
   for k in range(segments):
    q=2*pi*k/segments;rr=1+.1*sin(q*3+i)
    v=p+t*(r0*sin(theta)*cos(q)*rr)+b*(r1*sin(theta)*sin(q)*rr)+normal*(height*cos(theta))
    verts.append(tuple(v))
  for j in range(rings-1):
   for k in range(segments):
    u=start+j*segments+k;v=start+j*segments+(k+1)%segments;faces.append((u,v,v+segments,u+segments));materials.append(rng.randrange(len(wool)))
 mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.update()
 o=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(o);o.parent=parent;o.location=loc
 for mat in wool:mesh.materials.append(mat)
 for i,p in enumerate(mesh.polygons):p.use_smooth=True;p.material_index=materials[i]
 return o
root=empty('rig root');body=empty('body rig',root,(0,0,1.08))
plush('Rounded stuffed boucle body',(0,0,.015),(.86,.70,.70),wool[1],body,5800,.078,.0044,31,organic=True)
boucle('Tiny irregular fleece curls',(0,0,.015),(.86,.70,.70),body,540,912)
tail=empty('wagging fabric tail',body,(-.79,0,.045))
plush('Soft stuffed tail',(-.12,0,.02),(.22,.20,.21),wool[1],tail,380,.075,.0035,38,organic=True)
plush('Padded chest',(.46,0,.20),(.44,.49,.48),wool[0],body,1200,.08,.0036,42,organic=True)
head=empty('head',body,(.69,0,.49))
# Wool hood with continuous cotton-like pile, face panel sits in front.
plush('Woolen head hood',(.04,0,.12),(.46,.555,.55),wool[1],head,2600,.079,.0038,61,organic=True,region=lambda n:n.x<.68 or n.z>.45)
boucle('Curled fleece around face',(.04,0,.12),(.46,.555,.55),head,210,917,region=lambda n:n.x<.55 or n.z>.48)
# Fabric muzzle panel is a single soft oval, deliberately not a long animal snout.
plush('Sewn oval velour face',(.315,0,.045),(.365,.48,.415),face,head,1100,.018,.0025,63,fs=[faceFiber])
def frontx(y,z):return .315+.365*sqrt(max(.02,1-(y/.48)**2-((z-.045)/.415)**2))
# Embroidered Y nose and stitched little smile, flush with the toy fabric.
path('embroidered nose left',[(frontx(-.057,.008)+.010,-.057,.008),(frontx(0,-.038)+.015,0,-.038),(frontx(.057,.008)+.010,.057,.008)],.018,nose,head)
ell('Small soft stitched nose',(frontx(0,-.006)+.018,0,-.006),(.025,.065,.044),nose,head,segments=22,rings=14)
path('embroidered nose center',[(frontx(0,-.035)+.016,0,-.035),(frontx(0,-.116)+.013,0,-.116)],.011,nose,head)
for side in [-1,1]:
 path('embroidered smile',[(frontx(0,-.114)+.013,0,-.114),(frontx(side*.085,-.153)+.011,side*.085,-.153),(frontx(side*.136,-.112)+.012,side*.136,-.112)],.011,nose,head)
 # Small round black bead eyes partially embedded in the velvet.
 y=side*.225;z=.152;x=frontx(y,z)
 ell('Inset black safety eye',(x+.018,y,z),(.071,.077,.081),eye,head,segments=24,rings=16,rot=(0,0,side*.29))
 # Tiny thread at the corner of the eye instead of a cartoon white eyeball.
ear=[]
for side in [-1,1]:
 e=empty('floppy cloth ear',head,(.07,side*.535,.235));e.rotation_euler[0]=side*.18;ear.append(e)
 rot=(side*.65,-.10,side*.035)
 plush('Long padded ear',(.06,side*.23,-.24),(.145,.195,.355),cream,e,480,.027,.0026,75+side,fs=[faceFiber],rot=rot)
 plush('Sewn pink ear lining',(.185,side*.245,-.245),(.050,.143,.286),pink,e,230,.014,.0021,85+side,fs=[faceFiber],rot=rot)
# Soft low hat on the wool hood, with fuzzy trim (not a hard cone).
hat=empty('Santa hat',head,(.055,0,.605));hat.rotation_euler[1]=-.10
torus('white brim',(0,0,.0),.35,.105,trim,hat,scale=(1.03,1.04,.85))
# fluffy trim fibers sprinkled round the padded brim
def trimring():
 c=bpy.data.curves.new('Brim pile','CURVE');c.dimensions='3D';c.resolution_u=1;c.bevel_depth=.0032;c.bevel_resolution=0;c.materials.append(trimFiber)
 r=random.Random(67)
 for i in range(950):
  a=r.uniform(0,2*pi);b=r.uniform(0,2*pi)
  n=Vector((cos(a)*cos(b),sin(a)*cos(b),sin(b)))
  p=Vector(((.35+.10*cos(b))*cos(a),(.35+.10*cos(b))*sin(a),.088*sin(b)))
  tt=Vector((-sin(a),cos(a),0));L=r.uniform(.025,.06)
  sp=c.splines.new('POLY');sp.points.add(3)
  for j,pt in enumerate(sp.points):
   q=j/3;v=p+n*(L*q)+tt*(.014*sin(q*pi*1.5));pt.co=(*v,1);pt.radius=1-.65*q
 o=bpy.data.objects.new('Brim pile',c);bpy.context.collection.objects.link(o);o.parent=hat
trimring()
def cone_hat():
 rings=[(0,.29,0),(.14,.28,-.02),(.30,.22,-.09),(.44,.155,-.19),(.50,.095,-.30),(.43,.055,-.40),(.34,.017,-.49)]
 verts=[];faces=[];n=24
 for h,r,x in rings:
  for i in range(n):
   a=2*pi*i/n;rr=r*(1+.045*cos(a*3+h*8));verts.append((x*.30+rr*cos(a),-x*.90+rr*sin(a),h+.018*sin(a*2)))
 for j in range(len(rings)-1):
  for i in range(n):
   a=j*n+i;b=j*n+(i+1)%n;faces.append((a,b,b+n,a+n))
 faces.append(tuple(range(n-1,-1,-1)));faces.append(tuple((len(rings)-1)*n+i for i in range(n)))
 mesh=bpy.data.meshes.new('Hat mesh');mesh.from_pydata(verts,[],faces);mesh.update();o=bpy.data.objects.new('Red floppy Santa cap',mesh);bpy.context.collection.objects.link(o);o.parent=hat;o.data.materials.append(red)
 for p in mesh.polygons:p.use_smooth=True
 mod=o.modifiers.new('cloth softening','SUBSURF');mod.levels=2;mod.render_levels=2
cone_hat()
plush('Puffy pompom',(-.147,.441,.33),(.14,.14,.145),trim,hat,420,.062,.0032,87,fs=[trimFiber],organic=True)
legs=[]
for i,(x,y) in enumerate([( .47,-.36),(.47,.36),(-.49,-.36),(-.49,.36)]):
 hip=empty('leg '+str(i),body,(x,y,-.19))
 plush('Plush stuffed upper leg',(0,0,-.17),(.195,.183,.292),wool[1],hip,380,.060,.003,99+i,organic=True)
 knee=empty('knee',hip,(0,0,-.405))
 plush('Plush stuffed lower leg',(0,0,-.165),(.155,.146,.215),wool[0],knee,260,.048,.0028,109+i,organic=True)
 foot=empty('foot',knee,(0,0,-.35))
 plush('Rounded brown fabric foot',(.016,0,-.018),(.167,.144,.123),hoof,foot,160,.014,.0019,119+i,fs=[faceFiber])
 # a faint little seam on each stuffed foot
 path('sewn hoof seam',[(.140,-.060,-.05),(.166,0,-.054),(.140,.060,-.05)],.006,nose,foot)
 legs.append((hip,knee,foot))
# Guest: harmless black parade costume with decorative loose chain patterns.
costume=empty('costume',body)
collar=torus('collar',(.69,0,.26),.51,.070,leather,costume,rot=(0,pi/2-.20,0),scale=(1.0,1.0,1))
def strap(x,width):
 n=48;vert=[];faces=[]
 for dx in [-width/2,width/2]:
  for j in range(n):
   a=j*2*pi/n;vert.append((x+dx,.80*cos(a),.84*sin(a)))
 for j in range(n):faces.append((j,(j+1)%n,(j+1)%n+n,j+n))
 mesh=bpy.data.meshes.new('harness ribbon');mesh.from_pydata(vert,[],faces);mesh.update();o=bpy.data.objects.new('black harness band',mesh);bpy.context.collection.objects.link(o);o.parent=costume;o.data.materials.append(leather)
 mod=o.modifiers.new('Leather thickness','SOLIDIFY');mod.thickness=.035
 for p in mesh.polygons:p.use_smooth=True
strap(-.30,.26);strap(.24,.25)
for side in [-1,1]:
 path('body harness',[( -.64,side*.65,.32),(-.10,side*.87,.38),(.55,side*.64,.30)],.085,leather,costume)
 path('cross band',[(-.36,side*.74,.45),(-.28,side*.89,.03),(-.16,side*.68,-.27)],.073,leather,costume)
 for x in [-.48,-.17,.18,.46]:
  ell('costume stud',(x,side*.86,.30),(.036,.035,.036),metal,costume,segments=12,rings=8)
 torus('shiny buckle',(.04,side*.91,.31),.095,.026,metal,costume,rot=(pi/2,0,0))
cap=empty('black cap',head,(.05,0,.58))
ell('black parade cap',(0,0,.035),(.34,.34,.20),leather,cap)
ell('cap brim',(.22,0,-.040),(.31,.30,.043),leather,cap)
for i in range(12):
 a=2*pi*i/12;ell('cap stud',(.31*cos(a),.31*sin(a),.045),(.032,.032,.032),metal,cap,segments=12,rings=8)
cuffs=[];links=[]
for i,(hip,knee,foot) in enumerate(legs):
 cuff=empty('anklet',knee,(0,0,-.27));cuffs.append(cuff)
 torus('decorative silver anklet',(0,0,0),.137,.034,metal,cuff,scale=(1,1,1))
 # each strand is a row of individual interlocked decorative chain links
 chain=[]
 for j in range(12):chain.append(torus('loose chain link',(0,0,0),.044,.012,metal,costume,scale=(1.2,.83,1)))
 links.append(chain)
def hidden(obj,on):
 obj.hide_render=on
 for child in obj.children:hidden(child,on)
def costume_on(on):
 hidden(hat,on);hidden(costume,not on);hidden(cap,not on)
 for c in cuffs:hidden(c,not on)
def aim(o,p):o.rotation_euler=(Vector(p)-o.location).to_track_quat('-Z','Y').to_euler()
# Three-quarter viewing angle and soft cinematic light; transparent ground.
bpy.ops.object.camera_add(location=(4.8,-10,3.8));cam=bpy.context.object;aim(cam,(0,0,1.2));cam.data.type='ORTHO';cam.data.ortho_scale=3.72
s=bpy.context.scene;s.camera=cam
for name,loc,power,sz,col in [('Key',(1,-4,6),490,4.0,(1,.95,.89)),('Fill',(2,4,4),255,4,(.87,.93,1)),('Rim',(-4,-1,4),325,3,(1,.97,.92)),('Bounce',(2,-3,-1),105,4,(.85,.91,1))]:
 bpy.ops.object.light_add(type='AREA',location=loc);l=bpy.context.object;l.name=name;l.data.energy=power;l.data.shape='DISK';l.data.size=sz;l.data.color=col;aim(l,(0,0,1))
s.world.use_nodes=True;s.world.node_tree.nodes.get('Background').inputs[0].default_value=(.35,.39,.45,1);s.world.node_tree.nodes.get('Background').inputs[1].default_value=.26
s.render.engine='CYCLES';s.cycles.samples=64;s.cycles.use_denoising=False;s.cycles.adaptive_threshold=.12;s.cycles.max_bounces=4
s.render.resolution_x=s.render.resolution_y=248;s.render.resolution_percentage=100;s.render.film_transparent=True
s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGBA';s.render.image_settings.color_depth='8';s.render.fps=30
s.view_settings.view_transform='AgX';s.view_settings.exposure=.10
from bpy_extras.object_utils import world_to_camera_view
bpy.context.view_layer.update();print('GROUND',tuple(world_to_camera_view(s,cam,Vector((0,0,0)))),flush=True);s.render.use_file_extension=True
def legik(i,tx,tz,bodyz,pitch):
 hip,knee,foot=legs[i]
 # Convert world-relative hoof target to local limb plane (hip + two joints).
 down=clamp(bodyz-.19-tz,.12,.747);dx=tx;dist=clamp(sqrt(dx*dx+down*down),.11,.748)
 phi=atan2(dx,down);a=.405;b=.35;sgn=1 if i<2 else -1
 th1=phi+sgn*acos(clamp((a*a+dist*dist-b*b)/(2*a*dist),-1,1))
 th2=phi-sgn*acos(clamp((b*b+dist*dist-a*a)/(2*b*dist),-1,1))
 hip.rotation_euler[1]=-th1;knee.rotation_euler[1]=th1-th2;foot.rotation_euler[1]=th2-pitch
def reset():
 root.rotation_euler=(0,0,0);root.location=(0,0,0);body.location=(0,0,1.08);body.rotation_euler=(0,0,0);body.scale=(1,1,1);head.rotation_euler=(0,0,0);tail.rotation_euler=(0,0,0);hat.rotation_euler=(0,-.1,0)
def pose(action,t,on=False):
 reset();p=t*2*pi
 # Constant rig; legs articulate instead of morphing different sheep.
 if action=='idle':
  root.rotation_euler[2]=-1.02+.07*sin(p)
  body.location.z=1.02+.014*sin(p*2);body.scale=(1+.012*sin(p),1+.018*sin(p),1-.014*sin(p))
  head.rotation_euler=(.035*sin(p),.065*sin(p+.7),.12*sin(p))
  for i in range(4):legik(i,.02*sin(p+i),.115,body.location.z,0)
 elif action=='run':
  phase=p
  body.location.z=.99+.06*(.5+.5*cos(2*phase));pitch=.06*sin(phase);body.rotation_euler[1]=pitch;head.rotation_euler[1]=-.45*pitch+.045*sin(phase+.3)
  for i in range(4):
   q=(t+[0,.5,.5,0][i])%1
   # hoof moves backward on the ground, then lifts forward in swing.
   if q<.55:tx=.315-.63*(q/.55);lift=0
   else:
    a=(q-.55)/.45;tx=-.315+.63*smooth(0,1,a);lift=.25*sin(pi*a)
   legik(i,tx,.115+lift,body.location.z,pitch)
 elif action=='air':
  # Forward trajectory + tucked hooves; symmetrical at sequence end.
  tuck=sin(pi*t)**.7;body.location.z=1.025;body.rotation_euler[1]=.09*cos(pi*t);head.rotation_euler[1]=-.10*sin(pi*t)
  for i in range(4):
   sign=1 if i<2 else -1
   legik(i,sign*.15*(1-tuck)+.10*sin(p+i),.13+.28*tuck,body.location.z,body.rotation_euler[1])
 elif action=='fall':
  # Uncontrolled but gentle cartoon tumble, short splayed legs.
  body.location.z=1.03;body.rotation_euler[1]=.10*sin(p);head.rotation_euler=(.08*sin(p),.08*sin(p+1),.08*cos(p))
  for i in range(4):legik(i,.21*sin(p+i*1.65),.23+.085*cos(p+i),body.location.z,body.rotation_euler[1])
 elif action=='land':
  # Fall onto belly, compress, settle and spring back up.
  k=sin(pi*t)**1.25;body.location.z=1.02-.36*k;body.rotation_euler[1]=.12*sin(p);body.scale=(1+.09*k,1+.12*k,1-.10*k);head.rotation_euler[1]=.16*k
  for i in range(4):legik(i, (.32 if i<2 else -.32)*k,.115+ .035*k,body.location.z,body.rotation_euler[1])
 elif action=='roll':
  # Rolls physically around the body center; feet tuck, then get up.
  roll=2*pi*smooth(0,1,t);body.location.z=1.03+.09*sin(pi*t);body.rotation_euler[1]=roll;head.rotation_euler[1]=.09*sin(p)
  for i in range(4):legik(i,.03*sin(p+i),.16+.30*sin(pi*t),body.location.z,0)
 elif action=='flop':
  k=smooth(0,.82,t);body.location.z=1.02-.30*k;body.rotation_euler[0]=1.20*k;body.rotation_euler[1]=-.18*k;head.rotation_euler[1]=.12*k
  for i in range(4):legik(i,.065*sin(p+i),.14+.27*k,body.location.z,0)
 elif action=='sitdown':
  k=smooth(0,1,t);root.rotation_euler[2]=-1.02
  body.location.z=1.02-.32*k;body.rotation_euler[1]=-.13*k
  for i in range(4):legik(i,(.15 if i<2 else -.12)*k,.13,body.location.z,-.13*k)
  head.rotation_euler[1]=.12*k
 elif action=='sit':
  # End in a cute seated crouch, small breathing/ear motion.
  root.rotation_euler[2]=-1.02;body.location.z=.70+.012*sin(p);body.rotation_euler[1]=-.13
  for i in range(4):legik(i,.15 if i<2 else -.12,.13,body.location.z,-.13)
  head.rotation_euler[1]=.12+.05*sin(p)
 tail.rotation_euler[2]=.16*sin(p*2+.1)
 for i,e in enumerate(ear):e.rotation_euler[0]=(-1 if i==0 else 1)*(.16+.075*sin(p+i))
 # Decorative chains follow the leg cuffs in world space with loose sag.
 if on:
  bpy.context.view_layer.update()
  inv=costume.matrix_world.inverted()
  for i,chain in enumerate(links):
   end=inv@cuffs[i].matrix_world.translation
   start=Vector((.68, -.68 if i%2==0 else .68,.18))
   for j,l in enumerate(chain):
    q=(j+.5)/len(chain);pt=start.lerp(end,q);pt.z-=.13*sin(pi*q);pt.y+=(-1 if i%2==0 else 1)*.15*sin(pi*q);l.location=pt
    tangent=(end-start)+Vector((0,0,-.09*pi*cos(pi*q)));l.rotation_euler=tangent.to_track_quat('X','Z').to_euler();l.rotation_euler.rotate_axis('X',pi/2*(j%2))
def render(path,action,t,on=False):
 costume_on(on);pose(action,t,on);s.cycles.samples=88 if action in ['idle','sitdown','sit'] else 48;s.cycles.adaptive_threshold=.075 if action in ['idle','sitdown','sit'] else .115;s.render.filepath=path;bpy.ops.render.render(write_still=True)
just=os.environ.get('SAMPLE','')
if just:
 render(os.path.join(OUT,'sample.png'),'idle',.1,False);render(os.path.join(OUT,'guest.png'),'run',.15,True)
else:
 # 16 phases for run/fall, 12 for idle, jump, crouch, roll; same rig every time.
 actions={'idle':12,'run':20,'air':12,'fall':16,'land':12,'roll':20,'flop':14,'sitdown':12,'sit':8}
 jobs=[tuple(x.split(':')) for x in os.environ['JOBS'].split(',')] if os.environ.get('JOBS') else [('santa',a) for a in actions]+[('guest','run')]
 for kind,action in jobs:
   n=actions[action]
   for i in range(n):
    f=os.path.join(OUT,f'{kind}-{action}-{i:02}.png')
    if os.path.exists(f):continue
    t=i/n if action in ['idle','run','fall','sit'] else i/(n-1)
    render(f,action,t,kind=='guest')
