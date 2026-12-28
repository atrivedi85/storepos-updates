class_name Raid extends Stage
# Hostage missions: the bank and the movie theater.
const DEF:={
bank={rob=[["Business_Male_02",Color(.62,.07,.06),Vector3(-2.2,0,-1.9),15,[Vector3(-4.2,0,-.9),Vector3(-6.6,0,-2.2)]],["Business_Male_03",Color(.80,.79,.74),Vector3(5.9,0,1.9),-100,[Vector3(5.9,0,.0),Vector3(6.6,0,3.6)]],
["Business_Male_04",Color(.08,.20,.55),Vector3(1.0,0,-4.6),10,[Vector3(-3.4,0,-4.4),Vector3(3.6,0,-4.4)]],["Business_Male_02",Color(.80,.62,.10),Vector3(-4.4,0,-7.7),20,[Vector3(-1.0,0,-7.6),Vector3(-4.6,0,-5.0)]],
["Business_Male_03",Color(.10,.38,.16),Vector3(4.2,0,-10.9),0,[Vector3(7.9,0,-10.6),Vector3(4.2,0,-12.6)]],["Business_Male_04",Color(.62,.07,.06),Vector3(-3.4,0,-12.4),-50,[Vector3(-3.0,0,-10.4)]]],
hos=[["Male_Adult_07",Vector3(-1.5,0,1.6),200,"floor"],["Female_Adult_05",Vector3(1.7,0,2.0),160,"floor"],["Female_Adult_01",Vector3(3.2,0,-.6),190,"floor"],["Male_Adult_14",Vector3(-6.9,0,.4),130,"floor"],["Business_Female_03",Vector3(-.6,0,-6.0),20,"floor"],["Business_Male_06",Vector3(5.7,0,-7.3),-40,"floor"],["Female_Adult_09",Vector3(7.9,0,-12.6),-60,"floor"],["Business_Female_03",Vector3(-8.3,0,-10.2),100,"floor"]],wall=-3.4},
theater={rob=[["Business_Male_02",Color(.62,.07,.06),Vector3(.4,0,-2.4),0,[Vector3(-2.2,0,-2.4),Vector3(2.2,0,-2.4)]],["Business_Male_04",Color(.80,.62,.10),Vector3(-6.4,0,1.4),70,[Vector3(-6.4,0,-1.6),Vector3(-3.0,0,.9)]],
["Business_Male_03",Color(.80,.79,.74),Vector3(1.6,0,-4.5),160,[Vector3(-2.4,0,-4.5),Vector3(5.6,0,-4.5)]],["Business_Male_02",Color(.08,.20,.55),Vector3(-7.0,0,-11.0),160,[Vector3(-7.0,0,-15.6),Vector3(-7.0,0,-8.0)]],["Business_Male_04",Color(.10,.38,.16),Vector3(7.0,0,-14.4),-170,[Vector3(7.0,0,-9.6),Vector3(7.0,0,-17.6)]],
["Business_Male_03",Color(.62,.07,.06),Vector3(-1.0,0,-21.4),0,[Vector3(3.6,0,-21.4),Vector3(-4.4,0,-21.4)]],["Business_Male_02",Color(.80,.79,.74),Vector3(3.2,0,-18.4),20,[Vector3(-3.4,0,-18.4),Vector3(6.6,0,-18.6)]]],
hos=[["Female_Adult_01",22,180,"seat"],["Male_Adult_14",25,180,"seat"],["Business_Female_03",46,180,"seat"],["Male_Adult_07",49,180,"seat"],["Female_Adult_05",79,180,"seat"],["Business_Male_06",83,180,"seat"],["Female_Adult_09",115,180,"seat"],["Male_Adult_14",139,180,"seat"],["Female_Adult_05",Vector3(3.4,0,1.9),200,"floor"]],wall=-3.2}}
class Rob:
	var p:Person
	var st:="guard"
	var wait:=0.0
	var burst:=0
	var home:Vector3
	var spots:=[]
	var goal:=Vector3.ZERO
	var hp:=2
	var lost:=0.0
	var scan:=0.0
