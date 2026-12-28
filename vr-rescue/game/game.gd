extends Node3D
# The game: menu, loading a stage, shooting, winning and losing. What happens in a stage is in raid.gd, horde.gd and shooting_range.gd.
var world:World; var pl:Player; var stage:Stage; var stage_name:=""; var state:="hub"; var t:=0.0; var endt:=0.0; var board:Node3D; var text:Label3D; var head:Label3D; var marks:=[]; var lined:=0; var cards:=[]; var ban:Label3D; var ban_t:=0.0; var busy:=false; var env:WorldEnvironment
const STAGES:={
bank={title="BANK ROBBERY",sub="6 robbers, 8 hostages",start=Vector3(0,0,9.4),gun="pistol",col=Color(.95,.75,.35),go="Stop the robbers. Do not hit a hostage."},
theater={title="MOVIE THEATER",sub="7 robbers, 9 hostages",start=Vector3(0,0,9.4),gun="pistol",col=Color(.95,.35,.35),go="Two doors lead to the screen. Hostages are in the seats."},
street={title="ZOMBIES",sub="5 waves at night",start=Vector3(0,0,4.6),gun="rifle",col=Color(.55,.90,.45),go="Hold the street. Aim for the head."},
range={title="FIRING RANGE",sub="Target practice",start=Vector3(0,0,.75),gun="pistol",col=Color(.45,.80,1),go=""}}
const HELP:="Left stick: walk     Right stick: turn (press: crouch)\nTrigger: shoot     A or B: drop the magazine\nReload: squeeze the left grip at your belt, bring it to the gun\nX or Y: switch pistol / rifle     Left grip on the rifle: hold with both hands\nLeft menu button: back to this menu"
func _ready():
	Sfx.make(); RenderingServer.set_default_clear_color(Color.BLACK); pl=Player.new(); pl.game=self; add_child(pl); pl.cam.make_current()
	var xi:=XRServer.find_interface("OpenXR")
	if xi and (xi.is_initialized() or (not OS.has_environment("BOT") and OS.has_feature("mobile") and xi.initialize())):
		get_viewport().use_xr=true; pl.xr=true; DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED); Engine.physics_ticks_per_second=72; xi.pose_recentered.connect(func(): if state in ["hub","ready"]: lined=0)
	board=Node3D.new(); add_child(board); _panel(board,Vector3(2.75,1.45,.05),Color(.05,.08,.13)); head=_text(board,Vector3(0,.47,.03),.0030,Color(1,.80,.42)); text=_text(board,Vector3(0,-.10,.03),.00125,Color(.92,.95,1))
	ban=_text(self,Vector3.ZERO,.004,Color(1,.86,.5)); ban.visible=false; ban.outline_size=16
	var first:=OS.get_environment("STAGE"); load_stage(first if first!="" else "range",first=="")
	if OS.has_environment("BOT"): add_child(load("res://bot.gd").new())
func _panel(par:Node3D,size:Vector3,col:Color)->MeshInstance3D: var q:=MeshInstance3D.new(); var m:=BoxMesh.new(); m.size=size; q.mesh=m; var sm:=StandardMaterial3D.new(); sm.shading_mode=0; sm.albedo_color=col; q.material_override=sm; par.add_child(q); return q
func _text(par:Node3D,at:Vector3,px:float,col:Color)->Label3D: var l:=Label3D.new(); l.pixel_size=px; l.font_size=64; l.outline_size=0; l.modulate=col; l.position=at; l.double_sided=false; par.add_child(l); return l
func load_stage(n:String,hub:=false)->void:
	busy=true
	if world and world.nm==n: _enter(n,hub); return
	pl.black=1.0
	for i in 3: await get_tree().process_frame
	_enter(n,hub)
