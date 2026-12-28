extends Node3D
# The bank mission: robbers, hostages, shooting, winning and losing.
var world:World; var pl:Player; var state:="menu"; var bad:=[]; var good:=[]; var t:=0.0; var endt:=0.0; var board:Node3D; var text:Label3D; var head:Label3D; var marks:=[]; var fx:=[]; var saved:=0; var lined:=0
const ROB=[["Business_Male_02",Color(.62,.07,.06),Vector3(-2.2,0,-1.9),15,[Vector3(-4.2,0,-.9),Vector3(-6.6,0,-2.2)]],["Business_Male_03",Color(.80,.79,.74),Vector3(5.9,0,1.9),-100,[Vector3(5.9,0,.0),Vector3(6.6,0,3.6)]],
["Business_Male_04",Color(.08,.20,.55),Vector3(1.0,0,-4.6),10,[Vector3(-3.4,0,-4.4),Vector3(3.6,0,-4.4)]],["Business_Male_02",Color(.80,.62,.10),Vector3(-4.4,0,-7.7),20,[Vector3(-1.0,0,-7.6),Vector3(-4.6,0,-5.0)]],
["Business_Male_03",Color(.10,.38,.16),Vector3(4.2,0,-10.9),0,[Vector3(7.9,0,-10.6),Vector3(4.2,0,-12.6)]],["Business_Male_04",Color(.62,.07,.06),Vector3(-3.4,0,-12.4),-50,[Vector3(-3.0,0,-10.4)]]]
const HOS=[["Male_Adult_07",Vector3(-1.5,0,1.6),200],["Female_Adult_05",Vector3(1.7,0,2.0),160],["Female_Adult_01",Vector3(3.2,0,-.6),190],["Male_Adult_14",Vector3(-6.9,0,.4),130],["Business_Female_03",Vector3(-.6,0,-6.0),20],["Business_Male_06",Vector3(5.7,0,-7.3),-40],["Female_Adult_09",Vector3(7.9,0,-12.6),-60],["Business_Female_03",Vector3(-8.3,0,-10.2),100]]
class Rob:
	var p:Person
	var st:="guard"
	var wait:=0.0
	var burst:=0
	var home:Vector3
	var face:=0.0
	var spots:=[]
	var goal:=Vector3.ZERO
	var hp:=2
	var lost:=0.0
	var scan:=0.0
func _ready():
	Sfx.make(); RenderingServer.set_default_clear_color(Color(.62,.72,.82)); world=World.new(); add_child(world); pl=Player.new(); pl.game=self; pl.world=world; add_child(pl); pl.cam.make_current()
	var xi:=XRServer.find_interface("OpenXR")
	if xi and (xi.is_initialized() or (not OS.has_environment("BOT") and OS.has_feature("mobile") and xi.initialize())):
		get_viewport().use_xr=true; pl.xr=true; DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED); Engine.physics_ticks_per_second=72; xi.pose_recentered.connect(func(): if state=="menu": lined=0)
	board=Node3D.new(); add_child(board); var q:=MeshInstance3D.new(); var m:=BoxMesh.new(); m.size=Vector3(2.3,1.45,.05); q.mesh=m; var sm:=StandardMaterial3D.new(); sm.shading_mode=0; sm.albedo_color=Color(.05,.08,.13); q.material_override=sm; board.add_child(q)
	head=Label3D.new(); text=Label3D.new()
	for l in [[head,.0030,Color(1,.80,.42),.47],[text,.00125,Color(.92,.95,1),-.12]]: l[0].pixel_size=l[1]; l[0].font_size=64; l[0].outline_size=0; l[0].modulate=l[2]; l[0].position=Vector3(0,l[3],.03); l[0].double_sided=false; board.add_child(l[0])
	reset(); show_board("BANK ROBBERY","Six masked robbers are holding eight people.\nStop the robbers. Do not hit a hostage.\n\nLeft stick: walk    Right stick: turn (press: crouch)\nTrigger: shoot    A or B: drop the magazine\nLeft grip at your belt: new magazine, bring it to the gun\n\nPull the trigger to begin",Vector3(0,1.75,7.0),0)
	if OS.has_environment("BOT"): add_child(load("res://bot.gd").new())
