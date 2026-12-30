import bpy, math, random, os, sys, time
from mathutils import Vector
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
wool=[mat('Wool '+str(i),c,rough=.77,noise=True) for i,c in enumerate([(0.88,.80,.65),(.93,.86,.73),(.96,.89,.77),(.84,.76,.62),(.91,.83,.69)])]
face=mat('Warm face',(.79,.66,.49),.66,noise=True)
cream=mat('Muzzle',(.96,.87,.74),.7,noise=True)
pink=mat('Ear pink',(.70,.40,.34),.6)
nose=mat('Nose',(.29,.145,.12),.44)
hoof=mat('Hooves',(.12,.10,.079),.58)
eye=mat('Glossy dark eyes',(.012,.008,.006),.21)
iris=mat('Iris',(.16,.078,.033),.34)
white=mat('Eye sparkle',(1,1,1),.2)
red=mat('Santa velvet',(.48,.004,.008),.76,noise=True)
trim=mat('White plush cuff',(.98,.96,.89),.81,noise=True)
leather=mat('Black costume leather',(.025,.025,.031),.5,noise=True)
metal=mat('Silver decoration',(.70,.74,.78),.27,.85)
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
root=empty('rig root');body=empty('body rig',root,(0,0,1.08))
# round plump body, compact proportions and soft curls around silhouette
ell('Round body',(0,0,0),(.91,.63,.66),wool[1],body,segments=32,rings=20)
rng=random.Random(301)
for i in range(119):
 z=1-2*(i+.5)/119; phi=i*pi*(3-sqrt(5)); r=sqrt(1-z*z)
 x,y,zz=r*cos(phi),r*sin(phi),z
 if x>.79 or zz<-.82:continue
 base=Vector((.85*x,.58*y,.59*zz));sz=rng.uniform(.13,.195)
 ell('Soft wool curl',base,(sz*rng.uniform(1,1.23),sz*rng.uniform(.89,1.12),sz*rng.uniform(.86,1.1)),wool[i%len(wool)],body,segments=14,rings=10)
tail=empty('wagging tail',body,(-.84,0,.06))
ell('tail',( -.13,0,.02),(.26,.22,.21),wool[2],tail)
for i in range(5):
 a=i*2*pi/5;ell('tail curl',(-.18,.115*cos(a),.02+.11*sin(a)),(.12,.12,.12),wool[(i+1)%5],tail,segments=12,rings=8)
neck=ell('neck',(.58,0,.23),(.48,.43,.54),wool[1],body)
head=empty('head',body,(.74,0,.43))
ell('round head',(.08,0,.12),(.54,.46,.54),face,head,segments=32,rings=20)
ell('Cheek left',(.12,-.20,-.08),(.44,.26,.34),cream,head)
ell('Cheek right',(.12,.20,-.08),(.44,.26,.34),cream,head)
ell('muzzle',(.40,0,-.08),(.34,.32,.24),cream,head,segments=28,rings=18)
ell('nose',(.65,0,-.015),(.085,.17,.10),nose,head)
for side in [-1,1]:
 ell('nostril',(.702,side*.08,-.013),(.018,.04,.027),eye,head)
 path('smile',[(.668,0,-.085),(.632,side*.1,-.14),(.545,side*.20,-.12)],.011,nose,head)
 # Eyes angled toward the face, exaggerated but not enormous.
 ec=(.31,side*.355,.24)
 ell('eye socket',ec,(.169,.079,.173),cream,head,rot=(0,0,side*-.38))
 ell('eye iris',(.357,side*.402,.245),(.118,.065,.139),iris,head,rot=(0,0,side*-.5))
 ell('black pupil',(.385,side*.429,.25),(.086,.042,.109),eye,head,rot=(0,0,side*-.45))
 ell('eye glint',(.411,side*.457,.285),(.028,.014,.032),white,head)
 ell('eye glint small',(.38,side*.458,.23),(.012,.009,.014),white,head)
ear=[]
for side in [-1,1]:
 e=empty('ear',head,(.015,side*.36,.31));e.rotation_euler[0]=side*.18;ear.append(e)
 ell('floppy ear',(-.015,side*.22,-.045),(.17,.34,.105),face,e,rot=(side*-.13,0,side*.10))
 ell('pink ear lining',(.045,side*.23,-.032),(.104,.25,.057),pink,e,rot=(side*-.10,0,side*.10))
