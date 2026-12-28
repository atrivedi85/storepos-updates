extends Node
# A robot player for tests: walks the bank, aims at robbers it can see, reloads. BOT=1 plays, BOT=idle stands still in the lobby, BOT=bad shoots a hostage.
var g; var pl:Player; var i:=0; var react:=0.0; var tgt=null; var T:=0.0; var shots:=0; var last:=""; var pic:=3.0; var done:=false; var start:=0.0
const WAY=[Vector3(0,0,7),Vector3(0,0,4.9),Vector3(-3.4,0,3.4),Vector3(-3.4,0,-1.7),Vector3(-6.8,0,-1.7),Vector3(-8.3,0,-2.6),Vector3(-8.3,0,-4.4),Vector3(-4.65,0,-4.4),Vector3(-4.65,0,-8.2),Vector3(-4.65,0,-9.9),Vector3(-4.65,0,-8.2),Vector3(-4.65,0,-4.4),Vector3(5.2,0,-4.4),Vector3(5.2,0,-10.0)]
func _ready(): g=get_parent(); pl=g.pl; pl.bot=true; RenderingServer.render_loop_enabled=false; Engine.max_fps=0; print(">> bot ",OS.get_environment("BOT"))
func shot(n:String)->void: shots+=1; RenderingServer.render_loop_enabled=true; for k in 3: await get_tree().process_frame
func snap(n:String)->void:
	RenderingServer.render_loop_enabled=true
	for k in 3: await get_tree().process_frame
	get_viewport().get_texture().get_image().save_jpg("/tmp/tv/g_%s.jpg"%n,.92); RenderingServer.render_loop_enabled=false
func look(p:Vector3)->void:
	var h:=pl.cam.position; var q:=pl.to_local(p)-h; pl.cam.basis=Basis.looking_at(q.normalized(),Vector3.UP); var rp:=h+pl.cam.basis*Vector3(.05,-.10,-.42); pl.R.position=rp; pl.gun.rotation.x=0
	for k in 3: var o:=pl.gun.muzzle(); pl.R.look_at(p-(o-pl.R.global_position),Vector3.UP)
	pl.L.position=rp+pl.cam.basis*Vector3(-.16,-.10,.02); pl.L.basis=pl.cam.basis
func _process(dt:float)->void:
	if done: return
	T+=dt; var mode:=OS.get_environment("BOT")
	if T<.3: look(Vector3(0,1.7,6)); return
	if g.state=="menu":
		if start==0: start=T; await snap("menu"); pl.pull(); print(">> started ",g.state)
		return
	if g.state!=last: last=g.state; print(">> %s at %.1f s: robbers left %d, hostages %d, health %.1f, shots %d, hits %d"%[g.state,g.t,g.alive(),g.safe(),pl.health,pl.fired,pl.hits])
	if g.state!="play":
		done=true; pl.walk=Vector2.ZERO; await get_tree().create_timer(.3).timeout; look(g.board.global_position); await snap("end"); await get_tree().create_timer(14.0).timeout; print(">> hostages still inside: ",g.good.size()," ",g.good.map(func(q): return [q.p.position.snapped(Vector3.ONE*.1),q.path.size(),snappedf(q.wait,.1),q.out]) if g.good.size()>0 else ""); get_tree().quit(); return
	if g.t>150: print(">> ran out of time at ",pl.head()," robbers left ",g.alive()); done=true; get_tree().quit(); return
	if mode=="bad": look(g.good[0].p.bone("Spine1").origin); pl.walk=Vector2(0,1) if pl.head().z>4.5 else Vector2.ZERO; if pl.head().z<4.6: pl.pull()
	if mode=="bad": return
	var w:Vector3=WAY[mini(i,WAY.size()-1)]; var h:=pl.head(); var d:=w-h; d.y=0; if d.length()<.3: i+=1
	if mode=="idle" and i>2: look(Vector3(0,1.4,-3)); pl.walk=Vector2.ZERO; return
	var see=null; var bd:=99.0
	for r in g.bad:
		if r.p.dead: continue
		var c:Vector3=r.p.bone("Spine2").origin; for q in [c,r.p.bone("Head").origin+Vector3(0,.08,0)]: if g.ray(h,q).is_empty() and h.distance_to(q)<bd: bd=h.distance_to(q); see=[r,q]
	if see:
		react+=dt; look(see[1]); pl.walk=Vector2.ZERO
		if react>.55 and pl.cool<-.15: pl.pull()
		if pic>0 and react>.4 and pl.head().z<4.9: pic-=1; react-=.6; snap("fight%d"%int(pic))
	else: react=0; look(w+Vector3(0,1.5,0) if d.length()>.5 else h-pl.cam.global_basis.z); pl.walk=Vector2(0,1)
	if pl.ammo==0:
		pl.eject(); pl.load_mag()
