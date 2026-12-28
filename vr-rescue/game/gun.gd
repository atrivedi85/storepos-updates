class_name Gun extends Node3D
# A pistol modelled here from side outlines (no real maker's design). Barrel along -Z; the origin is the middle of the slide. The slide and the magazine move.
static var parts:={}; var mats:=[]; var slide:Node3D; var mag:Node3D; var star:MeshInstance3D; var flash_t:=0.0; var back:=0.0; var locked:=false; var mag_in:=true
static func ext(o:PackedVector2Array,w:float,bev:float,st:SurfaceTool,cx:=0.0)->void:
	# outline (x = forward, y = up) pulled out to a width, with softened edges
	if not Geometry2D.is_polygon_clockwise(o): o.reverse()
	var n:=o.size(); var inn:=PackedVector2Array()
	for i in n:
		var a:=(o[i]-o[(i-1+n)%n]).normalized(); var b:=(o[(i+1)%n]-o[i]).normalized(); var m:=(Vector2(a.y,-a.x)+Vector2(b.y,-b.x)); var k:=maxf(m.length_squared()/2.0,.35); inn.append(o[i]+m/2.0/k*bev)
	var v:=func(p:Vector2,x:float): return Vector3(cx+x,p.y,-p.x)
	var tri:=func(A,B,C): var nn:=Plane(A,B,C).normal; var ref:=Vector3(1,0,0) if absf(nn.x)<.8 else Vector3(0,0,1); for q in [A,B,C]: st.set_normal(nn); st.set_tangent(Plane(ref.x,ref.y,ref.z,1)); st.set_uv(Vector2(q.z,q.y)*6.0+Vector2(q.x*6.0,0)); st.add_vertex(q)
	var ix:=Geometry2D.triangulate_polygon(inn); var h:=w/2
	for s in [1,-1]:
		for i in range(0,ix.size(),3):
			var A=v.call(inn[ix[i]],h*s); var B=v.call(inn[ix[i+1]],h*s); var C=v.call(inn[ix[i+2]],h*s); if Plane(A,B,C).normal.x*s<0: var t=B; B=C; C=t
			tri.call(A,B,C)
		for i in n:
			var j:=(i+1)%n; var a=v.call(o[i],(h-bev)*s); var b=v.call(o[j],(h-bev)*s); var c=v.call(inn[i],h*s); var d=v.call(inn[j],h*s)
			if s>0: tri.call(a,b,c); tri.call(b,d,c)
			else: tri.call(a,c,b); tri.call(b,c,d)
	for i in n: var j:=(i+1)%n; var a=v.call(o[i],h-bev); var b=v.call(o[j],h-bev); var c=v.call(o[i],-h+bev); var d=v.call(o[j],-h+bev); tri.call(a,c,b); tri.call(b,c,d)
static func P(s:Array)->PackedVector2Array:
	var r:=PackedVector2Array()
	for i in range(0,s.size(),2): r.append(Vector2(s[i],s[i+1])*.001)
	return r
static func make()->void:
	make_rifle()
	var st:=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	ext(P([-88,2,-86,24,-82,27,92,27,98,22,98,2]),.028,.003,st); ext(P([-84,27,-84,33,-74,33,-72,27]),.020,.001,st); ext(P([84,27,86,33,91,33,92,27]),.004,.0008,st)
	for i in 7: ext(P([-80+i*5,5,-78+i*5,24,-76+i*5,24,-78+i*5,5]),.0296,.0006,st)
	parts.slide=st.commit()
	st=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	ext(P([-90,2,94,2,94,-14,40,-16,-18,-16,-24,-34,-46,-112,-94,-104,-74,-40,-72,-20,-90,-8]),.026,.004,st); ext(P([-28,-46,-46,-106,-90,-99,-72,-42,-60,-30]),.032,.004,st)
	ext(P([38,-14,42,-24,34,-44,0,-48,-26,-42,-24,-36,0,-42,30,-39,36,-24,32,-14]),.010,.002,st); ext(P([-2,-14,4,-14,2,-28,-6,-38,-10,-37,-3,-27]),.006,.0015,st); ext(P([99,8,99,20,96,20,96,8]),.012,.001,st)
	parts.frame=st.commit()
	st=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES); ext(P([-30,-20,-50,-112,-88,-106,-68,-20]),.018,.002,st); ext(P([-44,-112,-46,-120,-98,-111,-96,-103]),.029,.003,st); parts.mag=st.commit()
static func make_rifle()->void:
	var st:=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	ext(P([-120,-6,-120,34,-104,42,96,42,110,34,110,-2,60,-10,20,-12,-40,-12,-70,-18]),.040,.004,st); ext(P([110,2,110,40,300,38,312,30,312,6,296,0]),.046,.006,st); ext(P([312,14,312,26,430,25,430,15]),.013,.002,st); ext(P([428,11,428,29,470,28,470,12]),.020,.003,st)
	ext(P([-96,42,-96,48,108,48,108,42]),.020,.001,st); ext(P([116,40,116,46,292,46,292,38]),.020,.001,st)
	for i in 9: ext(P([-88+i*22,48,-88+i*22,51,-78+i*22,51,-78+i*22,48]),.021,.0006,st)
	for i in 8: ext(P([118+i*22,46,118+i*22,49,128+i*22,49,128+i*22,46]),.021,.0006,st)
	ext(P([-120,4,-120,26,-160,26,-160,4]),.026,.003,st); ext(P([-156,30,-262,34,-276,30,-280,-66,-262,-72,-216,-30,-156,-6]),.034,.006,st)
	parts.rframe=st.commit(); st=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	ext(P([-40,-12,-68,-16,-96,-104,-60,-114,-34,-50]),.030,.005,st); ext(P([-34,-12,-28,-12,-30,-36,-6,-44,16,-38,20,-12,26,-12,22,-42,-4,-51,-36,-42]),.010,.002,st); ext(P([-14,-12,-8,-12,-10,-26,-18,-34,-21,-33,-15,-24]),.006,.0015,st)
	ext(P([180,0,200,0,196,-66,168,-66]),.028,.006,st); parts.rgrip=st.commit(); st=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	ext(P([-6,51,-6,60,56,60,56,51]),.024,.002,st); ext(P([-10,60,-10,94,60,94,60,60]),.0035,.0008,st,.0205); ext(P([-10,60,-10,94,60,94,60,60]),.0035,.0008,st,-.0205); ext(P([-10,94,-7,98,57,98,60,94]),.0445,.0015,st); ext(P([-10,59,-10,62,60,62,60,59]),.0445,.0008,st); parts.rsight=st.commit(); st=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	ext(P([26,-10,70,-10,80,-70,98,-134,58,-146,38,-84]),.026,.003,st); parts.rmag=st.commit(); st=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	ext(P([-30,26,-30,36,26,36,26,26]),.044,.002,st); parts.rbolt=st.commit()