func show_board(a:String,b:String,p:Vector3,r:float)->void: head.text=a; text.text=b; board.position=p; board.rotation.y=r; board.visible=true
func reset()->void:
	for r in bad: r.p.queue_free()
	for h in good: h.p.queue_free()
	for m in marks: m.queue_free()
	bad=[]; good=[]; marks=[]; t=0; saved=0
	for r in ROB:
		var x:=Rob.new(); x.p=Person.new(); add_child(x.p); x.p.position=r[2]; x.home=r[2]; x.face=deg_to_rad(r[3]); x.p.rotation.y=x.face; x.spots=r[4]; x.p.setup(world,r[0],["m_idle_neutral_01","m_run_neutral_01","m_walk_neutral_01","m_idle_look_around_01"]); x.p.wear_mask(r[1]); x.p.hold(Gun.new()); bad.append(x)
	for h in HOS: var p:=Person.new(); add_child(p); p.position=h[1]; p.rotation.y=deg_to_rad(h[2]); var g:="f_" if h[0].contains("Female") else "m_"; p.setup(world,h[0],[g+"crouch_idle",g+"idle_nervous_01",g+"run_neutral_01"]); good.append({p=p,path=[],wait=0.0,out=false})
	align(); pl.ammo=15; pl.health=5; pl.fired=0; pl.hits=0; pl.gun.mag_in=true; pl.gun.locked=false; pl.low_on=false
# put the player on the pavement facing the door, whichever way he really stands in his room
func align()->void:
	pl.rotation.y=0; var f:=-pl.cam.global_basis.z; pl.rotation.y=-atan2(-f.x,-f.z) if Vector2(f.x,f.z).length()>.2 else 0.0
	pl.global_position=Vector3(0,pl.position.y,0); pl.global_position+=Vector3(-pl.head().x,0,9.4-pl.head().z)
func alive()->int: return bad.filter(func(r): return not r.p.dead).size()
func safe()->int: return good.size()+saved
func trigger()->void:
	if state=="menu": state="play"; board.visible=false; Sfx.play(self,"click",pl.head())
	elif endt<=0: reset(); state="play"; board.visible=false
func finish(win:bool,why:String)->void:
	if state!="play": return
	state="won" if win else "lost"; endt=2.0; Sfx.play(self,"win" if win else "lose",pl.head()); var f:=-pl.cam.global_basis.z; f.y=0; f=f.normalized(); var d:=1.9
	var hit:=ray(pl.head(),pl.head()+f*2.1); if hit: d=maxf(.9,pl.head().distance_to(hit.position)-.25)
	show_board("BANK SECURE" if win else "MISSION FAILED",why+"\n\nTime  %d:%02d\nRobbers stopped  %d of %d\nAim  %d%%\n\nPull the trigger to play again"%[int(t)/60,int(t)%60,bad.size()-alive(),bad.size(),0 if pl.fired==0 else pl.hits*100/pl.fired],pl.head()+f*d,atan2(-f.x,-f.z))
	if win:
		var i:=0
		for h in good: i+=1; h.wait=1.0+i*.5; var z:float=h.p.position.z; var x:float=h.p.position.x; h.path=[]; if z<-9: h.path+=[Vector3(5,0,-10.2),Vector3(5,0,-8.2)] if x>1.7 else [Vector3(-4.65,0,-10),Vector3(-4.65,0,-8)]
		for h in good:
			if h.p.position.z<-3.4: h.path+=[Vector3((5.0 if h.p.position.x>1.7 else -4.8) if h.p.position.z<-9 else h.p.position.x,0,-4.4),Vector3(8.3 if h.p.position.x>-3 else -8.3,0,-4.4),Vector3(8.3 if h.p.position.x>-3 else -8.3,0,-2.2),Vector3(3.4 if h.p.position.x>-3 else -3.4,0,1.6),Vector3(2.4 if h.p.position.x>-3 else -2.4,0,4.6)]
			h.path+=[Vector3(0,0,5.2),Vector3(0,0,8),Vector3(randf_range(-6,6),0,9.8)]