func _enter(n:String,hub:bool)->void:
	stage_name=n
	if stage: stage.free(); stage=null
	for m in marks: if is_instance_valid(m): m.queue_free()
	marks=[]
	if world==null or world.nm!=n:
		if world: world.free()
		world=World.new(n); add_child(world); pl.world=world
		if n=="theater": _movie()
	hide_cards(); t=0; pl.fresh(STAGES[n].gun); lined=0; state="hub" if hub else "ready"; align(); ban.visible=false
	if hub: show_cards([["bank"],["theater"],["street"],["range"]],"CHOOSE A STAGE",HELP)
	else: _start()
	pl.black=0.0; busy=false
func _start()->void:
	stage={"street":Horde,"range":ShootingRange}.get(stage_name,Raid).new(); stage.g=self; stage.world=world; add_child(stage)
	state="ready"; t=0
	if stage_name=="range": state="play"; stage.begin(); board.visible=false
	else: show_board(STAGES[stage_name].title,STAGES[stage_name].go+"\n\nPull the trigger to begin",pl.head()+Vector3(0,0,-2.0),0); stage.begin()
func _movie()->void:
	var q=world.info.extra.screen; var m:=MeshInstance3D.new(); var k:=QuadMesh.new(); k.size=Vector2(q[3],q[4]); m.mesh=k; m.position=Vector3(q[0]+q[3]/2,q[1]+q[4]/2,q[2]+.02); world.add_child(m); var s:=Shader.new()
	s.code="shader_type spatial; render_mode unshaded; float h(float x){ return fract(sin(x*12.98)*437.5); } void fragment(){ vec2 u=UV; float t=TIME; vec3 c=mix(vec3(0.75,0.42,0.25),vec3(0.10,0.16,0.36),smoothstep(0.75,0.1,u.y)); c+=vec3(1.0,0.85,0.55)*smoothstep(0.075,0.06,length((u-vec2(0.68,0.42+0.03*sin(t*0.1)))*vec2(2.4,1.0))); for(int k=0;k<3;k++){ float f=float(k); float x=u.x*(5.0+f*3.0)+t*(0.05+0.07*f)+f*9.0; float i=floor(x); float b=0.42+0.09*f-0.22*h(i+f*31.0); vec3 w=mix(vec3(0.16,0.16,0.26),vec3(0.03,0.03,0.06),f/2.0); if(u.y>b){ c=w; vec2 g=fract(vec2(fract(x)*5.0,(u.y-b)*26.0)); if(g.x>0.3&&g.x<0.7&&g.y>0.3&&g.y<0.7&&h(i*7.0+floor(fract(x)*5.0)+floor((u.y-b)*26.0)*13.0+f)>0.62) c=vec3(0.95,0.75,0.40)*0.8; } } if(u.y>0.84){ c=vec3(0.04,0.04,0.05); float r=abs(u.y-0.92); float d=fract(u.x*6.0+t*0.8); if(r<0.006&&d<0.5) c=vec3(0.8,0.7,0.3); } float cx=0.46+0.02*sin(t*0.5); vec2 p=(u-vec2(cx,0.865))*vec2(2.4,1.0); if(abs(p.x)<0.14&&p.y>-0.022&&p.y<0.022) c=vec3(0.55,0.06,0.07); if(abs(p.x)<0.075&&p.y>-0.05&&p.y<=-0.022) c=vec3(0.20,0.05,0.06); if(length(p-vec2(-0.085,0.022))<0.017||length(p-vec2(0.085,0.022))<0.017) c=vec3(0.01); c+=vec3(1.0,0.9,0.6)*0.5*max(0.0,1.0-length((p-vec2(0.22,0.0))*vec2(5.0,22.0))); if(u.y<0.09||u.y>0.985) c=vec3(0.0); float n=h(dot(floor(u*vec2(480.0,200.0)),vec2(1.0,57.0))+fract(t)*91.0); ALBEDO=c*(0.93+0.12*n)*1.25; }"
	var x:=ShaderMaterial.new(); x.shader=s; m.material_override=x
