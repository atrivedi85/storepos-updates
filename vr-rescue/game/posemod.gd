class_name PoseMod extends SkeletonModifier3D
# After the recorded movement: turn the upper body to the target, put both hands on the gun; or, when hit, let the body fall.
var p:Person; var falling:=false; var rest:=0.0; var J:=[]; var Pv:=[]; var L:=[]; var init:=[]; var ids:={}; var sp0:=Basis()
const JN=["Pelvis","Spine1","Neck","Head","L UpperArm","L Forearm","L Hand","R UpperArm","R Forearm","R Hand","L Thigh","L Calf","L Foot","R Thigh","R Calf","R Foot"]
const LK=[[0,1],[1,2],[2,3],[2,4],[2,7],[4,7],[1,4],[1,7],[4,5],[5,6],[7,8],[8,9],[0,10],[0,13],[10,13],[1,10],[1,13],[10,11],[11,12],[13,14],[14,15],[0,2],[3,4],[3,7]]
func id(n:String)->int:
	if not ids.has(n): ids[n]=get_skeleton().find_bone("Bip01 "+n)
	return ids[n]
func gp(n:String)->Transform3D: return get_skeleton().get_bone_global_pose(id(n))
func setg(n:String,t:Transform3D)->void: get_skeleton().set_bone_global_pose(id(n),t)
func turn(n:String,from:Vector3,to:Vector3,w:=1.0)->void:
	if from.length()<1e-4 or to.length()<1e-4: return
	var q:=Quaternion(from.normalized(),to.normalized()); if w<1.0: q=Quaternion.IDENTITY.slerp(q,w)
	var g:=gp(n); setg(n,Transform3D(Basis(q)*g.basis,g.origin))
func arm(s:String,to:Vector3,pole:Vector3,w:float)->void:
	var a:=gp(s+" UpperArm").origin; var b:=gp(s+" Forearm").origin; var c:=gp(s+" Hand").origin; to=c.lerp(to,w); var l1:=a.distance_to(b); var l2:=b.distance_to(c); var d:=to-a; var dl:=clampf(d.length(),.05,(l1+l2)*.995); d=d.normalized()
	var ca:=clampf((l1*l1+dl*dl-l2*l2)/(2*l1*dl),-1,1); var pl:=(pole-d*pole.dot(d)).normalized(); var e:=a+d*l1*ca+pl*l1*sqrt(1-ca*ca)
	turn(s+" UpperArm",b-a,e-a,1.0); b=gp(s+" Forearm").origin; c=gp(s+" Hand").origin; turn(s+" Forearm",c-b,a+d*dl-b,1.0)
func hand(s:String,fwd:Vector3,up:Vector3,w:float,curl:float)->void:
	var sk:=get_skeleton(); var r:=sk.get_bone_global_rest(id(s+" Hand")); var f:=(sk.get_bone_global_rest(id(s+" Finger2")).origin-r.origin).normalized(); var t:=sk.get_bone_global_rest(id(s+" Finger0")).origin-r.origin; t=(t-f*t.dot(f)).normalized()
	up=(up-fwd*up.dot(fwd)).normalized(); var A:=Basis(f,t,f.cross(t)); var B:=Basis(fwd,up,fwd.cross(up)); var g:=gp(s+" Hand"); var want:=B*A.inverse()*r.basis; setg(s+" Hand",Transform3D(Basis(g.basis.get_rotation_quaternion().slerp(want.get_rotation_quaternion(),w)),g.origin))
	# close the fingers round the grip: turn each joint about the thumb direction
	var ax:=gp(s+" Hand").basis*(r.basis.inverse()*t); var sg:= 1.0 if s=="R" else -1.0
	for i in [1,2,3,4]:
		for k in ["","1","2"]: var n:=s+" Finger%d%s"%[i,k]; var q:=gp(n); setg(n,Transform3D(Basis(ax.normalized(),sg*curl*w*(.35 if i==1 and s=="R" else 1.0))*q.basis,q.origin))
func start(push:Vector3)->void:
	var sk:=get_skeleton(); J=[];L=[];Pv=[];init=[]
	for n in JN: var x:=sk.get_bone_global_pose(id(n)); J.append(x.origin); init.append(x)
	push=sk.global_transform.basis.inverse()*push
	for i in J.size(): Pv.append(J[i]-push*(.018+.012*J[i].y)*(1.0 if i in [1,2,3,4,7] else .45)-Vector3(randf()-.5,0,randf()-.5)*.012)
	for k in LK: L.append(J[k[0]].distance_to(J[k[1]]))
	sp0=sk.get_bone_global_pose(id("Spine2")).basis; falling=true
func step(dt:float)->void:
	var R:=[.13,.13,.09,.11,.07,.05,.05,.07,.05,.05,.1,.07,.05,.1,.07,.05]
	for i in J.size(): var v:Vector3=(J[i]-Pv[i])*.985; Pv[i]=J[i]; J[i]+=v+Vector3(0,-9.8*dt*dt,0)
	var fl:=[]; var gt:=get_skeleton().global_transform; for q in J: fl.append(p.world.floor_at(gt*q)-gt.origin.y)
	for it in 8:
		for k in LK.size():
			var a:int=LK[k][0]; var b:int=LK[k][1]; var d:Vector3=J[b]-J[a]; var l:=d.length(); var c:Vector3=d*(.5*(l-L[k])/maxf(l,1e-4)); J[a]+=c; J[b]-=c
		# knees do not fold through each other or through the floor
		for i in J.size():
			if J[i].y<R[i]+fl[i]: J[i].y=R[i]+fl[i]; Pv[i]=Vector3(lerpf(Pv[i].x,J[i].x,.25),J[i].y,lerpf(Pv[i].z,J[i].z,.25))
		for q in [[4,7],[5,8],[11,14],[12,15],[6,0],[9,0]]:
			var d2:Vector3=J[q[1]]-J[q[0]]; var l2:=d2.length(); if l2<.17: var c2:=d2.normalized()*(.17-l2)*.5; J[q[0]]-=c2; J[q[1]]+=c2
