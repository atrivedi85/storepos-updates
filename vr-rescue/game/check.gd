extends SceneTree
func _initialize():
	for f in ["world","person","posemod","gun","shot2","stage","raid","horde","shooting_range","sfx","game","player","bot"]: if FileAccess.file_exists("res://%s.gd"%f): var s=load("res://%s.gd"%f); print("== ",f," ",s!=null and s.can_instantiate())
	quit()