func show_board(a:String,b:String,p:Vector3,r:float)->void: head.text=a; text.text=b; board.position=p; board.rotation.y=r; board.visible=true
func hide_cards()->void:
	for c in cards: c.n.queue_free()
	cards=[]; board.visible=false; pl.beam.visible=false
# choices to shoot at: stage cards, or [action, label]
func show_cards(list:Array,title:String,body:String,at:=Vector3.ZERO,yaw:=0.0)->void:
	hide_cards(); pl.beam.visible=true; var c=pl.head() if at==Vector3.ZERO else at; var f:=Vector3(0,0,-1).rotated(Vector3.UP,yaw); var rt:=Vector3(1,0,0).rotated(Vector3.UP,yaw); var n:=list.size(); c.y=pl.head().y
	for i in n:
		var a:=(i-(n-1)/2.0); var N:=Node3D.new(); add_child(N); N.position=c+f*1.75+rt*a*.74+Vector3(0,.10,0); N.rotation.y=yaw-a*.16; var e:=list[i] as Array; var id:String=e[0]; var st:Dictionary=STAGES.get(id,{}); var col:Color=st.get("col",Color(.45,.80,1) if i==0 else Color(.8,.82,.86))
		var p:=_panel(N,Vector3(.68,.42,.03),Color(.05,.08,.13)); var bar:=_panel(N,Vector3(.68,.05,.034),col); bar.position.y=.20; _text(N,Vector3(0,.05,.02),.00105,col).text=st.get("title",e[-1]); _text(N,Vector3(0,-.09,.02),.00075,Color(.86,.9,1)).text=st.get("sub",""); cards.append({n=N,id=id,p=p,hot=false})
	show_board(title,body,c+f*2.3+Vector3(0,.93 if stage else .84,0),yaw); board.rotation.x=.16
func pick()->Dictionary:
	var o=pl.gun.muzzle(); var d=-pl.gun.global_basis.z
	for c in cards:
		var i:Transform3D=c.n.global_transform.affine_inverse(); var a=i*o; var b=i.basis*d; if absf(b.z)<.001: continue
		var s=-a.z/b.z; var q=a+b*s
		if s>0 and absf(q.x)<.34 and absf(q.y)<.23: return c
	return {}
# put the player at the start of the stage facing it, whichever way he really stands in his room
func align()->void:
	var s:Vector3=STAGES[stage_name].start if not (state=="hub" and stage_name=="range") else Vector3(0,0,-6.4); pl.rotation.y=0; var f=-pl.cam.global_basis.z; pl.rotation.y=-atan2(-f.x,-f.z) if Vector2(f.x,f.z).length()>.2 else 0.0
	pl.base=world.floor_at(s); pl.global_position=Vector3(0,pl.base,0); pl.global_position+=Vector3(s.x-pl.head().x,0,s.z-pl.head().z)
func trigger()->void:
	if busy: return
	if state=="ready": state="play"; t=0; board.visible=false; Sfx.play(self,"click",pl.head()); return
	if endt>0: return
	var c:=pick()
	if c.is_empty(): return
	Sfx.play(self,"ding",pl.head(),-8); pl.buzz(pl.R,.5,.05)
	if c.id=="again": load_stage(stage_name)
	elif c.id=="menu": menu()
	elif c.id=="resume": hide_cards(); state="play"
	else: load_stage(c.id)
func menu()->void: load_stage("range",true)
func pause()->void:
	if busy: return
	if state=="play" and stage_name!="range": state="pause"; var f=-pl.cam.global_basis.z; show_cards([["resume","CONTINUE"],["again","START OVER"],["menu","MENU"]],"PAUSED","",pl.head(),atan2(-f.x,-f.z)); board.visible=false
	elif state=="pause": hide_cards(); state="play"
	elif state in ["play","ready"]: menu()
