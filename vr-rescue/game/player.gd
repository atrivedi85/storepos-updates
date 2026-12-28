class_name Player extends XROrigin3D
# You: headset, two gloved hands, a pistol in the right one. Left stick walks, right stick turns.
var cam:XRCamera3D; var L:XRController3D; var R:XRController3D; var gun:Gun; var guns:={}; var rounds:={}; var both:=false; var black:=0.0; var base:=0.0; var beam:MeshInstance3D; var game; var world:World; var hl:MeshInstance3D; var hr:MeshInstance3D; var handmat:ShaderMaterial; var cuffmat:ShaderMaterial; var held:Gun; var heldr:Gun; var mag_on:=false; var info:Label3D; var vig:ShaderMaterial
var ammo:=15; var health:=5.0; var hurt_t:=9.0; var trig:=false; var grip:=false; var turned:=false; var low:=0.0; var low_on:=false; var red:=0.0; var xr:=false; var fired:=0; var hits:=0; var cool:=0.0; var recoil:=0.0; var walk:=Vector2.ZERO; var held_front:=false; var bot:=false; var tick:=0
func _init():
	cam=XRCamera3D.new(); cam.near=.05; cam.far=120; add_child(cam); cam.position=Vector3(0,1.65,0)
	L=XRController3D.new(); L.tracker="left_hand"; L.pose="aim"; add_child(L); R=XRController3D.new(); R.tracker="right_hand"; R.pose="aim"; add_child(R); L.position=Vector3(-.2,1.2,-.35); R.position=Vector3(.14,1.35,-.45)
	for k in ["pistol","rifle"]: guns[k]=Gun.new(k); R.add_child(guns[k]); guns[k].visible=k=="pistol"; rounds[k]=Gun.SPEC[k].size
	gun=guns.pistol; gun.position=Vector3(0,.025,.045)
	beam=MeshInstance3D.new(); var bm:=BoxMesh.new(); bm.size=Vector3(.003,.003,3); beam.mesh=bm; var bt:=StandardMaterial3D.new(); bt.shading_mode=0; bt.albedo_color=Color(.5,.9,1,.6); bt.transparency=1; beam.material_override=bt; beam.visible=false; R.add_child(beam)
	handmat=ShaderMaterial.new(); handmat.shader=Person.shader(false); handmat.set_shader_parameter("tex",load("res://people/Police_Male_02/body_color.png")); handmat.set_shader_parameter("nm",load("res://people/Police_Male_02/body_normal.png"))
	cuffmat=ShaderMaterial.new(); cuffmat.shader=Person.shader(false); cuffmat.set_shader_parameter("tex",load("res://tex/carpet.png")); cuffmat.set_shader_parameter("nm",Person.flat()); cuffmat.set_shader_parameter("tint",Vector3(.28,.22,.14))
	hr=_hand("R"); gun.add_child(hr); hr.transform=Transform3D(_hb(Vector3(0,-.25,-1),Vector3.UP),Vector3(0,-.050,.100)); hl=_hand("L"); L.add_child(hl); hl.transform=Transform3D(_hb(Vector3(.35,-.2,-1),Vector3(.2,1,0)),Vector3(0,-.02,.07))
	held=Gun.new(); held.only_mag(); L.add_child(held); heldr=Gun.new("rifle"); heldr.only_mag(); L.add_child(heldr); heldr.position=Vector3(.03,.05,.09); heldr.visible=false
	held.position=Vector3(.03,.05,-.01); held.visible=false
	info=Label3D.new(); info.pixel_size=.00030; info.font_size=48; info.outline_size=12; info.no_depth_test=false; info.position=Vector3(-.055,.055,.10); info.rotation_degrees=Vector3(-50,8,0); info.horizontal_alignment=HORIZONTAL_ALIGNMENT_LEFT; L.add_child(info)
	var q:=MeshInstance3D.new(); var m:=QuadMesh.new(); m.size=Vector2(1.2,1.2); q.mesh=m; q.position=Vector3(0,0,-.22); vig=ShaderMaterial.new(); var s:=Shader.new(); s.code="shader_type spatial; render_mode unshaded,depth_test_disabled,depth_draw_never; uniform float a; uniform float dark; void fragment(){ float r=length(UV-0.5)*2.0; ALBEDO=mix(vec3(0.45,0.0,0.0),vec3(0.0),dark); ALPHA=clamp(a*smoothstep(0.25,0.95,r)+dark,0.0,1.0); }"; vig.shader=s; vig.render_priority=50; q.material_override=vig; cam.add_child(q)
	L.button_pressed.connect(_lb); R.button_pressed.connect(_rb)