var kind:="pistol"; const SPEC:={pistol={size=15,gap=.12,auto=false,dmg=2,muz=-.11,mag=Vector3(0,-.10,.07)},rifle={size=30,gap=.095,auto=true,dmg=2,muz=-.47,mag=Vector3(0,-.08,-.06)}}
func spec()->Dictionary: return SPEC[kind]
func _m(mesh:Mesh,col:Color,par:Node3D)->void:
	var mi:=MeshInstance3D.new(); mi.mesh=mesh; var m:=ShaderMaterial.new(); m.shader=Person.shader(false); m.set_shader_parameter("tex",load("res://tex/steel.png")); m.set_shader_parameter("nm",Person.flat()); m.set_shader_parameter("tint",Vector3(col.r,col.g,col.b)); mi.material_override=m; mats.append(m); par.add_child(mi)
func _init(k:="pistol"):
	kind=k
	if parts.is_empty(): make()
	slide=Node3D.new(); add_child(slide); mag=Node3D.new(); add_child(mag)
	if k=="pistol": _m(parts.slide,Color(.20,.21,.23),slide); _m(parts.frame,Color(.09,.09,.10),self); _m(parts.mag,Color(.13,.13,.14),mag)
	else:
		_m(parts.rbolt,Color(.32,.32,.34),slide); _m(parts.rframe,Color(.13,.135,.14),self); _m(parts.rmag,Color(.10,.10,.11),mag); _m(parts.rgrip,Color(.07,.07,.075),self); _m(parts.rsight,Color(.05,.05,.055),self)
		var gl:=MeshInstance3D.new(); var gq:=QuadMesh.new(); gq.size=Vector2(.032,.030); gl.mesh=gq; var gs:=Shader.new(); gs.code="shader_type spatial; render_mode unshaded,cull_disabled,depth_draw_never; void fragment(){ vec3 v=normalize(VIEW); vec3 n=normalize(NORMAL); vec2 o=vec2(dot(v,TANGENT),dot(v,BINORMAL)); vec2 p=o*30.0; float d=length(p); float ring=smoothstep(0.10,0.05,abs(d-0.75)); float dot_=smoothstep(0.16,0.09,d); ALBEDO=mix(vec3(0.25,0.5,0.55),vec3(1.0,0.12,0.06),clamp(ring+dot_,0.0,1.0)); ALPHA=clamp(ring+dot_,0.0,1.0)*0.95+0.05; }"; var gm:=ShaderMaterial.new(); gm.shader=gs; gl.material_override=gm; gl.position=Vector3(0,.079,-.055); add_child(gl)
	star=MeshInstance3D.new(); var q:=QuadMesh.new(); q.size=Vector2(.17,.17); star.mesh=q; var s:=Shader.new(); s.code="shader_type spatial; render_mode unshaded,blend_add,depth_draw_never,cull_disabled; uniform float a; void vertex(){ MODELVIEW_MATRIX=VIEW_MATRIX*mat4(INV_VIEW_MATRIX[0],INV_VIEW_MATRIX[1],INV_VIEW_MATRIX[2],MODEL_MATRIX[3]); } void fragment(){ vec2 p=UV*2.0-1.0; float r=length(p),t=atan(p.y,p.x); float f=pow(max(1.0-r*(1.0+0.7*sin(t*7.0+a*40.0)),0.0),1.6); ALBEDO=vec3(1.0,0.72,0.34)*f*3.0; }"; var m:=ShaderMaterial.new(); m.shader=s; star.material_override=m; star.position=Vector3(0,.014 if k=="pistol" else .02,spec().muz-.04); star.visible=false; add_child(star)
func light(l:Array)->void: for m in mats: m.set_shader_parameter("amb",l)
func muzzle()->Vector3: return to_global(Vector3(0,.014 if kind=="pistol" else .02,spec().muz))
func bang(last:=false)->void: back=1.0; locked=last; flash_t=.045; star.visible=true; star.material_override.set_shader_parameter("a",randf()); var z:=muzzle(); RenderingServer.global_shader_parameter_set("flash",Vector4(z.x,z.y,z.z,7.0))
func _process(dt:float)->void:
	back=maxf(1.0 if locked else 0.0,back-dt*14.0); slide.position.z=(.036 if kind=="pistol" else .05)*back; mag.visible=mag_in
	if flash_t>0:
		flash_t-=dt
		if flash_t<=0: star.visible=false; RenderingServer.global_shader_parameter_set("flash",Vector4(0,0,0,0))
func only_mag()->void:
	for c in get_children():
		if c!=mag: c.visible=false
	set_process(false)
