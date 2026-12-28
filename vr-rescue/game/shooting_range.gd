class_name ShootingRange extends Stage
# Target practice: paper targets with scoring rings, steel plates that fall, one target that slides from side to side.
class Tgt:
	var n:Node3D
	var kind:="paper"
	var mat:ShaderMaterial
	var fall:=0.0
	var down:=0.0
	var holes:=[]
	var x0:=0.0
var tg:=[]; var score:=0; var last:="-"; var timed:=0.0; var best:=0; var board:Label3D; var btn:=[]
func mat(tex:String,tint:=Color.WHITE)->ShaderMaterial:
	var m:=ShaderMaterial.new(); m.shader=Person.shader(true); m.set_shader_parameter("tex",load("res://tex/%s.png"%tex)); m.set_shader_parameter("nm",Person.flat()); m.set_shader_parameter("tint",Vector3(tint.r,tint.g,tint.b)); return m
func box(par:Node3D,size:Vector3,at:Vector3,m:Material)->MeshInstance3D:
	var i:=MeshInstance3D.new(); var b:=BoxMesh.new(); b.size=size; b.add_uv2=false; i.mesh=b; i.material_override=m; i.position=at; par.add_child(i); return i
func add(kind:String,at:Vector3)->void:
	var x:=Tgt.new(); x.kind=kind; x.n=Node3D.new(); add_child(x.n); x.n.position=at; x.x0=at.x; var l:=world.light(at)
	if kind=="steel":
		x.mat=mat("steel",Color(.95,.95,.9)); var c:=MeshInstance3D.new(); var d:=CylinderMesh.new(); d.top_radius=.125; d.bottom_radius=.125; d.height=.018; c.mesh=d; c.rotation.x=PI/2; c.position.y=.20; c.material_override=x.mat; x.n.add_child(c); box(x.n,Vector3(.03,.09,.012),Vector3(0,.04,0),x.mat)
	else:
		x.mat=mat("target"); var q:=MeshInstance3D.new(); var m:=QuadMesh.new(); m.size=Vector2(.52,.69); q.mesh=m; q.material_override=x.mat; x.n.add_child(q); var k:=mat("black"); k.set_shader_parameter("amb",l); box(x.n,Vector3(.54,.02,.02),Vector3(0,.355,-.012),k); box(x.n,Vector3(.012,world_top(at),.012),Vector3(0,.36+world_top(at)/2,-.012),k)
	x.mat.set_shader_parameter("amb",l); tg.append(x)
func world_top(at:Vector3)->float: return 3.2-at.y-.36
func button(txt:String,at:Vector3,act:Callable,col:Color)->void:
	var n:=Node3D.new(); add_child(n); n.position=at; var m:=StandardMaterial3D.new(); m.shading_mode=0; m.albedo_color=col; box(n,Vector3(.62,.24,.03),Vector3.ZERO,m); var l:=Label3D.new(); l.text=txt; l.pixel_size=.0014; l.font_size=64; l.outline_size=0; l.modulate=Color(.02,.05,.08); l.position.z=.02; n.add_child(l); btn.append([n,act])
func begin()->void:
	for a in [[-4.4,-7.0],[-2.2,-10.0],[0.0,-15.0],[2.2,-20.0],[4.4,-25.0]]: add("paper",Vector3(a[0],1.55,a[1]))
	add("move",Vector3(0,1.55,-8.0)); var k:=mat("steel",Color(.35,.35,.38)); k.set_shader_parameter("amb",world.light(Vector3(3.2,1,-12))); box(self,Vector3(3.0,.07,.07),Vector3(3.6,1.0,-12.0),k)
	for x in [2.2,5.0]: box(self,Vector3(.07,1.0,.07),Vector3(x,.5,-12.0),k)
	for i in 6: add("steel",Vector3(2.4+i*.48,1.035,-12.0))
	button("NEW TARGETS",Vector3(-1.55,1.30,-2.6),fresh,Color(.42,.80,1)); button("60 SECONDS",Vector3(1.55,1.30,-2.6),func(): fresh(); timed=60.0; Sfx.play(g,"ding",Vector3(0,2,-3)),Color(1,.78,.30))
	var m:=StandardMaterial3D.new(); m.shading_mode=0; m.albedo_color=Color(.03,.04,.06); box(self,Vector3(2.7,.42,.04),Vector3(0,2.72,-3.4),m); board=Label3D.new(); board.pixel_size=.0021; board.font_size=64; board.outline_size=0; board.modulate=Color(1,.82,.4); board.position=Vector3(0,2.72,-3.37); add_child(board)
