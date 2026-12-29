import sys; sys.argv=['x','/tmp/nt/pics']
exec(open('/tmp/w/test/make_frames.py').read().split('night("2026-12-20"')[0])
import shutil
pl=[("LIGHT","M 42 Panel %d"%p,"G",300,3,"fits",{}) for p in range(1,6)]
pl[1]=pl[1][:6]+({1:{"fwhm":8}},)
pl[4]=pl[4][:6]+({0:{"sky":24000,"stars":30},1:{"sky":65535},2:{"sky":65535}},)
night("2026-12-06",pl+[("FLAT",None,"L",2,1,"fits",{})])
night("2026-12-10",[("LIGHT","NGC 1","L",60,2,"fits",{1:{"sky":65535}})])
f=sorted(os.listdir(OUT+"/2026-12-06/LIGHT"))[0]
os.makedirs(OUT+"/dup",exist_ok=True); shutil.copy2(OUT+"/2026-12-06/LIGHT/"+f,OUT+"/dup/"+f)
night("2026-12-08",[("LIGHT","M 42 Panel %d"%p,"G",300,2,"fits",({0:{"sky":2100},1:{"sky":24000}} if p==5 else {i:{"sky":65535} for i in range(2)} if p>5 else {i:{"sky":230} for i in range(2)})) for p in range(1,8)])
