class_name Sfx extends RefCounted
# Every sound is made here from numbers, no recordings.
static var bank:={}
static func wav(sec:float,fn:Callable)->AudioStreamWAV:
	var n:=int(sec*22050); var b:=PackedByteArray(); b.resize(n*2)
	for i in n: b.encode_s16(i*2,int(clampf(fn.call(float(i)/22050.0,i),-1,1)*32000))
	var w:=AudioStreamWAV.new(); w.format=AudioStreamWAV.FORMAT_16_BITS; w.mix_rate=22050; w.data=b; return w
static func make()->void:
	if not bank.is_empty(): return
	var r:=RandomNumberGenerator.new(); r.seed=4; var s:=[0.0,0.0,0.0]
	bank.shot=wav(1.1,func(t,_i): var x:=r.randf_range(-1,1); s[0]+=(x-s[0])*(.75 if t<.03 else .30); s[1]+=(x-s[1])*.06; return s[0]*exp(-t*38)*1.5+s[1]*exp(-t*7)*1.6+sin(t*430*exp(-t*18))*exp(-t*26)*.8+s[0]*exp(-absf(t-.11)*22)*.10)
	bank.far=wav(1.2,func(t,_i): var x:=r.randf_range(-1,1); s[0]+=(x-s[0])*.32; s[1]+=(x-s[1])*.05; return s[0]*exp(-t*26)*1.2+s[1]*exp(-t*5.5)*1.7)
	bank.click=wav(.06,func(t,_i): return r.randf_range(-1,1)*exp(-t*160)*.5+sin(t*9000)*exp(-t*120)*.25)
	bank.mag=wav(.22,func(t,_i): var u:float=t-.09; return (r.randf_range(-1,1)*exp(-t*70)+(r.randf_range(-1,1)*exp(-u*55)+sin(u*5200)*exp(-u*60)*.6 if u>0 else 0.0))*.55)
	bank.hit=wav(.18,func(t,_i): var x:=r.randf_range(-1,1); s[2]+=(x-s[2])*.2; return s[2]*exp(-t*30)*1.8)
	bank.zip=wav(.2,func(t,_i): return sin(t*(5200-t*16000))*exp(-absf(t-.05)*40)*.35+r.randf_range(-1,1)*exp(-absf(t-.05)*55)*.25)
	bank.glass=wav(.5,func(t,_i): return r.randf_range(-1,1)*exp(-t*40)*.6+(sin(t*21000)*.3+sin(t*15700)*.3+sin(t*26900)*.2)*exp(-t*11)*(.5+.5*r.randf()))
	bank.groan=wav(1.5,func(t,_i): var f:=62.0+16.0*sin(t*3.1)+7.0*sin(t*11.0); s[2]+=(fmod(t*f,1.0)*2.0-1.0+r.randf_range(-.35,.35)-s[2])*.16; return s[2]*sin(minf(t/1.5,1.0)*PI)*.9*(.75+.25*sin(t*37.0)))
	bank.ding=wav(.7,func(t,_i): return (sin(t*TAU*1870)*.5+sin(t*TAU*2960)*.3+sin(t*TAU*4310)*.2)*exp(-t*7)*.6)
	bank.rifle=wav(.9,func(t,_i): var x:=r.randf_range(-1,1); s[0]+=(x-s[0])*(.85 if t<.02 else .42); s[1]+=(x-s[1])*.07; return s[0]*exp(-t*44)*1.5+s[1]*exp(-t*8)*1.4+sin(t*360*exp(-t*22))*exp(-t*30)*.7)
	bank.hurt=wav(.35,func(t,_i): return sin(t*420*exp(-t*5))*exp(-t*9)*.8)
	bank.win=wav(1.4,func(t,_i): return chord(t,[392.0,494.0,587.0,784.0],.16,.24))
	bank.lose=wav(1.3,func(t,_i): return chord(t,[330.0,277.0,220.0],.24,.3))
static func chord(t:float,n:Array,gap:float,v:float)->float:
	var o:=0.0
	for k in n.size():
		var u:=t-k*gap
		if u>0: o+=sin(TAU*u*n[k])*exp(-u*3.1)*v
	return o
static func play(at:Node,n:String,p:Vector3,db:=0.0,pitch:=1.0)->void:
	var a:=AudioStreamPlayer3D.new(); a.stream=bank[n]; a.volume_db=db; a.pitch_scale=pitch*randf_range(.95,1.05); a.unit_size=9; a.max_db=4; at.add_child(a); a.global_position=p; a.finished.connect(a.queue_free); a.play()
