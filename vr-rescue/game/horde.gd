class_name Horde extends Stage
# Zombies: five waves on the night street.
const WHO:=["Male_Adult_03","Female_Adult_03","Male_Adult_12","Female_Adult_08","Male_Adult_20","Construction_Male_03"]
const FROM:=[[Vector3(-14.5,0,-12.1),Vector3(-8.4,0,-12.1)],[Vector3(14.5,0,-25),Vector3(8.4,0,-25)],[Vector3(-3,0,-40),Vector3(-3,0,-34)],[Vector3(2,0,-40),Vector3(1,0,-34)],[Vector3(8.6,0,-39),Vector3(8.4,0,-33)],[Vector3(-8.6,0,-38),Vector3(-8.4,0,-33)]]
const WAVES:=5
class Zed:
	var p:Person
	var on:=false
	var hp:=6
	var speed:=.9
	var walk:=""
	var way:=[]
	var bite:=0.0
	var down:=0.0
	var turn:=0.0
	var look:=0.0
	var groan:=0.0
var pool:=[]; var wave:=0; var left:=0; var gap:=3.0; var kills:=0; var nap:=0.0
func begin()->void:
	for i in 10:
		var z:=Zed.new(); z.p=Person.new(); z.p.zombie=true; add_child(z.p); var s:="f_" if WHO[i%6].contains("Female") else "m_"; z.p.setup(world,WHO[i%6],[s+"walk_drunk",s+"walk_bruised",s+"run_injured",s+"idle_neutral_01" if s=="m_" else "f_idle_nervous_01"]); z.p.visible=false; z.p.process_mode=Node.PROCESS_MODE_DISABLED; pool.append(z)
	next()
func next()->void: wave+=1; left=4+wave*3; gap=3.5; g.banner("WAVE %d"%wave)
func up()->int: return pool.filter(func(z): return z.on and not z.p.dead).size()
func status()->String: return "Wave %d of %d   Zombies %d"%[wave,WAVES,up()+left]
func result()->String: return "Zombies stopped  %d\nWave  %d of %d"%[kills,wave,WAVES]
func spawn()->void:
	var free:=pool.filter(func(z): return not z.on)
	if free.is_empty(): return
	var z:Zed=free.pick_random(); var f=FROM.pick_random(); var s:="m_" if z.p.male else "f_"; z.on=true; z.hp=6; z.down=0; z.bite=.5; z.groan=randf_range(0,4); var fast:=randf()<.08*wave-.08; z.walk=s+("run_injured" if fast else ["walk_drunk","walk_bruised"].pick_random()); z.speed=2.3 if fast else randf_range(.75,1.0)+wave*.05
	z.p.process_mode=Node.PROCESS_MODE_INHERIT; z.p.revive(); z.p.position=f[0]+Vector3(randf_range(-.8,.8),0,randf_range(-.8,.8)); z.p.position.y=world.floor_at(z.p.position); z.way=[f[1]]; z.p.play(z.walk,1.5 if fast else 1.0+wave*.04); z.p.rotation.y=atan2(f[1].x-f[0].x,f[1].z-f[0].z); left-=1
func tick(dt:float)->void:
	gap-=dt
	if left>0 and gap<=0 and up()<mini(8,3+wave): spawn(); gap=randf_range(.9,2.4)-wave*.12
	if left<=0 and up()==0:
		if wave>=WAVES: g.finish(true,"You held the street."); return
		next()
	for z in pool:
		if z.on and not z.p.dead and g.state=="play": walk(z,dt)
func after(dt:float)->void:
	if g.state=="lost" and g.endt<1.0:
		for z in pool: z.p.visible=false
	for z in pool:
		if z.on and z.p.dead:
			z.down+=dt
			if z.down>6: z.p.position.y-=dt*.35
			if z.down>8: z.on=false; z.p.visible=false; z.p.process_mode=Node.PROCESS_MODE_DISABLED
func walk(z:Zed,dt:float)->void:
	var p:=z.p; var goal:Vector3=z.way[0] if z.way.size()>0 else g.pl.head(); var d:=goal-p.position; d.y=0; z.groan-=dt; p.position.y=move_toward(p.position.y,world.floor_at(p.position),dt*.8)
	if z.groan<0: z.groan=randf_range(3,8); Sfx.play(g,"groan",p.position+Vector3(0,1.5,0),-6,randf_range(.8,1.25))
	if z.way.size()>0 and d.length()<.8: z.way.pop_front(); return
	if z.way.is_empty() and d.length()<1.05:
		p.play(z.walk,.25); p.rotation.y=lerp_angle(p.rotation.y,atan2(d.x,d.z),dt*4); z.bite-=dt; p.kick=maxf(0,1.0-z.bite*2.5) if z.bite<.4 else 0.0
		if z.bite<=0: z.bite=1.3; p.kick=0; Sfx.play(g,"groan",p.position+Vector3(0,1.5,0),0,1.5); g.pl.hurt()
		if g.pl.health<=0: g.finish(false,"The zombies got you.")
		return
	z.bite=maxf(z.bite,.45); z.look-=dt
	if z.look<=0: # feel for a clear way round cars and walls
		z.look=.25; z.turn=0.0; var o:=p.position+Vector3(0,.6,0); var n:=d.normalized()
		for a in [0.0,.6,-.6,1.2,-1.2,1.8,-1.8]:
			var v:=n.rotated(Vector3.UP,a if p.get_instance_id()%2 else -a)
			if g.ray(o,o+v*1.5).is_empty(): z.turn=a if p.get_instance_id()%2 else -a; break
	var v:=d.normalized().rotated(Vector3.UP,z.turn)
	for q in pool:
		if q!=z and q.on and not q.p.dead: var e:Vector3=p.position-q.p.position; e.y=0; if e.length()<.75 and e.length()>.01: v+=e.normalized()*(.75-e.length())*2.0
	v.y=0; v=v.normalized(); p.play(z.walk,p.ap.speed_scale); p.position+=v*z.speed*dt*(1.0 if p.kick<=0 else .25); p.rotation.y=lerp_angle(p.rotation.y,atan2(v.x,v.z),dt*4)
func trace(o:Vector3,d:Vector3,far:float)->Array:
	var b:=[far,null,""]
	for z in pool:
		if not z.on or z.p.dead: continue
		var h:Array=z.p.hit(o,d,b[0])
		if h[1]!="": b=[h[0],z,h[1]]
	return b
func struck(z,part:String,d:Vector3,_at:Vector3,dmg:int)->bool:
	z.hp-= 9 if part=="head" else dmg if part=="body" else 1; z.p.kick=.6
	if z.hp<=0: kills+=1; z.p.die(Vector3(d.x,.05,d.z)*(1.5 if part=="head" else 1.1)); Sfx.play(g,"groan",z.p.position+Vector3(0,1,0),-4,.7)
	return true
