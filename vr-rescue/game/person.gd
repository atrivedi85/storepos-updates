class_name Person extends Node3D
# One human: model, movements, arms that really hold and point the gun, and a body that falls by itself when hit.
const SHC := "shader_type spatial;
render_mode unshaded,%s;
uniform sampler2D tex:source_color,filter_linear_mipmap_anisotropic; uniform sampler2D nm:hint_normal,filter_linear_mipmap;
uniform vec3 amb[6]; uniform vec3 tint=vec3(1.0); uniform float head=0.0;
global uniform vec4 flash;
varying vec3 wp;
"+World.TONE+"
void vertex(){ wp=(MODEL_MATRIX*vec4(VERTEX,1.0)).xyz; }
void fragment(){
 vec4 t=texture(tex,UV); %s
 vec3 m=texture(nm,UV).rgb*2.0-1.0; vec3 n=normalize(TANGENT*m.x+BINORMAL*m.y+NORMAL*m.z); n=normalize((INV_VIEW_MATRIX*vec4(n,0.0)).xyz);
 vec3 s=n*n; vec3 l=s.x*(n.x>0.0?amb[0]:amb[1])+s.y*(n.y>0.0?amb[2]:amb[3])+s.z*(n.z>0.0?amb[4]:amb[5]);
 vec3 d=flash.xyz-wp; l+=vec3(1.0,0.75,0.42)*flash.w*max(dot(normalize(d),n)*0.8+0.2,0.0)/(1.0+dot(d,d)*1.5)+torch(wp,n);
 vec3 v=normalize(CAMERA_POSITION_WORLD-wp); float rim=pow(1.0-max(dot(n,v),0.0),3.0);
 vec3 a=t.rgb*tint; ALBEDO=out_c(a*l+amb[2]*rim*0.05+amb[2]*pow(max(dot(n,normalize(v+vec3(0.0,1.0,0.0))),0.0),24.0)*0.06); }"
static var shaders:={}; static var clips:={}; static var flat_nm:Texture2D
var sk:Skeleton3D; var ap:AnimationPlayer; var mats:=[]; var world:World; var male:=true; var gun:Node3D; var mod:PoseMod
var aim:=0.0; var aim_want:=0.0; var aim_at:=Vector3.ZERO; var dead:=false; var kick:=0.0; var cur:=""; var shadow:MeshInstance3D; var lit:=0; var zombie:=false; var reach:=.85
static func shader(cut:bool)->Shader:
	if not shaders.has(cut): var s:=Shader.new(); s.code=SHC%["cull_disabled" if cut else "cull_back","if(t.a<0.5) discard;" if cut else ""]; shaders[cut]=s
	return shaders[cut]
static func flat()->Texture2D:
	if flat_nm==null: var im:=Image.create(4,4,false,Image.FORMAT_RGB8); im.fill(Color(.5,.5,1)); flat_nm=ImageTexture.create_from_image(im)
	return flat_nm
static func clip(n:String,bones:Skeleton3D)->Animation:
	if clips.has(n): return clips[n]
	var i:Node=load("res://anim/%s.fbx"%n).instantiate(); var p:AnimationPlayer=i.find_children("*","AnimationPlayer",true,false)[0]; var src:Animation; var best:=-1
	for a in p.get_animation_list(): var x:=p.get_animation(a); if x.get_track_count()>best: best=x.get_track_count(); src=x
	var o:=Animation.new(); o.length=src.length; o.loop_mode=Animation.LOOP_LINEAR
	for t in src.get_track_count():
		var b:=String(src.track_get_path(t).get_concatenated_subnames()); if bones.find_bone(b)<0: continue
		var ty:=src.track_get_type(t); if ty!=Animation.TYPE_ROTATION_3D and not (ty==Animation.TYPE_POSITION_3D and b=="Bip01"): continue
		var k:=o.add_track(ty); o.track_set_path(k,NodePath("Skeleton3D:"+b)); var z:=Vector3.ZERO
		for q in src.track_get_key_count(t):
			var v=src.track_get_key_value(t,q)
			if ty==Animation.TYPE_POSITION_3D: v=Vector3(0,v.y,0) if n.contains("run") or n.contains("walk") else v
			o.track_insert_key(k,src.track_get_key_time(t,q),v)
	i.free(); clips[n]=o; return o
func setup(w:World,model:String,anims:Array,tint:=Color.WHITE)->void:
	world=w; male=not model.contains("Female"); var m:Node3D=load("res://people/%s/m.fbx"%model).instantiate(); add_child(m); sk=m.find_children("*","Skeleton3D",true,false)[0]
	for o in m.find_children("*","AnimationPlayer",true,false): o.free()
	flat()
	for mi in m.find_children("*","MeshInstance3D",true,false):
		mi.custom_aabb=AABB(Vector3(-1.4,-1.4,-1.4),Vector3(2.8,3.4,3.4)); mi.gi_mode=0
		for i in mi.mesh.get_surface_count():
			var n:String=mi.mesh.surface_get_material(i).resource_name.get_slice("_",1); var x:=ShaderMaterial.new(); x.shader=shader(n=="opacity"); var d:="res://people/%s/%s_"%[model,n]
			x.set_shader_parameter("tex",load(d+"color.png") if not (zombie and n in ["head","body"]) else load("res://people/%s/z%s_color.png"%[model,n])); x.set_shader_parameter("nm",load(d+"normal.png") if ResourceLoader.exists(d+"normal.png") else flat_nm)
			if n=="body": x.set_shader_parameter("tint",Vector3(tint.r,tint.g,tint.b))
			mi.set_surface_override_material(i,x); mats.append(x)
	ap=AnimationPlayer.new(); m.add_child(ap); ap.root_node=NodePath(".."); sk.name="Skeleton3D"; if sk.get_parent()!=m: sk.reparent(m)
	var lib:=AnimationLibrary.new(); for a in anims: lib.add_animation(a,clip(a,sk))
	ap.add_animation_library("",lib); ap.playback_default_blend_time=.35; mod=PoseMod.new(); mod.p=self; sk.add_child(mod); play(anims[0]); ap.seek(randf()*2.0,true)
	shadow=MeshInstance3D.new(); var q:=PlaneMesh.new(); q.size=Vector2(1.1,1.1); shadow.mesh=q; var sm:=ShaderMaterial.new(); var ss:=Shader.new(); ss.code="shader_type spatial; render_mode unshaded,blend_mul,depth_draw_never; uniform float a=1.0; void fragment(){ float r=length(UV-0.5)*2.0; ALBEDO=vec3(1.0-0.62*a*smoothstep(1.0,0.0,r)); }"; sm.shader=ss; shadow.material_override=sm; shadow.position.y=.018; add_child(shadow); relight()
