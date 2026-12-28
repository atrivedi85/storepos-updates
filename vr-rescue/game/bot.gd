extends Node
# A robot player for tests: walks the bank, aims at robbers it can see, reloads. BOT=1 plays, STAGE=name, BOT=hub tries the menu, BOT=idle stands still in the lobby, BOT=bad shoots a hostage.
var g; var pl:Player; var i:=0; var react:=0.0; var tgt=null; var T:=0.0; var shots:=0; var last:=""; var pic:=3.0; var done:=false; var start:=0.0
const WAY=[Vector3(0,0,7),Vector3(0,0,4.9),Vector3(-3.4,0,3.4),Vector3(-3.4,0,-1.7),Vector3(-6.8,0,-1.7),Vector3(-8.3,0,-2.6),Vector3(-8.3,0,-4.4),Vector3(-4.65,0,-4.4),Vector3(-4.65,0,-8.2),Vector3(-4.65,0,-9.9),Vector3(-4.65,0,-8.2),Vector3(-4.65,0,-4.4),Vector3(5.2,0,-4.4),Vector3(5.2,0,-10.0)]
func _ready(): g=get_parent(); pl=g.pl; pl.bot=true; RenderingServer.render_loop_enabled=false; Engine.max_fps=0; print(">> bot ",OS.get_environment("BOT"))
func shot(n:String)->void: shots+=1; RenderingServer.render_loop_enabled=true; for k in 3: await get_tree().process_frame
func snap(n:String)->void:
	RenderingServer.render_loop_enabled=true
	for k in 3: await get_tree().process_frame
	get_viewport().get_texture().get_image().save_jpg("/tmp/tv/g_%s.jpg"%n,.92); RenderingServer.render_loop_enabled=false
func look(p:Vector3)->void:
	var h=pl.cam.position; var q=pl.to_local(p)-h; pl.cam.basis=Basis.looking_at(q.normalized(),Vector3.UP); var rp=h+pl.cam.basis*Vector3(.05,-.10,-.42); pl.R.position=rp; pl.gun.rotation.x=0
	for k in 3: var o=pl.gun.muzzle(); pl.R.look_at(p-(o-pl.R.global_position),Vector3.UP)
	pl.L.position=rp+pl.cam.basis*Vector3(-.16,-.10,.02); pl.L.basis=pl.cam.basis
const WAYS={theater=[Vector3(0,0,7),Vector3(0,0,4.9),Vector3(-3.0,0,3.4),Vector3(-5.8,0,-1.6),Vector3(-5.8,0,-4.4),Vector3(-7,0,-5.4),Vector3(-7,0,-17.6),Vector3(-6,0,-18.9),Vector3(6,0,-18.9),Vector3(7,0,-17),Vector3(7,0,-6),Vector3(5.8,0,-4.4),Vector3(5.8,0,-1.6)]}
var step:=0
func reload()->void:
	if pl.ammo==0: pl.eject(); pl.load_mag()
func over()->void:
	done=true; pl.walk=Vector2.ZERO; await get_tree().create_timer(2.0).timeout; look(g.board.global_position-Vector3(0,.35,0)); await snap(g.stage_name+"_end")
	if g.stage is Raid: await get_tree().create_timer(22.0).timeout; print(">> hostages still inside: ",g.stage.good.map(func(q): return [q.p.position.snapped(Vector3.ONE*.1),q.path.size()]))
	for c in g.cards: if c.id=="again": look(c.n.global_position)
	pl.pull(); await get_tree().create_timer(.5).timeout; print(">> after again: ",g.state," ",g.stage_name," children ",g.get_child_count()); get_tree().quit()