func ray(a:Vector3,b:Vector3,mask:=1)->Dictionary: return get_world_3d().direct_space_state.intersect_ray(PhysicsRayQueryParameters3D.create(a,b,mask))
# one bullet. Returns true when it stopped a robber or marked one
func shoot(o:Vector3,d:Vector3,who)->bool:
	var far:=60.0; var h:=ray(o,o+d*60); if h: far=o.distance_to(h.position)
	var end:=o+d*far; var ok:=false; var gl:=ray(o,end,2)
	if gl: crack(gl.position,gl.normal)
	if who==null:
		var best:=far; var man=null; var part:=""; var host:=false
		for r in bad:
			if r.p.dead: continue
			var z:Array=r.p.hit(o,d,best)
			if z[1]!="": best=z[0]; man=r; part=z[1]; host=false
		for g in good:
			var z:Array=g.p.hit(o,d,best)
			if z[1]!="": best=z[0]; man=g; part=z[1]; host=true
		if man:
			end=o+d*best; puff(end,Color(.75,.72,.68),8); Sfx.play(self,"hit",end,-2)
			if host: finish(false,"A hostage was hit.")
			else:
				man.hp-= 2 if part!="limb" else 1; ok=true; alarm(end,20)
				if man.hp<=0: fell(man,d)
				else: man.p.kick=1.5; man.wait+=.5
			tracer(o,end); return ok
		alarm(o,17)
	else:
		# does it pass through the player's body (head down to the hips)?
		var a:=pl.head(); var b:=Vector3(a.x,maxf(.25,a.y-.75),a.z); var c:=Geometry3D.get_closest_points_between_segments(o,end,a,b); var gap:=c[0].distance_to(c[1])
		if gap<.17: pl.hurt(); end=c[0]; tracer(o,end); if pl.health<=0: finish(false,"You were hit too many times.")
		elif gap<1.0: Sfx.play(self,"zip",c[0],-4)
		if gap<.17: return true
	tracer(o,end); if h: puff(end,Color(.8,.78,.72),7); mark(end,h.normal); Sfx.play(self,"hit",end,-8,1.6)
	return ok
func fell(r:Rob,d:Vector3)->void:
	r.p.die(Vector3(d.x,.12,d.z)*1.7); var g:Gun=r.p.gun; r.p.gun=null; var x:=g.global_transform; g.get_parent().remove_child(g); r.p.add_child(g); g.global_transform=x; var tw:=create_tween().set_parallel(); var e:=x.origin+Vector3(d.x*.5+randf_range(-.4,.4),0,d.z*.5+randf_range(-.4,.4)); e.y=.03
	tw.tween_property(g,"global_position:x",e.x,.5); tw.tween_property(g,"global_position:z",e.z,.5); tw.tween_property(g,"global_position:y",e.y,.5).set_ease(Tween.EASE_IN).set_trans(Tween.TRANS_QUAD); tw.tween_property(g,"rotation",Vector3(0,randf()*6,PI/2),.5)
	if alive()==0: get_tree().create_timer(1.2).timeout.connect(func(): finish(true,"All eight hostages are safe."))
func alarm(at:Vector3,dist:float)->void:
	for r in bad:
		var k:=1.0 if (at.z>-3.4)==(r.p.position.z>-3.4) else .55
		if r.st=="guard" and r.p.position.distance_to(at)<dist*k: r.st="fight"; r.wait=randf_range(.9,1.8)
func sees(r:Rob)->bool: var a:=r.p.bone("Head").origin+Vector3(0,.08,0); return a.distance_to(pl.head())<19 and (ray(a,pl.head()).is_empty() or ray(a,pl.head()-Vector3(0,.3,0)).is_empty())
func _physics_process(dt:float)->void:
	if endt>0: endt-=dt
	if pl.xr and state=="menu" and lined<90 and pl.cam.position.length()>.2: lined+=1; if lined in [20,89]: align()
	if state=="play":
		t+=dt
		for r in bad:
			if not r.p.dead and state=="play": think(r,dt)
	elif state=="lost":
		for r in bad: r.p.aim_want=0.0
	for g in good.duplicate(): escape(g,dt)