var bad:=[]; var good:=[]; var saved:=0; var wall:=0.0
func begin()->void:
	var D:Dictionary=DEF[g.stage_name]; wall=D.wall
	for r in D.rob:
		var x:=Rob.new(); x.p=Person.new(); add_child(x.p); var at:Vector3=r[2]; at.y=world.floor_at(at); x.p.position=at; x.home=at; x.p.rotation.y=deg_to_rad(r[3]); x.spots=r[4]; x.p.setup(world,r[0],["m_idle_neutral_01","m_run_neutral_01","m_walk_neutral_01","m_idle_look_around_01"]); x.p.wear_mask(r[1]); x.p.hold(Gun.new()); bad.append(x)
	for h in D.hos:
		var p:=Person.new(); add_child(p); var s:="f_" if h[0].contains("Female") else "m_"; var first:String=s+"crouch_idle"
		if h[3]=="seat": var q=world.seats[h[1]]; p.position=Vector3(q[0],q[1],q[2]+.02); first="m_sit_chair_idle_nervous_01" if s=="m_" else ("f_sit_chair_idle_look_around" if h[1]%2==0 else "f_sit_chair_idle_neutral_01")
		else: p.position=h[1]
		p.rotation.y=deg_to_rad(h[2]); p.setup(world,h[0],[first,s+"idle_nervous_01",s+"run_neutral_01"]); good.append({p=p,path=[],wait=0.0,out=false,seat=h[3]=="seat"})
func alive()->int: return bad.filter(func(r): return not r.p.dead).size()
func total()->int: return good.size()+saved
func status()->String: return "Robbers %d   Hostages %d"%[alive(),total()]
func result()->String: return "Robbers stopped  %d of %d"%[bad.size()-alive(),bad.size()]
func trace(o:Vector3,d:Vector3,far:float)->Array:
	var b:=[far,null,""]
	for r in bad:
		if r.p.dead: continue
		var z:Array=r.p.hit(o,d,b[0])
		if z[1]!="": b=[z[0],r,z[1]]
	for h in good:
		var z:Array=h.p.hit(o,d,b[0])
		if z[1]!="": b=[z[0],h,z[1]]
	return b
func struck(x,part:String,d:Vector3,at:Vector3,dmg:int)->bool:
	if x is Dictionary: g.finish(false,"A hostage was hit."); return false
	x.hp-= dmg if part!="limb" else 1; alarm(at,20)
	if x.hp<=0:
		x.p.die(Vector3(d.x,.12,d.z)*1.7); g.drop_gun(x.p,d)
		if alive()==0: get_tree().create_timer(1.2).timeout.connect(func(): win())
	else: x.p.kick=1.5; x.wait+=.5
	return true
func noise(o:Vector3)->void: alarm(o,17)
func alarm(at:Vector3,dist:float)->void:
	for r in bad:
		var k:=1.0 if (at.z>wall)==(r.p.position.z>wall) else .55
		if r.st=="guard" and r.p.position.distance_to(at)<dist*k: r.st="fight"; r.wait=randf_range(.9,1.8)
func sees(r:Rob)->bool: var a:=r.p.bone("Head").origin+Vector3(0,.08,0); return a.distance_to(g.pl.head())<21 and (g.ray(a,g.pl.head()).is_empty() or g.ray(a,g.pl.head()-Vector3(0,.3,0)).is_empty())
func tick(dt:float)->void:
	for r in bad:
		if not r.p.dead and g.state=="play": think(r,dt)
func after(dt:float)->void:
	if g.state=="lost":
		for r in bad: r.p.aim_want=0.0
	for h in good.duplicate(): escape(h,dt)