func _process(dt:float)->void:
	if done or g.busy: return
	T+=dt; var mode:=OS.get_environment("BOT")
	if T<.3: look(pl.head()+Vector3(0,-.1,-5)); return
	if mode=="hub":
		done=true; look(g.cards[1].n.global_position); await snap("hub"); pl.pull(); await get_tree().create_timer(1.0).timeout; print(">> hub -> ",g.stage_name," ",g.state); await snap("hub2"); g.menu(); await get_tree().create_timer(1.0).timeout; print(">> back ",g.state," ",g.stage_name," ",g.cards.size()); get_tree().quit(); return
	if g.state!=last: last=g.state; print(">> %s %s at %.1f s: %s, health %.1f, shots %d, hits %d"%[g.stage_name,g.state,g.t,g.stage.status() if g.stage else "",pl.health,pl.fired,pl.hits])
	if g.state=="ready":
		if start==0: start=T; look(g.board.global_position); await snap(g.stage_name+"_ready"); pl.pull()
		return
	if g.state!="play": over(); return
	if g.t>float(OS.get_environment("MAXT") if OS.has_environment("MAXT") else "200"): print(">> out of time at ",pl.head()," ",g.stage.status()); await snap(g.stage_name+"_late"); done=true; get_tree().quit(); return
	reload(); var h=pl.head()
	if g.stage_name=="range" and mode!="pose":
		react+=dt; if react<.5: return
		react=0; step+=1; var n:int=g.stage.tg.size()
		if step<=n: var x=g.stage.tg[step-1]; look(x.n.global_position+(Vector3(0,.2,0) if x.kind=="steel" else Vector3(0,-.05,0))); pl.pull(); print(">> target ",step," ",x.kind," ",g.stage.status())
		if step==n+1: pl.swap(); look(g.stage.tg[0].n.global_position); snap("range_a")
		if step>n+1 and step<n+30: look(g.stage.tg[0].n.global_position+Vector3(randfn(0,.08),randfn(-.05,.1),0)); pl.pull(); react=.35
		if step==n+31: snap("range_b"); print(">> ",g.stage.status())
		if step==n+33: look(g.stage.btn[1][0].global_position); pl.pull(); print(">> timer ",g.stage.timed," ",g.stage.status())
		if step==n+36: snap("range_c")
		if step>n+38: done=true; get_tree().quit()
		return
	if mode=="bad" and T>1.0 and h.z>4.6: pl.global_position.z-=5.6
	if mode=="bad": look(g.stage.good[-1 if g.stage_name=="theater" else 0].p.bone("Spine1").origin); pl.walk=Vector2(0,1) if h.z>4.5 else Vector2.ZERO; if h.z<4.6: pl.pull()
	if mode=="bad": return
	if mode=="pose": # POSE="x z lookx looky lookz wait"
		var a:=OS.get_environment("POSE").split_floats(" "); pl.health=5; pl.red=0; react+=dt
		if react<.5: pl.global_position+=Vector3(a[0]-h.x,0,a[1]-h.z); pl.base=g.world.floor_at(Vector3(a[0],0,a[1]))
		look(Vector3(a[2],a[3],a[4])); if react>a[5]: done=true; await snap(OS.get_environment("PIC")); get_tree().quit()
		return
	if mode=="idle":
		look(h+Vector3(0,-.1,-5)); react+=dt
		if react>12 and pic>0: react=0; pic-=1; snap(g.stage_name+"_idle%d"%int(pic))
		return
	var see=null; var bd:=99.0; var foes:Array=g.stage.pool.filter(func(z): return z.on) if g.stage is Horde else g.stage.bad
	for r in foes:
		if r.p.dead: continue
		for q in [r.p.bone("Spine2").origin,r.p.bone("Head").origin+Vector3(0,.08,0)]: if g.ray(h,q).is_empty() and h.distance_to(q)<bd: bd=h.distance_to(q); see=[r,q]
	if OS.has_environment("NEAR") and see and bd>float(OS.get_environment("NEAR")) and pic>0: look(see[1]); pl.walk=Vector2.ZERO; return
	if see:
		react+=dt; look(see[1]+Vector3(randfn(0,.05),randfn(0,.05),0)); pl.walk=Vector2.ZERO
		if react>.55 and pl.cool<-.15: var n0=pl.hits; pl.pull(); if pl.hits==n0 and OS.has_environment("MISS"): var z=g.ray(pl.gun.muzzle(),see[1]); print(">> miss from ",h," at ",see[1]," wall ",z.position if z else "none"," ",g.stage.trace(pl.gun.muzzle(),(see[1]-pl.gun.muzzle()).normalized(),60.0)[2])
		if pic>0 and react>.4 and bd<9: pic-=1; react-=.6; snap("%s_fight%d"%[g.stage_name,int(pic)])
		return
	react=0
	if g.stage is Horde: look(h+Vector3(0,-.1,-5)); return
	var way:Array=WAYS.get(g.stage_name,WAY); var w:Vector3=way[i%way.size()]; var d=w-h; d.y=0; if d.length()<.3: i+=1
	look(Vector3(w.x,h.y-.1,w.z) if d.length()>.5 else h-pl.cam.global_basis.z); pl.walk=Vector2(0,1)