func play(a:String,sp:=1.0)->void:
	if a==cur: ap.speed_scale=sp; return
	cur=a; ap.play(a); ap.speed_scale=sp
func relight()->void:
	if world==null: return
	var l:=world.light(global_position+Vector3(0,1.1,0)); for m in mats: m.set_shader_parameter("amb",l)
	if gun: gun.light(l)
func bone(n:String)->Transform3D: return sk.global_transform*sk.get_bone_global_pose(sk.find_bone("Bip01 "+n))
func wear_mask(col:Color)->void:
	# a hockey-style shell and hood fitted to the head bone
	var b:=BoneAttachment3D.new(); b.bone_name="Bip01 Head"; sk.add_child(b); var inv:=sk.get_bone_global_rest(sk.find_bone("Bip01 Head")).affine_inverse(); var h:=Node3D.new(); h.transform=inv; b.add_child(h)
	var part:=func(size:Vector3,at:Vector3,c:Color,cutface:float):
		var st:=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES); var R:=26; var C:=44; var pt:=func(i,j): var u:float=PI*i/R; var v:float=TAU*j/C; return Vector3(sin(u)*sin(v),cos(u),sin(u)*cos(v))
		for i in R: for j in C:
			var P=[pt.call(i,j),pt.call(i,j+1),pt.call(i+1,j),pt.call(i+1,j+1)]; var mid:Vector3=(P[0]+P[3])/2
			if cutface>0 and mid.z<cutface: continue
			if cutface<0 and mid.z> -cutface and mid.y<.62: continue
			if cutface>0 and Vector2((absf(mid.x)-.36)/.20,(mid.y-.13)/.14).length()<1.0: continue
			for k in [0,2,1,1,2,3]: st.set_normal(P[k].normalized()); st.set_uv(Vector2(.5,.5)); st.set_tangent(Plane(1,0,0,1)); st.add_vertex(P[k]*size+at)
		var mi:=MeshInstance3D.new(); mi.mesh=st.commit(); var x:=ShaderMaterial.new(); x.shader=shader(true); var im:=Image.create(2,2,false,Image.FORMAT_RGBA8); im.fill(Color.WHITE); x.set_shader_parameter("tex",ImageTexture.create_from_image(im)); x.set_shader_parameter("nm",flat_nm); x.set_shader_parameter("tint",Vector3(c.r,c.g,c.b)); mi.material_override=x; mats.append(x); h.add_child(mi)
	part.call(Vector3(.108,.150,.135),Vector3(0,1.705,.018),Color(.03,.03,.035),-.60); part.call(Vector3(.096,.130,.130),Vector3(0,1.685,.034),col,.40)
func hold(g:Node3D)->void: gun=g; sk.add_child(g)
func _process(dt:float)->void:
	aim=move_toward(aim,aim_want,dt*4.0); kick=move_toward(kick,0,dt*7.0); lit+=1
	if lit%6==0 and not (dead and mod.rest>1.5): relight()
	if dead: var c:=bone("Spine"); shadow.global_position=Vector3(c.origin.x,world.floor_at(c.origin)+.018,c.origin.z)
func revive()->void: dead=false; mod.falling=false; mod.rest=0; kick=0; aim=0; visible=true; shadow.position=Vector3(0,.018,0)
func die(push:Vector3)->void: dead=true; aim_want=0; mod.start(push)
# where a shot along a line hits: "" or head / body / limb
func hit(o:Vector3,d:Vector3,far:float)->Array:
	var best:=[far,""]; var seg:=[["Head","",.125,"head"],["Pelvis","Neck",.175,"body"],["L UpperArm","L Hand",.06,"limb"],["R UpperArm","R Hand",.06,"limb"],["L Thigh","L Calf",.095,"limb"],["R Thigh","R Calf",.095,"limb"],["L Calf","L Foot",.07,"limb"],["R Calf","R Foot",.07,"limb"]]
	for s in seg:
		var a:=bone(s[0]).origin; var b:Vector3= bone(s[1]).origin if s[1]!="" else a+Vector3(0,.12,0); if s[1]=="": a+=Vector3(0,.06,0)
		var r:=Geometry3D.get_closest_points_between_segments(o,o+d*best[0],a,b); if r[0].distance_to(r[1])<s[2]: best=[maxf(0,(r[0]-o).dot(d)-s[2]*.7),s[3]]
	return best