for i in range(15):
 a=2*pi*i/15;ell('forehead fleece',(-.045+.25*cos(a),.28*sin(a),.48+.035*sin(a*3)),(.18,.16,.15),wool[(i+1)%5],head,segments=14,rings=10)
# Santa hat: curved plush taper, fuzzy scalloped brim + pompom.
hat=empty('Santa hat',head,(-.03,0,.53));hat.rotation_euler[1]=-.10
torus('white brim',(0,0,.015),.325,.095,trim,hat,scale=(1.03,1.04,.85))
for i in range(20):
 a=i*2*pi/20;ell('brim fuzz',(.325*cos(a),.325*sin(a),.016),(.09,.09,.078),trim,hat,segments=12,rings=8)
def cone_hat():
 rings=[(0,.29,0),(.14,.28,-.02),(.30,.22,-.09),(.44,.155,-.19),(.50,.095,-.30),(.43,.055,-.40),(.34,.017,-.49)]
 verts=[];faces=[];n=24
 for h,r,x in rings:
  for i in range(n):
   a=2*pi*i/n;rr=r*(1+.045*cos(a*3+h*8));verts.append((x+rr*cos(a),rr*sin(a),h+.018*sin(a*2)))
 for j in range(len(rings)-1):
  for i in range(n):
   a=j*n+i;b=j*n+(i+1)%n;faces.append((a,b,b+n,a+n))
 faces.append(tuple(range(n-1,-1,-1)));faces.append(tuple((len(rings)-1)*n+i for i in range(n)))
 mesh=bpy.data.meshes.new('Hat mesh');mesh.from_pydata(verts,[],faces);mesh.update();o=bpy.data.objects.new('Red floppy Santa cap',mesh);bpy.context.collection.objects.link(o);o.parent=hat;o.data.materials.append(red)
 for p in mesh.polygons:p.use_smooth=True
 mod=o.modifiers.new('cloth softening','SUBSURF');mod.levels=2;mod.render_levels=2
cone_hat()
ell('pompom',(-.49,0,.33),(.135,.135,.14),trim,hat)
for i in range(7):
 a=i*2*pi/7;ell('pompom fuzz',(-.49+.07*cos(a),.07*sin(a),.34),(.065,.065,.065),trim,hat,segments=12,rings=8)
legs=[]
for i,(x,y) in enumerate([( .49,-.35),(.49,.35),(-.49,-.35),(-.49,.35)]):
 hip=empty('leg '+str(i),body,(x,y,-.19))
 ell('upper shaggy leg',(0,0,-.17),(.19,.17,.31),wool[(i+1)%5],hip)
 knee=empty('knee',hip,(0,0,-.405))
 ell('lower leg',(0,0,-.175),(.13,.12,.225),face,knee)
 foot=empty('foot',knee,(0,0,-.35))
 ell('hoof',(.018,0,-.025),(.15,.128,.116),hoof,foot)
 path('hoof split',[(.158,-.005,-.04),(.159,0,.01),(.155,0,.056)],.007,face,foot)
 legs.append((hip,knee,foot))
# Guest: harmless black parade costume with decorative loose chain patterns.
costume=empty('costume',body)
collar=torus('collar',(.79,0,.28),.48,.078,leather,costume,rot=(0,pi/2-.20,0),scale=(1.0,1.0,1))
def strap(x,width):
 n=48;vert=[];faces=[]
 for dx in [-width/2,width/2]:
  for j in range(n):
   a=j*2*pi/n;vert.append((x+dx,.755*cos(a),.795*sin(a)))
 for j in range(n):faces.append((j,(j+1)%n,(j+1)%n+n,j+n))
 mesh=bpy.data.meshes.new('harness ribbon');mesh.from_pydata(vert,[],faces);mesh.update();o=bpy.data.objects.new('black harness band',mesh);bpy.context.collection.objects.link(o);o.parent=costume;o.data.materials.append(leather)
 mod=o.modifiers.new('Leather thickness','SOLIDIFY');mod.thickness=.035
 for p in mesh.polygons:p.use_smooth=True