func _process_modification_with_delta(dt:float)->void:
	if p==null: return
	if falling: _fall(dt); return
	if p.zombie: _undead(); return
	if p.gun==null: return
	var w:=smoothstep(0,1,p.aim); var sk:=get_skeleton(); var inv:=sk.global_transform.affine_inverse(); var t:=inv*p.aim_at; var ch:=gp("Neck").origin; var dir:=(t-ch).normalized()
	if w>0: # lean into the shot and keep the head on the target
		for n in ["Spine","Spine1","Spine2"]: var g:=gp(n); setg(n,Transform3D(Basis(Vector3.UP,clampf(atan2(dir.x,dir.z),-1.1,1.1)*w*.3)*Basis(Vector3.RIGHT,(.05-dir.y*.25)*w)*g.basis,g.origin))
		var h:=gp("Head"); var r0:=sk.get_bone_global_rest(id("Head")).basis; setg("Head",Transform3D(Basis(h.basis.get_rotation_quaternion().slerp((Basis.looking_at(-dir,Vector3.UP)*r0).get_rotation_quaternion(),w*.8)),h.origin))
	ch=gp("Neck").origin; var side:=Vector3.UP.cross(dir).normalized()
	var ready:=Transform3D(Basis.looking_at(Vector3(.25,-.75,.6).normalized(),Vector3.UP),ch+Vector3(-.10,-.36,.26))
	var aimed:=Transform3D(Basis.looking_at((dir+Vector3(0,.09*p.kick,0)).normalized(),Vector3.UP),ch+dir*(.50-.05*p.kick)+Vector3(0,.075,0)-side*.03)
	var G:=ready.interpolate_with(aimed,w); p.gun.transform=G; var f:=-G.basis.z; var u:=G.basis.y
	arm("R",G*Vector3(0,-.055,.105),Vector3(-.75,-1,-.1),1); arm("L",G*Vector3(.03,-.075,.085),Vector3(.75,-1,-.1),1)
	hand("R",(f-u*.25).normalized(),u,1,.55); hand("L",(f*.75-G.basis.x*.55-u*.3).normalized(),(u+f*.2).normalized(),1,.6)
func _fall(dt:float)->void:
	if rest<2.5: rest+=dt; var n:=clampi(roundi(dt*90),1,4); for i in n: step(1.0/90)
	var sk:=get_skeleton(); var o:=J; var I:=init
	# whole trunk: a frame from hips and neck, before and after
	var fr:=func(a,b,c,d): var y:Vector3=(b-a).normalized(); var x:Vector3=(c-d); x=(x-y*x.dot(y)).normalized(); return Basis(x,y,x.cross(y))
	var A:Basis=fr.call(I[0].origin,I[2].origin,I[10].origin,I[13].origin); var B:Basis=fr.call(o[0],o[2],o[10],o[13]); var Rt:=B*A.inverse()
	sk.set_bone_global_pose(id("Pelvis"),Transform3D(Rt*I[0].basis,o[0]))
	var A2:Basis=fr.call(I[1].origin,I[2].origin,I[4].origin,I[7].origin); var B2:Basis=fr.call(o[1],o[2],o[4],o[7]); var g:=gp("Spine2"); setg("Spine2",Transform3D(B2*A2.inverse()*sp0,g.origin))
	turn("Neck",gp("Head").origin-gp("Neck").origin,o[3]-o[2])
	for q in [["L UpperArm","L Forearm",4,5],["L Forearm","L Hand",5,6],["R UpperArm","R Forearm",7,8],["R Forearm","R Hand",8,9],["L Thigh","L Calf",10,11],["L Calf","L Foot",11,12],["R Thigh","R Calf",13,14],["R Calf","R Foot",14,15]]: turn(q[0],gp(q[1]).origin-gp(q[0]).origin,o[q[3]]-o[q[2]])
func _undead()->void:
	var t:=Time.get_ticks_msec()*.001+p.get_instance_id()%97; var g:=gp("Neck"); setg("Neck",Transform3D(Basis(Vector3.FORWARD,.30*sin(p.get_instance_id()%7)+.08*sin(t*1.7))*Basis(Vector3.RIGHT,.18)*g.basis,g.origin))
	var ch:=gp("Neck").origin; var w:=p.reach; var up:=.30*p.kick
	arm("L",ch+Vector3(.17+.03*sin(t*1.3),-.12+.05*sin(t*1.9)+up,.52),Vector3(.8,-1,0),w); arm("R",ch+Vector3(-.17+.03*sin(t*1.1),-.20+.05*sin(t*2.3)+up,.47),Vector3(-.8,-1,0),w)
	hand("L",Vector3(-.1,-.45,.9).normalized(),Vector3(-1,.2,0),w,.35); hand("R",Vector3(.1,-.5,.9).normalized(),Vector3(1,.2,0),w,.35)