func banner(s:String)->void: ban.text=s; ban.visible=true; ban_t=2.4; Sfx.play(self,"ding",pl.head(),-10,.6)
func finish(win:bool,why:String)->void:
	if state!="play": return
	state="won" if win else "lost"; endt=1.6; Sfx.play(self,"win" if win else "lose",pl.head()); var f=-pl.cam.global_basis.z; var y:=atan2(-f.x,-f.z)
	show_cards([["again","PLAY AGAIN"],["menu","MENU"]],"YOU DID IT" if win else "MISSION FAILED",why+"\n\n"+stage.result()+"\nTime  %d:%02d\nAim  %d%%"%[int(t)/60,int(t)%60,0 if pl.fired==0 else pl.hits*100/pl.fired],pl.head(),y)
func ray(a:Vector3,b:Vector3,mask:=1)->Dictionary: return get_world_3d().direct_space_state.intersect_ray(PhysicsRayQueryParameters3D.create(a,b,mask))
# one bullet. Returns true when it hit something that counts
func shoot(o:Vector3,d:Vector3,who)->bool:
	var far:=60.0; var h:=ray(o,o+d*60)
	if h: far=o.distance_to(h.position)
	var end:=o+d*far; var gl:=ray(o,end,2)
	if gl: crack(gl.position,gl.normal)
	if who==null:
		var b:=stage.trace(o,d,far)
		if b[1]!=null:
			end=o+d*b[0]
			if stage_name!="range": puff(end,Color(.75,.72,.68) if stage_name!="street" else Color(.25,.30,.16),8); Sfx.play(self,"hit",end,-2)
			tracer(o,end); return stage.struck(b[1],b[2],d,end,pl.gun.spec().dmg)
		stage.noise(o)
	else:
		# does it pass through the player's body (head down to the hips)?
		var a=pl.head(); var b2:=Vector3(a.x,maxf(pl.base+.25,a.y-.75),a.z); var c:=Geometry3D.get_closest_points_between_segments(o,end,a,b2); var gap:=c[0].distance_to(c[1])
		if gap<.17:
			pl.hurt(); tracer(o,c[0])
			if pl.health<=0: finish(false,"You were hit too many times.")
			return true
		elif gap<1.0: Sfx.play(self,"zip",c[0],-4)
	tracer(o,end)
	if h: puff(end,Color(.8,.78,.72),7); mark(end,h.normal); Sfx.play(self,"hit",end,-8,1.6)
	return false
func drop_gun(p:Person,d:Vector3)->void:
	var g:Gun=p.gun; p.gun=null; var x:=g.global_transform; g.get_parent().remove_child(g); p.add_child(g); g.global_transform=x; var tw:=create_tween().set_parallel(); var e:=x.origin+Vector3(d.x*.5+randf_range(-.4,.4),0,d.z*.5+randf_range(-.4,.4)); e.y=world.floor_at(e)+.03
	tw.tween_property(g,"global_position:x",e.x,.5); tw.tween_property(g,"global_position:z",e.z,.5); tw.tween_property(g,"global_position:y",e.y,.5).set_ease(Tween.EASE_IN).set_trans(Tween.TRANS_QUAD); tw.tween_property(g,"rotation",Vector3(0,randf()*6,PI/2),.5)
func _physics_process(dt:float)->void:
	if endt>0: endt-=dt
	if pl.xr and state in ["hub","ready"] and lined<90 and pl.cam.position.length()>.2:
		lined+=1
		if lined in [20,89]:
			align()
			if state=="hub": show_cards([["bank"],["theater"],["street"],["range"]],"CHOOSE A STAGE",HELP)
			else: board.position=pl.head()+Vector3(0,0,-2.0)
	if state=="play": t+=dt
	if stage:
		if state=="play": stage.tick(dt)
		if stage and state!="pause": stage.after(dt)
	if stage_name=="street" and stage: stage.process_mode=Node.PROCESS_MODE_DISABLED if state=="pause" else Node.PROCESS_MODE_INHERIT
	if ban.visible:
		ban_t-=dt; var f=-pl.cam.global_basis.z; f.y=0; f=f.normalized(); ban.global_position=ban.global_position.lerp(pl.head()+f*3.2+Vector3(0,.55,0),.12 if ban_t<2.3 else 1.0); ban.rotation.y=atan2(-f.x,-f.z); ban.modulate.a=clampf(ban_t*2,0,1); if ban_t<=0: ban.visible=false
	if cards.size()>0:
		var c:=pick()
		for k in cards: var on:bool=c.size()>0 and c.id==k.id; if on!=k.hot: k.hot=on; k.p.material_override.albedo_color=Color(.16,.26,.42) if on else Color(.05,.08,.13); k.n.scale=Vector3.ONE*(1.06 if on else 1.0); if on: pl.buzz(pl.R,.15,.02)
