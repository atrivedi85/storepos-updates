class_name World extends Node3D
# Loads the bank made by level/build.py: mesh with light already in it, reflections, walls to bump into, and light for the people.
const TONE := "
vec3 tone(vec3 c){ c*=1.05; return clamp((c*(2.51*c+0.03))/(c*(2.43*c+0.59)+0.14),0.0,1.0); }
global uniform vec4 torch_p; global uniform vec3 torch_d;
vec3 torch(vec3 tw,vec3 n){ vec3 d=tw-torch_p.xyz; float q=length(d); vec3 u=d/max(q,0.01); float a=dot(u,torch_d); return vec3(1.0,0.97,0.90)*torch_p.w*(smoothstep(0.93,0.985,a)+0.18*smoothstep(0.75,0.95,a))*max(dot(-u,n)*0.85+0.15,0.0)*smoothstep(0.3,0.9,q)/(1.0+q*q*0.035); }
vec3 out_c(vec3 c){ return tone(c); }
"
const SH := "shader_type spatial;
render_mode unshaded,%s;
uniform sampler2D tex:source_color,filter_linear_mipmap_anisotropic,repeat_enable;
uniform sampler2D lm:filter_linear;
uniform samplerCube c0:filter_linear_mipmap; uniform samplerCube c1:filter_linear_mipmap; uniform samplerCube c2:filter_linear_mipmap; uniform samplerCube c3:filter_linear_mipmap;
uniform vec3 blo[4]; uniform vec3 bhi[4]; uniform vec3 bpc[4]; uniform vec4 fog; uniform vec3 gcol;
uniform float shine; uniform float rough; uniform float glow; uniform float range;
global uniform vec4 flash;
varying vec3 wp; varying vec3 wn;
"+TONE+"
void vertex(){ wp=(MODEL_MATRIX*vec4(VERTEX,1.0)).xyz; wn=NORMAL; }
vec3 bx(vec3 p,vec3 r,vec3 lo,vec3 hi,vec3 c){ vec3 a=(hi-p)/r,b=(lo-p)/r,m=max(a,b); float t=min(m.x,min(m.y,m.z)); return p+r*t-c; }
void fragment(){
 vec3 n=normalize(wn),v=normalize(wp-CAMERA_POSITION_WORLD);
 vec3 a=texture(tex,UV).rgb; vec3 l=texture(lm,UV2).rgb; l=l*l*range;
 vec3 d=flash.xyz-wp; float q=dot(d,d); l+=vec3(1.0,0.75,0.42)*flash.w*max(dot(normalize(d),n)*0.8+0.2,0.0)/(1.0+q*1.5)+torch(wp,n);
 vec3 c=a*l+a*gcol*glow;
 if(shine>0.0){ vec3 r=reflect(v,n); float f=shine*(0.10+0.90*pow(1.0-max(dot(-v,n),0.0),4.0)); if(shine>0.6) f=max(f,0.45); vec3 s; float L=rough*6.0;
  int k=0; for(int q=0;q<4;q++) if(all(greaterThan(wp,blo[q]-vec3(0.02)))&&all(lessThan(wp,bhi[q]+vec3(0.02)))){ k=q; break; }
  vec3 rr=bx(wp,r,blo[k],bhi[k],bpc[k]);
  if(k==0) s=textureLod(c0,rr,L).rgb; else if(k==1) s=textureLod(c1,rr,L).rgb; else if(k==2) s=textureLod(c2,rr,L).rgb; else s=textureLod(c3,rr,L).rgb;
  s=s*s*range; if(shine>0.6) c=mix(c*0.55,s*a*1.35,f); else c+=s*f; %s }
 if(fog.a>0.0) c=mix(fog.rgb,c,exp(-length(wp-CAMERA_POSITION_WORLD)*fog.a));
 ALBEDO=out_c(c); }"
