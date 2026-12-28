extends SceneTree
# The player's gloved hands: cut from the police model, fingers closed as if holding a grip. Hand space: +X fingers, +Y thumb side.
func _initialize():
	DirAccess.make_dir_absolute("res://parts"); var n:Node=load("res://people/Police_Male_02/m.fbx").instantiate(); root.add_child(n); var mi:MeshInstance3D=n.find_children("*","MeshInstance3D",true,false)[0]; var sk:Skeleton3D=n.find_children("*","Skeleton3D",true,false)[0]
	for s:String in ["L","R"]:
		var pre:="Bip01 "+s+" "; var hb:=sk.find_bone(pre+"Hand"); var r:=sk.get_bone_global_rest(hb); var f:=(sk.get_bone_global_rest(sk.find_bone(pre+"Finger2")).origin-r.origin).normalized(); var t:=sk.get_bone_global_rest(sk.find_bone(pre+"Finger0")).origin-r.origin; t=(t-f*t.dot(f)).normalized(); var F:=Transform3D(Basis(f,t,f.cross(t)),r.origin).affine_inverse()
		for i in [1,2,3,4]: for k:String in ["","1","2"]:
			var b:=sk.find_bone(pre+"Finger%d%s"%[i,k]); var g:=sk.get_bone_global_pose(b); var c:=(.28 if i==1 and s=="R" else .86)*(1.15 if k=="1" else .9); sk.set_bone_global_pose(b,Transform3D(Basis(t,c*(1.0 if s=="R" else -1.0))*g.basis,g.origin))
		var tb:=sk.find_bone(pre+"Finger01"); var tg:=sk.get_bone_global_pose(tb); sk.set_bone_global_pose(tb,Transform3D(Basis(t,.25*(1.0 if s=="R" else -1.0))*tg.basis,tg.origin))
		var M:=[]; var ok:=[]
		for i in mi.skin.get_bind_count():
			var b:=mi.skin.get_bind_bone(i); if b<0: b=sk.find_bone(mi.skin.get_bind_name(i))
			M.append(sk.get_bone_global_pose(b)*mi.skin.get_bind_pose(i)); var nn:=sk.get_bone_name(b); ok.append(1.0 if nn.begins_with(pre+"Hand") or nn.begins_with(pre+"Finger") else .55 if nn==pre+"Forearm" else 0.0)
		var a:=mi.mesh.surface_get_arrays(0); var V:PackedVector3Array=a[0]; var N:PackedVector3Array=a[1]; var T:PackedFloat32Array=a[2]; var U:PackedVector2Array=a[4]; var B:PackedInt32Array=a[Mesh.ARRAY_BONES]; var W:PackedFloat32Array=a[Mesh.ARRAY_WEIGHTS]; var X:PackedInt32Array=a[Mesh.ARRAY_INDEX]; var nb:=B.size()/V.size(); var vis:=PackedFloat32Array()
		for i in V.size():
			var p:=Vector3.ZERO; var q:=Vector3.ZERO; var tt:=Vector3.ZERO; var w:=0.0
			for k in nb: var j:=B[i*nb+k]; var ww:=W[i*nb+k]; if ww>0: p+=M[j]*V[i]*ww; q+=M[j].basis*N[i]*ww; tt+=M[j].basis*Vector3(T[i*4],T[i*4+1],T[i*4+2])*ww; w+=ww*ok[j]
			V[i]=F*p; N[i]=(F.basis*q).normalized(); tt=(F.basis*tt).normalized(); T[i*4]=tt.x;T[i*4+1]=tt.y;T[i*4+2]=tt.z; vis.append(w if V[i].x>-.085 else 0.0)
		var Y:=PackedInt32Array(); for i in range(0,X.size(),3): if minf(vis[X[i]],minf(vis[X[i+1]],vis[X[i+2]]))>.5: Y.append_array([X[i],X[i+1],X[i+2]])
		var o:=[]; o.resize(Mesh.ARRAY_MAX); o[0]=V; o[1]=N; o[2]=T; o[4]=U; o[Mesh.ARRAY_INDEX]=Y; var st:=SurfaceTool.new(); st.create_from_arrays(o); st.deindex(); st.index(); var m:=st.commit(); ResourceSaver.save(m,"res://parts/hand_%s.res"%s); print(">> hand ",s," ",Y.size()/3," tris ",m.get_aabb())
	quit()