strap(-.30,.26);strap(.24,.25)
for side in [-1,1]:
 path('body harness',[( -.64,side*.65,.32),(-.10,side*.81,.38),(.55,side*.64,.30)],.085,leather,costume)
 path('cross band',[(-.36,side*.74,.45),(-.28,side*.83,.03),(-.16,side*.68,-.27)],.073,leather,costume)
 for x in [-.48,-.17,.18,.46]:
  ell('costume stud',(x,side*.80,.30),(.036,.035,.036),metal,costume,segments=12,rings=8)
 torus('shiny buckle',(.04,side*.86,.31),.095,.026,metal,costume,rot=(pi/2,0,0))
cap=empty('black cap',head,(-.03,0,.53))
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
bpy.ops.object.camera_add(location=(4.8,-10,3.8));cam=bpy.context.object;aim(cam,(0,0,1.2));cam.data.type='ORTHO';cam.data.ortho_scale=3.55
s=bpy.context.scene;s.camera=cam
for name,loc,power,sz,col in [('Key',(0,-4,6),520,5,(1,.91,.79)),('Fill',(2,4,4),330,4,(.79,.88,1)),('Rim',(-4,-1,4),340,3,(1,.97,.90)),('Bounce',(2,-3,-1),105,4,(.85,.91,1))]:
 bpy.ops.object.light_add(type='AREA',location=loc);l=bpy.context.object;l.name=name;l.data.energy=power;l.data.shape='DISK';l.data.size=sz;l.data.color=col;aim(l,(0,0,1))
s.world.use_nodes=True;s.world.node_tree.nodes.get('Background').inputs[0].default_value=(.35,.39,.45,1);s.world.node_tree.nodes.get('Background').inputs[1].default_value=.35
s.render.engine='CYCLES';s.cycles.samples=40;s.cycles.use_denoising=False;s.cycles.adaptive_threshold=.12;s.cycles.max_bounces=4
s.render.resolution_x=s.render.resolution_y=248;s.render.resolution_percentage=100;s.render.film_transparent=True
s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGBA';s.render.image_settings.color_depth='8';s.render.fps=30
s.view_settings.view_transform='AgX';s.view_settings.exposure=.22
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
  root.rotation_euler[2]=-.86+.09*sin(p)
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
  k=smooth(0,1,t);root.rotation_euler[2]=-.86
  body.location.z=1.02-.32*k;body.rotation_euler[1]=-.13*k
  for i in range(4):legik(i,(.15 if i<2 else -.12)*k,.13,body.location.z,-.13*k)
  head.rotation_euler[1]=.12*k
 elif action=='sit':
  # End in a cute seated crouch, small breathing/ear motion.
  root.rotation_euler[2]=-.86;body.location.z=.70+.012*sin(p);body.rotation_euler[1]=-.13
  for i in range(4):legik(i,.15 if i<2 else -.12,.13,body.location.z,-.13)
  head.rotation_euler[1]=.12+.05*sin(p)
 tail.rotation_euler[2]=.16*sin(p*2+.1)
 for i,e in enumerate(ear):e.rotation_euler[0]=(-1 if i==0 else 1)*(.18+.12*sin(p+i))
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
 costume_on(on);pose(action,t,on);s.render.filepath=path;bpy.ops.render.render(write_still=True)
just=os.environ.get('SAMPLE','')
if just:
 render(os.path.join(OUT,'sample.png'),'idle',.1,False);render(os.path.join(OUT,'guest.png'),'run',.15,True)
else:
 # 16 phases for run/fall, 12 for idle, jump, crouch, roll; same rig every time.
 actions={'idle':12,'run':20,'air':12,'fall':16,'land':12,'roll':20,'flop':14,'sitdown':12,'sit':8}
 for kind in [os.environ['KIND']] if os.environ.get('KIND') else ['santa','guest']:
  for action,n in actions.items():
   if kind=='guest' and action in ['idle','sitdown','sit']:continue
   for i in range(n):
    f=os.path.join(OUT,f'{kind}-{action}-{i:02}.png')
    if os.path.exists(f):continue
    t=i/n if action in ['idle','run','fall','sit'] else i/(n-1)
    render(f,action,t,kind=='guest')
