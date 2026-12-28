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
	var st:=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	ext(P([-88,2,-86,24,-82,27,92,27,98,22,98,2]),.028,.003,st); ext(P([-84,27,-84,33,-74,33,-72,27]),.020,.001,st); ext(P([84,27,86,33,91,33,92,27]),.004,.0008,st)
	for i in 7: ext(P([-80+i*5,5,-78+i*5,24,-76+i*5,24,-78+i*5,5]),.0296,.0006,st)
	parts.slide=st.commit()
	st=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	ext(P([-90,2,94,2,94,-14,40,-16,-18,-16,-24,-34,-46,-112,-94,-104,-74,-40,-72,-20,-90,-8]),.026,.004,st); ext(P([-28,-46,-46,-106,-90,-99,-72,-42,-60,-30]),.032,.004,st)
	ext(P([38,-14,42,-24,34,-44,0,-48,-26,-42,-24,-36,0,-42,30,-39,36,-24,32,-14]),.010,.002,st); ext(P([-2,-14,4,-14,2,-28,-6,-38,-10,-37,-3,-27]),.006,.0015,st); ext(P([99,8,99,20,96,20,96,8]),.012,.001,st)
	parts.frame=st.commit()
	st=SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES); ext(P([-30,-20,-50,-112,-88,-106,-68,-20]),.018,.002,st); ext(P([-44,-112,-46,-120,-98,-111,-96,-103]),.029,.003,st); parts.mag=st.commit()
func _m(mesh:Mesh,col:Color,par:Node3D)->void:
	var mi:=MeshInstance3D.new(); mi.mesh=mesh; var m:=ShaderMaterial.new(); m.shader=Person.shader(false); m.set_shader_parameter("tex",load("res://tex/steel.png")); m.set_shader_parameter("nm",Person.flat()); m.set_shader_parameter("tint",Vector3(col.r,col.g,col.b)); mi.material_override=m; mats.append(m); par.add_child(mi)
func _init():
	if parts.is_empty(): make()
	slide=Node3D.new(); add_child(slide); mag=Node3D.new(); add_child(mag); _m(parts.slide,Color(.20,.21,.23),slide); _m(parts.frame,Color(.09,.09,.10),self); _m(parts.mag,Color(.13,.13,.14),mag)
	star=MeshInstance3D.new(); var q:=QuadMesh.new(); q.size=Vector2(.17,.17); star.mesh=q; var s:=Shader.new(); s.code="shader_type spatial; render_mode unshaded,blend_add,depth_draw_never,cull_disabled; uniform float a; void vertex(){ MODELVIEW_MATRIX=VIEW_MATRIX*mat4(INV_VIEW_MATRIX[0],INV_VIEW_MATRIX[1],INV_VIEW_MATRIX[2],MODEL_MATRIX[3]); } void fragment(){ vec2 p=UV*2.0-1.0; float r=length(p),t=atan(p.y,p.x); float f=pow(max(1.0-r*(1.0+0.7*sin(t*7.0+a*40.0)),0.0),1.6); ALBEDO=vec3(1.0,0.72,0.34)*f*3.0; }"; var m:=ShaderMaterial.new(); m.shader=s; star.material_override=m; star.position=Vector3(0,.014,-.15); star.visible=false; add_child(star)
func light(l:Array)->void: for m in mats: m.set_shader_parameter("amb",l)
func muzzle()->Vector3: return to_global(Vector3(0,.014,-.11))
func bang(last:=false)->void: back=1.0; locked=last; flash_t=.045; star.visible=true; star.material_override.set_shader_parameter("a",randf()); var z:=muzzle(); RenderingServer.global_shader_parameter_set("flash",Vector4(z.x,z.y,z.z,7.0))
func _process(dt:float)->void:
	back=maxf(1.0 if locked else 0.0,back-dt*14.0); slide.position.z=.036*back; mag.visible=mag_in
	if flash_t>0:
		flash_t-=dt
		if flash_t<=0: star.visible=false; RenderingServer.global_shader_parameter_set("flash",Vector4(0,0,0,0))