func think(r:Rob,dt:float)->void:
	var p:=r.p; var to:=pl.head()-p.position; to.y=0; r.scan-=dt
	if r.st=="guard":
		p.aim_want=0.0; p.play("m_idle_neutral_01"); var f:=p.global_basis.z
		if r.scan<=0: r.scan=.2; if to.length()<13 and f.dot(to.normalized())>.1 and sees(r): r.st="fight"; r.wait=randf_range(1.0,1.7); alarm(p.position,6)
		return
	if r.st=="run":
		var d:Vector3=r.goal-p.position; d.y=0; p.aim_want=0.0; p.play("m_run_neutral_01",1.0); if d.length()<.15: r.st="fight"; r.wait=randf_range(.5,1.0); return
		p.position+=d.normalized()*minf(d.length(),3.3*dt); p.rotation.y=lerp_angle(p.rotation.y,atan2(d.x,d.z),dt*9); return
	p.play("m_idle_neutral_01"); p.aim_want=1.0; p.aim_at=p.aim_at.lerp(pl.head()-Vector3(0,.22,0),clampf(dt*5,0,1)) if p.aim_at!=Vector3.ZERO else pl.head(); p.rotation.y=lerp_angle(p.rotation.y,atan2(to.x,to.z)+.18,dt*5); r.wait-=dt
	if r.scan<=0: r.scan=.15; r.lost=0.0 if sees(r) else r.lost+.15
	if r.wait>0 or p.aim<.95: return
	if r.lost>0:
		if r.lost>5: r.lost=.01; move(r)
		return
	var o:Vector3=p.gun.muzzle(); var sp:=.028+.10/(1.0+t*.03); var v:Vector3=(pl.head()-Vector3(0,.25,0)-o).normalized(); v=(v+Vector3(randfn(0,sp),randfn(0,sp),randfn(0,sp))).normalized()
	p.gun.bang(); p.kick=1.0; Sfx.play(self,"far",o,-3,.95); shoot(o,v,r); r.burst+=1; r.wait=randf_range(.28,.5)
	if r.burst>=3: r.burst=0; r.wait=randf_range(1.1,2.2); if randf()<.45: move(r)
func move(r:Rob)->void:
	var l:=[]
	for s in r.spots+[r.home]:
		if s.distance_to(r.p.position)>.5 and ray(r.p.position+Vector3(0,.9,0),s+Vector3(0,.9,0)).is_empty(): l.append(s)
	if l.size()>0: r.goal=l.pick_random(); r.st="run"
func escape(g:Dictionary,dt:float)->void:
	if g.path.is_empty(): return
	g.wait-=dt; if g.wait>0: return
	var p:Person=g.p; var s:="m_" if p.male else "f_"
	if not g.out: g.out=true; g.wait=.7; p.play(s+"idle_nervous_01"); return
	var d:Vector3=g.path[0]-p.position; d.y=0; p.play(s+"run_neutral_01")
	if d.length()<.2:
		g.path.pop_front()
		if g.path.is_empty(): good.erase(g); p.queue_free(); saved+=1
		return
	p.position+=d.normalized()*minf(d.length(),3.0*dt); p.rotation.y=lerp_angle(p.rotation.y,atan2(d.x,d.z),dt*8)
# ---- small effects ----
static var _tm:StandardMaterial3D
func tracer(a:Vector3,b:Vector3)->void:
	if a.distance_to(b)<.6: return
	if _tm==null: _tm=StandardMaterial3D.new(); _tm.shading_mode=0; _tm.albedo_color=Color(1,.85,.5,.55); _tm.transparency=1; _tm.blend_mode=1
	var m:=MeshInstance3D.new(); var x:=BoxMesh.new(); x.size=Vector3(.008,.008,minf(a.distance_to(b)*.5,3.0)); m.mesh=x; m.material_override=_tm; add_child(m); m.position=a.lerp(b,.3); m.look_at(b,Vector3.UP if absf((b-a).normalized().y)<.95 else Vector3.RIGHT); var tw:=create_tween(); tw.tween_property(m,"position",b,.05); tw.tween_callback(m.queue_free)