func fresh()->void:
	score=0; last="-"; timed=0; g.pl.fired=0; g.pl.hits=0; Sfx.play(g,"click",g.pl.head())
	for x in tg:
		for h in x.holes: h.queue_free()
		x.holes=[]; x.down=0; x.fall=0
func after(dt:float)->void:
	if timed>0:
		timed-=dt
		if timed<=0: timed=0; best=maxi(best,score); g.banner("TIME!  %d POINTS"%score); Sfx.play(g,"win",g.pl.head())
	for x in tg:
		if x.kind=="move": x.n.position.x=sin(g.t*.55)*4.6; if g.pl.tick%6==0: x.mat.set_shader_parameter("amb",world.light(x.n.position))
		if x.kind=="steel":
			if x.down>0: x.down-=dt
			x.fall=move_toward(x.fall,1.0 if x.down>0 else 0.0,dt*(5.0 if x.down>0 else 1.5)); x.n.rotation.x=-1.45*x.fall
	board.text="Score %d    Last %s    Hits %d of %d%s"%[score,last,g.pl.hits,g.pl.fired,"    Time %d"%ceili(timed) if timed>0 else ("    Best %d"%best if best>0 else "")]
func status()->String: return "Score %d   Last %s"%[score,last]
func trace(o:Vector3,d:Vector3,far:float)->Array:
	var b:=[far,null,""]
	for q in btn: var h:=plane(q[0],o,d,.31,.12); if h.size()>0 and h[0]<b[0]: b=[h[0],q,"button"]
	for x in tg:
		if x.kind=="steel":
			if x.fall>.3: continue
			var c:Vector3=x.n.global_position+Vector3(0,.20,0); var s:=(c.z-o.z)/d.z if absf(d.z)>.001 else -1.0
			if s>0 and s<b[0] and (o+d*s).distance_to(c)<.127: b=[s,x,"steel"]
		else: var h:=plane(x.n,o,d,.26,.345); if h.size()>0 and h[0]<b[0]: b=[h[0],x,"paper"]
	return b
func plane(n:Node3D,o:Vector3,d:Vector3,w:float,h:float)->Array:
	if absf(d.z)<.001: return []
	var c:=n.global_position; var s:=(c.z-o.z)/d.z; var q:=o+d*s-c
	return [s,q.x,q.y] if s>0 and absf(q.x)<w and absf(q.y)<h else []
func struck(x,part:String,_d:Vector3,at:Vector3,_dmg:int)->bool:
	if part=="button": x[1].call(); return false
	if part=="steel": x.down=3.5; score+=10; last="10"; Sfx.play(g,"ding",at,0); return true
	var q:Vector3=at-x.n.global_position; var px:=Vector2((q.x/.52+.5)*512,(.5-q.y/.69)*680); var r:=px.distance_to(Vector2(256,390)); var s:=0
	for k in [[20.0,10],[48.0,9],[82.0,8],[116.0,7],[150.0,6]]: if r<k[0]: s=k[1]; break
	if s==0: s=10 if px.distance_to(Vector2(256,104))<34 else 5 if (px.y>210 and px.y<620 and absf(px.x-256)<180) or (px.y>40 and px.y<=210 and absf(px.x-256)<64) else 0
	score+=s; last=str(s) if s>0 else "miss"; var h:MeshInstance3D=g.hole(at+Vector3(0,0,.004),Vector3(0,0,1),.03,x.n); x.holes.append(h)
	if x.holes.size()>40: x.holes.pop_front().queue_free()
	return s>0