var info:Dictionary; var grid:PackedByteArray; var gd:Array; var nm:String; var ground:=[]; var fog:=Vector4.ZERO; var seats:=[]
func _init(n:="bank"):
	nm=n; var D:="res://level/"+n; info=JSON.parse_string(FileAccess.get_file_as_string(D+".json")); gd=info.grid; ground=info.extra.get("ground",[]); seats=info.extra.get("seats",[]); var fo=info.extra.get("fog"); if fo: fog=Vector4(fo[0],fo[1],fo[2],fo[3])
	grid=FileAccess.get_file_as_bytes(D+"_grid.bin")
	var buf:=FileAccess.get_file_as_bytes(D+".bin"); var lm:Texture2D=load(D+"_light.png"); var cubes=[]
	for i in info.probes.size():
		var im:Image=load(D+"_cube%d.png"%i).get_image(); if im.is_compressed(): im.decompress()
		im.convert(Image.FORMAT_RGB8); var n2:=im.get_height(); var f:Array[Image]=[]
		for k in 6: var g:=im.get_region(Rect2i(k*n2,0,n2,n2)); g.generate_mipmaps(); f.append(g)
		var c:=Cubemap.new(); c.create_from_images(f); cubes.append(c)
	for m in info.mats:
		var nv:int=m.v; var ni:int=m.i; var at:int=m.at; var fl:=buf.slice(at,at+nv*40).to_float32_array(); var ix:=buf.slice(at+nv*40,at+nv*40+ni*4).to_int32_array()
		var P:=PackedVector3Array(); var N:=PackedVector3Array(); var U:=PackedVector2Array(); var W:=PackedVector2Array(); P.resize(nv); N.resize(nv); U.resize(nv); W.resize(nv)
		for i in nv: var o:=i*10; P[i]=Vector3(fl[o],fl[o+1],fl[o+2]); N[i]=Vector3(fl[o+3],fl[o+4],fl[o+5]); U[i]=Vector2(fl[o+6],fl[o+7]); W[i]=Vector2(fl[o+8],fl[o+9])
		var arr=[]; arr.resize(Mesh.ARRAY_MAX); arr[Mesh.ARRAY_VERTEX]=P; arr[Mesh.ARRAY_NORMAL]=N; arr[Mesh.ARRAY_TEX_UV]=U; arr[Mesh.ARRAY_TEX_UV2]=W; arr[Mesh.ARRAY_INDEX]=ix
		var me:=ArrayMesh.new(); me.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,arr); var gl:bool=m.n=="glass"
		var s:=Shader.new(); s.code=SH%(["cull_back,depth_draw_never" if gl else "cull_back","c=s*f; ALPHA=clamp(f*0.8+0.06,0.0,0.7);" if gl else ""])
		var mt:=ShaderMaterial.new(); mt.shader=s; mt.set_shader_parameter("tex",load("res://tex/%s.png"%m.tex)); mt.set_shader_parameter("lm",lm)
		var lo:=PackedVector3Array(); var hi:=PackedVector3Array(); var pc:=PackedVector3Array()
		for i in 4:
			mt.set_shader_parameter("c%d"%i,cubes[mini(i,cubes.size()-1)]); var ok:bool=i<cubes.size(); var bo=info.boxes[mini(i,cubes.size()-1)]; var pr=info.probes[mini(i,cubes.size()-1)]
			lo.append(Vector3(bo[0][0],bo[0][1],bo[0][2]) if ok else Vector3(999,999,999)); hi.append(Vector3(bo[1][0],bo[1][1],bo[1][2]) if ok else Vector3(999,999,999)); pc.append(Vector3(pr[0],pr[1],pr[2]))
		mt.set_shader_parameter("blo",lo); mt.set_shader_parameter("bhi",hi); mt.set_shader_parameter("bpc",pc); mt.set_shader_parameter("fog",fog); mt.set_shader_parameter("gcol",Vector3(m.col[0],m.col[1],m.col[2]) if m.has("col") else Vector3.ONE)
		for k in ["shine","rough","glow"]: mt.set_shader_parameter(k,m[k])
		mt.set_shader_parameter("range",info.range); var mi:=MeshInstance3D.new(); mi.mesh=me; mi.material_override=mt; mi.name=m.n; add_child(mi)
	var b:=StaticBody3D.new(); add_child(b); var gb:=StaticBody3D.new(); gb.collision_layer=2; add_child(gb)
	for c in info.col: var s:=CollisionShape3D.new(); var x:=BoxShape3D.new(); x.size=Vector3(c[3],c[4],c[5]); s.shape=x; s.position=Vector3(c[0],c[1],c[2]); s.rotation.y=c[6]; (gb if c.size()>7 else b).add_child(s)
# light arriving at a point from six sides: +x -x +y -y +z -z
func light(p:Vector3)->Array:
	var g:=[clampf((p.x-gd[3])/gd[6],0,gd[0]-1.001),clampf((p.y-gd[4])/gd[7],0,gd[1]-1.001),clampf((p.z-gd[5])/gd[8],0,gd[2]-1.001)]; var b:=[int(g[0]),int(g[1]),int(g[2])]; var r:=[]
	for f in 6: r.append(Vector3.ZERO)
	for k in 8:
		var w:=1.0; var i:=[0,0,0]
		for a in 3: var o:=(k>>a)&1; i[a]=b[a]+o; w*= g[a]-b[a] if o else 1.0-(g[a]-b[a])
		var at:int=(i[0]+int(gd[0])*(i[1]+int(gd[1])*i[2]))*36
		for f in 6: r[f]+=Vector3(grid.decode_half(at+f*6),grid.decode_half(at+f*6+2),grid.decode_half(at+f*6+4))*w
	return r
# height of the floor
func floor_at(p:Vector3)->float:
	var y:=0.0
	for g in ground: if p.x>=g[0] and p.x<=g[2] and p.z>=g[1] and p.z<=g[3]: y=g[4]
	return y