func _lb(n:String)->void:
	if n in ["ax_button","by_button"]: swap()
	elif n=="menu_button": game.pause()
func _rb(n:String)->void:
	if n in ["ax_button","by_button"]: eject()
	elif n=="primary_click": low_on=not low_on
func fresh(k:String)->void:
	for q in guns: rounds[q]=Gun.SPEC[q].size; guns[q].mag_in=true; guns[q].locked=false
	health=5; fired=0; hits=0; red=0; low_on=false; show_mag(false); use(k)
func use(k:String)->void:
	if gun!=guns[k]: rounds[gun.kind]=ammo
	gun=guns[k]; ammo=rounds[k]
	for q in guns: guns[q].visible=q==k
	hr.reparent(gun,false); hr.position=Vector3(0,-.050,.100) if k=="pistol" else Vector3(0,-.058,.085); show_mag(false)
func swap()->void: use("rifle" if gun.kind=="pistol" else "pistol"); Sfx.play(game,"mag",gun.global_position,-10,1.4); buzz(R,.4,.05)
func show_mag(on:bool)->void: mag_on=on; held.visible=on and gun.kind=="pistol"; heldr.visible=on and gun.kind=="rifle"
func _hb(f:Vector3,u:Vector3)->Basis: f=f.normalized(); u=(u-f*u.dot(f)).normalized(); return Basis(f,u,f.cross(u))
func _hand(s:String)->MeshInstance3D: var m:=MeshInstance3D.new(); m.mesh=load("res://parts/hand_%s.res"%s); m.material_override=handmat; var c:=MeshInstance3D.new(); var k:=CylinderMesh.new(); k.top_radius=.034; k.bottom_radius=.040; k.height=.09; c.mesh=k; c.rotation.z=-PI/2; c.position=Vector3(-.105,0,0); c.material_override=cuffmat; m.add_child(c); return m
func eject()->void:
	if gun.mag_in and game.state=="play": gun.mag_in=false; ammo=mini(ammo,1); Sfx.play(game,"mag",gun.global_position,-6); game.drop_mag(gun.global_position+gun.global_basis*Vector3(0,-.06,0),gun.kind)
func head()->Vector3: return cam.global_position
func buzz(c:XRController3D,a:float,t:float)->void: if xr: c.trigger_haptic_pulse("haptic",0,a,t,0)
func pull(first:=true)->void:
	if cool>0: return
	if game.state!="play":
		if first: game.trigger()
		return
	if ammo<=0:
		if first: Sfx.play(game,"click",gun.global_position,-4); buzz(R,.2,.03)
		return
	ammo-=1; fired+=1; cool=gun.spec().gap; gun.bang(ammo<=0); recoil=minf(1.4,recoil+(1.0 if gun.kind=="pistol" else .45)); buzz(R,1.0,.09 if gun.kind=="pistol" else .05)
	if both: buzz(L,.6,.05)
	Sfx.play(game,"shot" if gun.kind=="pistol" else "rifle",gun.muzzle(),0)
	if game.shoot(gun.muzzle(),-gun.global_basis.z,null): hits+=1
func hurt()->void: health-=1.0; hurt_t=0; red=1.0; buzz(L,.8,.15); Sfx.play(game,"hurt",head(),-3)
func free_at(p:Vector3)->bool:
	var s:=CylinderShape3D.new(); s.radius=.24; s.height=.8; var q:=PhysicsShapeQueryParameters3D.new(); q.shape=s; q.transform.origin=Vector3(p.x,world.floor_at(p)+.75,p.z); return get_world_3d().direct_space_state.intersect_shape(q,1).is_empty()