func hole(p:Vector3,n:Vector3,size:float,par:Node)->MeshInstance3D:
	var m:=MeshInstance3D.new(); var x:=QuadMesh.new(); x.size=Vector2.ONE*size; m.mesh=x; m.material_override=_hm(); par.add_child(m); m.global_position=p; m.look_at(p-n,Vector3.UP if absf(n.y)<.9 else Vector3.RIGHT); return m
static var _hole:ShaderMaterial
static func _hm()->ShaderMaterial:
	if _hole==null: _hole=ShaderMaterial.new(); var s:=Shader.new(); s.code="shader_type spatial; render_mode unshaded,blend_mul,depth_draw_never; void fragment(){ float r=length(UV-0.5)*2.0; ALBEDO=vec3(mix(0.06,1.0,smoothstep(0.35,1.0,r))); }"; _hole.shader=s
	return _hole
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
	marks.append(hole(p+n*.004,n,.045,self))
	if marks.size()>60: marks.pop_front().queue_free()
func crack(p:Vector3,n:Vector3)->void:
	Sfx.play(self,"glass",p,-3); puff(p,Color(.9,.95,1),6); var m:=MeshInstance3D.new(); var x:=QuadMesh.new(); x.size=Vector2.ONE*randf_range(.24,.42); m.mesh=x; var k:=ShaderMaterial.new(); var s:=Shader.new(); k.shader=s; m.material_override=k; add_child(m); m.position=p+n*.012; m.look_at(p-n,Vector3.UP if absf(n.y)<.9 else Vector3.RIGHT); marks.append(m)
	s.code="shader_type spatial; render_mode unshaded,cull_disabled,depth_draw_never; uniform float a; float h(float x){ return fract(sin(x*91.7+a)*437.5); } void fragment(){ vec2 p=UV*2.0-1.0; float r=length(p),t=atan(p.y,p.x)/6.2832*13.0; float i=floor(t),f=fract(t); float ray=smoothstep(0.10,0.0,abs(f-0.3-0.4*h(i)+0.12*sin(r*9.0+i)))*step(r,0.45+0.55*h(i+5.0)); float ring=smoothstep(0.03,0.0,abs(r-0.28-0.10*h(i+9.0)))+smoothstep(0.02,0.0,abs(r-0.52-0.16*h(i+2.0)))*0.7; float hole=smoothstep(0.09,0.06,r); ALBEDO=mix(vec3(0.85,0.92,0.95),vec3(0.02),hole); ALPHA=clamp(max(hole,(ray+ring)*(1.0-r)*0.9),0.0,0.95); }"; k.set_shader_parameter("a",randf()*50.0)
func drop_mag(p:Vector3,kind:String)->void:
	var g:=Gun.new(kind); g.only_mag(); add_child(g); g.global_position=p; g.light(world.light(p)); var y:=world.floor_at(p)+.03
	var tw:=create_tween(); tw.tween_property(g,"position:y",y,sqrt(maxf(.02,p.y-y)/4.9)).set_ease(Tween.EASE_IN).set_trans(Tween.TRANS_QUAD); tw.tween_property(g,"rotation:z",PI/2,.08); tw.tween_interval(8); tw.tween_callback(g.queue_free)