func ground(p:Person,dt:float)->void: p.position.y=move_toward(p.position.y,world.floor_at(p.position),dt*2.2)
func think(r:Rob,dt:float)->void:
	var p:=r.p; var head:Vector3=g.pl.head(); var to:=head-p.position; to.y=0; r.scan-=dt; ground(p,dt)
	if r.st=="guard":
		p.aim_want=0.0; p.play("m_idle_neutral_01"); var f:=p.global_basis.z
		if r.scan<=0:
			r.scan=.2
			if to.length()<13 and f.dot(to.normalized())>.1 and sees(r): r.st="fight"; r.wait=randf_range(1.0,1.7); alarm(p.position,6)
		return
	if r.st=="run":
		var d:=r.goal-p.position; d.y=0; p.aim_want=0.0; p.play("m_run_neutral_01",1.0)
		if d.length()<.15: r.st="fight"; r.wait=randf_range(.5,1.0); return
		p.position+=d.normalized()*minf(d.length(),3.3*dt); p.rotation.y=lerp_angle(p.rotation.y,atan2(d.x,d.z),dt*9); return
	p.play("m_idle_neutral_01"); p.aim_want=1.0; p.aim_at=p.aim_at.lerp(head-Vector3(0,.22,0),clampf(dt*5,0,1)) if p.aim_at!=Vector3.ZERO else head; p.rotation.y=lerp_angle(p.rotation.y,atan2(to.x,to.z)+.18,dt*5); r.wait-=dt
	if r.scan<=0: r.scan=.15; r.lost=0.0 if sees(r) else r.lost+.15
	if r.wait>0 or p.aim<.95: return
	if r.lost>0:
		if r.lost>5: r.lost=.01; move(r)
		return
	var o:Vector3=p.gun.muzzle(); var sp=.028+.10/(1.0+g.t*.03); var v:Vector3=(head-Vector3(0,.25,0)-o).normalized(); v=(v+Vector3(randfn(0,sp),randfn(0,sp),randfn(0,sp))).normalized()
	p.gun.bang(); p.kick=1.0; Sfx.play(g,"far",o,-3,.95); g.shoot(o,v,r); r.burst+=1; r.wait=randf_range(.28,.5)
	if r.burst>=3:
		r.burst=0; r.wait=randf_range(1.1,2.2)
		if randf()<.45: move(r)
func move(r:Rob)->void:
	var l:=[]
	for q in r.spots+[r.home]:
		var s:Vector3=q; s.y=world.floor_at(s)
		if s.distance_to(r.p.position)>.5 and g.ray(r.p.position+Vector3(0,.95,0),s+Vector3(0,.95,0)).is_empty(): l.append(s)
	if l.size()>0: r.goal=l.pick_random(); r.st="run"
func win()->void:
	if g.state!="play": return
	g.finish(true,"All %d hostages are safe."%good.size()); var i:=0
	for h in good:
		i+=1; h.wait=1.0+i*.5; var p:Vector3=h.p.position; h.path=[]; var sg:=1.0 if p.x>0 else -1.0
		if g.stage_name=="bank":
			if p.z<-9: h.path+=[Vector3(5,0,-10.2),Vector3(5,0,-8.2)] if p.x>1.7 else [Vector3(-4.65,0,-10),Vector3(-4.65,0,-8)]
			if p.z<-3.4: sg=1.0 if p.x>-3 else -1.0; h.path+=[Vector3((5.0 if p.x>1.7 else -4.65) if p.z<-9 else p.x,0,-4.4),Vector3(8.3*sg,0,-4.4),Vector3(8.3*sg,0,-2.2),Vector3(3.4*sg,0,1.6),Vector3(2.4*sg,0,4.6)]
		else:
			if h.seat: h.path+=[Vector3(p.x,0,p.z-.46),Vector3(6.7*sg,0,p.z-.46),Vector3(6.4*sg,0,-4.6),Vector3(5.8*sg,0,-3.9),Vector3(5.8*sg,0,-2.0)]
			h.path+=[Vector3(3.6*sg,0,3.4)]
		h.path+=[Vector3(0,0,5.2),Vector3(0,0,8),Vector3(randf_range(-6,6),0,9.8)]
func escape(h:Dictionary,dt:float)->void:
	if h.path.is_empty(): return
	h.wait-=dt
	if h.wait>0: return
	var p:Person=h.p; var s:="m_" if p.male else "f_"
	if not h.out: h.out=true; h.wait=.7; p.play(s+"idle_nervous_01"); return
	var d:Vector3=h.path[0]-p.position; d.y=0; p.play(s+"run_neutral_01"); ground(p,dt)
	if d.length()<.2:
		h.path.pop_front()
		if h.path.is_empty(): good.erase(h); p.queue_free(); saved+=1
		return
	p.position+=d.normalized()*minf(d.length(),3.0*dt); p.rotation.y=lerp_angle(p.rotation.y,atan2(d.x,d.z),dt*8)
