class_name Stage extends Node3D
# What every stage has to answer. The game (game.gd) does the shooting, the menu and the effects.
var g; var world:World; var t:=0.0
func begin()->void: pass
func tick(_dt:float)->void: pass
func after(_dt:float)->void: pass
# nearest thing a bullet meets before "far": [distance, thing, part] or [far, null, ""]
func trace(_o:Vector3,_d:Vector3,far:float)->Array: return [far,null,""]
func struck(_thing,_part:String,_d:Vector3,_at:Vector3,_dmg:int)->bool: return false
func noise(_o:Vector3)->void: pass
func status()->String: return ""
func result()->String: return ""