func _physics_process(dt:float)->void:
	if world==null: return
	var st:=L.get_vector2("primary") if xr else walk; var h:=head()
	base=move_toward(base,world.floor_at(h),dt*2.2)
	if st.length()>.15 and game.state!="pause":
		var f:=-cam.global_basis.z; f.y=0; f=f.normalized(); var rt:=Vector3(-f.z,0,f.x); var mv:=(f*st.y+rt*st.x)*dt*2.1
		for a in [Vector3(mv.x,0,0),Vector3(0,0,mv.z)]: if free_at(h+a) or not free_at(h): global_position+=a; h+=a
	var tr:=R.get_vector2("primary").x if xr else 0.0
	if absf(tr)>.6 and not turned: turned=true; var c:=head(); rotate_y(-signf(tr)*PI/6); global_position+=Vector3(c.x-head().x,0,c.z-head().z)
	elif absf(tr)<.3: turned=false
func _process(dt:float)->void:
	cool-=dt; hurt_t+=dt; recoil=move_toward(recoil,0,dt*7); red=move_toward(red,0,dt*1.6); low=move_toward(low,.62 if low_on else 0.0,dt*2.5); position.y=base-low
	var rf:=gun.kind=="rifle"; both=false
	gun.position=Vector3(0,.025+.010*recoil,.045+.03*recoil); gun.rotation=Vector3((.16 if not rf else .035)*recoil,0,0)
	if rf and xr and L.get_float("grip")>.4 and not mag_on:
		var fg:=gun.to_global(Vector3(0,-.03,-.20)); var lp:=hl.global_position
		if held_front or fg.distance_to(lp)<.17:
			held_front=true; both=true; var dir:=(lp+R.global_basis.y*.055-R.global_position).normalized()
			if dir.dot(-R.global_basis.z)>.35: gun.global_basis=Basis.looking_at(dir,R.global_basis.y)*Basis(Vector3.RIGHT,.022*recoil)
			else: held_front=false
	else: held_front=false
	RenderingServer.global_shader_parameter_set("torch_p",Vector4(gun.muzzle().x,gun.muzzle().y,gun.muzzle().z,{"street":2.4,"theater":.9}.get(world.nm if world else "",0.0))); RenderingServer.global_shader_parameter_set("torch_d",-gun.global_basis.z)
	beam.global_transform=Transform3D(gun.global_basis,gun.to_global(Vector3(0,.01,-1.7)))
	if hurt_t>5 and health<5 and game.state=="play": health=minf(5,health+dt*.35)
	vig.set_shader_parameter("a",clampf(red*.8+(.55 if health<2.0 and game.state=="play" else 0.0),0,.9)); vig.set_shader_parameter("dark",maxf(black,.30 if game.state=="lost" else 0.0))
	if xr:
		var t:=R.get_float("trigger")>.55
		if t and (not trig or gun.spec().auto): pull(not trig)
		trig=t
		var g:=L.get_float("grip")>.55; var belt:=head().y-L.global_position.y>.36 and Vector2(L.global_position.x-head().x,L.global_position.z-head().z).length()<.42
		if g and not grip and belt and not mag_on: show_mag(true); buzz(L,.4,.05); Sfx.play(game,"click",L.global_position,-8)
		if not g and mag_on: show_mag(false)
		grip=g
	if mag_on and not gun.mag_in:
		var hm:=held if gun.kind=="pistol" else heldr
		if hm.to_global(gun.spec().mag).distance_to(gun.to_global(gun.spec().mag))<.14: load_mag()
	tick+=1
	if tick%8==0 and world:
		var l:=world.light(gun.global_position); gun.light(l); held.light(l); heldr.light(l); handmat.set_shader_parameter("amb",l); cuffmat.set_shader_parameter("amb",l)
		info.visible=game.state in ["play","won","lost"]; info.text="%s\n%s\n%s"%["Ammo %d / %d"%[ammo,gun.spec().size] if gun.mag_in else "NO MAGAZINE","■".repeat(maxi(0,ceili(health)))+"□".repeat(5-clampi(ceili(health),0,5)),game.stage.status() if game.stage else ""]; info.modulate=Color(1,.45,.4) if ammo==0 or health<2 else Color(.85,1,.9)
func load_mag()->void: show_mag(false); gun.mag_in=true; ammo=gun.spec().size; gun.locked=false; buzz(R,.6,.06); buzz(L,.6,.06); Sfx.play(game,"mag",gun.global_position,-3)