func puff(p:Vector3,c:Color,n:int)->void:
	for i in n:
		var m:=MeshInstance3D.new(); var x:=QuadMesh.new(); x.size=Vector2.ONE*randf_range(.03,.09); m.mesh=x; var k:=StandardMaterial3D.new(); k.shading_mode=0; k.albedo_color=Color(c,.5); k.transparency=1; k.billboard_mode=1; m.material_override=k; add_child(m); m.position=p; var tw:=create_tween().set_parallel(); tw.tween_property(m,"position",p+Vector3(randf()-.5,randf()*.5,randf()-.5)*.6,.45).set_ease(Tween.EASE_OUT); tw.tween_property(k,"albedo_color:a",0.0,.45); tw.chain().tween_callback(m.queue_free)
func mark(p:Vector3,n:Vector3)->void:
	var m:=MeshInstance3D.new(); var x:=QuadMesh.new(); x.size=Vector2.ONE*.045; m.mesh=x; var k:=ShaderMaterial.new(); var s:=Shader.new(); s.code="shader_type spatial; render_mode unshaded,blend_mul,depth_draw_never; void fragment(){ float r=length(UV-0.5)*2.0; ALBEDO=vec3(mix(0.08,1.0,smoothstep(0.25,1.0,r))); }"; k.shader=s; m.material_override=k; add_child(m); m.position=p+n*.004; m.look_at(p-n,Vector3.UP if absf(n.y)<.9 else Vector3.RIGHT); marks.append(m); if marks.size()>60: marks.pop_front().queue_free()
func crack(p:Vector3,n:Vector3)->void:
	Sfx.play(self,"glass",p,-3); puff(p,Color(.9,.95,1),6); var m:=MeshInstance3D.new(); var x:=QuadMesh.new(); x.size=Vector2.ONE*randf_range(.24,.42); m.mesh=x; var k:=ShaderMaterial.new(); var s:=Shader.new(); k.shader=s; m.material_override=k; add_child(m); m.position=p+n*.012; m.look_at(p-n,Vector3.UP if absf(n.y)<.9 else Vector3.RIGHT); marks.append(m)
	s.code="shader_type spatial; render_mode unshaded,cull_disabled,depth_draw_never; uniform float a; float h(float x){ return fract(sin(x*91.7+a)*437.5); } void fragment(){ vec2 p=UV*2.0-1.0; float r=length(p),t=atan(p.y,p.x)/6.2832*13.0; float i=floor(t),f=fract(t); float ray=smoothstep(0.10,0.0,abs(f-0.3-0.4*h(i)+0.12*sin(r*9.0+i)))*step(r,0.45+0.55*h(i+5.0)); float ring=smoothstep(0.03,0.0,abs(r-0.28-0.10*h(i+9.0)))+smoothstep(0.02,0.0,abs(r-0.52-0.16*h(i+2.0)))*0.7; float hole=smoothstep(0.09,0.06,r); ALBEDO=mix(vec3(0.85,0.92,0.95),vec3(0.02),hole); ALPHA=clamp(max(hole,(ray+ring)*(1.0-r)*0.9),0.0,0.95); }"; k.set_shader_parameter("a",randf()*50.0)
func drop_mag(p:Vector3)->void:
	var g:=Gun.new(); g.slide.visible=false; add_child(g); g.get_child(2).visible=false; g.global_position=p; g.light(world.light(p))
	var tw:=create_tween(); tw.tween_property(g,"position:y",.03,sqrt(maxf(.02,p.y)/4.9)).set_ease(Tween.EASE_IN).set_trans(Tween.TRANS_QUAD); tw.tween_property(g,"rotation:z",PI/2,.08); tw.tween_interval(8); tw.tween_callback(g.queue_free)
