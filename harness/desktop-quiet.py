# For test copies made by desktop.sh: their windows show without taking the focus.     python3 -I harness/desktop-quiet.py APP
import sys,struct,json,subprocess
app=sys.argv[1]; p=app+"/Contents/Resources/app.asar"
d=bytearray(open(p,"rb").read()); size=struct.unpack("<I",d[4:8])[0]; n=struct.unpack("<I",d[12:16])[0]
v=json.loads(d[16:16+n])["files"]["apps"]["files"]["desktop"]["files"]["dist-electron"]["files"]["main.cjs"]
s=8+size+int(v["offset"]); t=bytes(d[s:s+v["size"]])
def rep(a,b):
    global t
    assert t.count(a)==1,(t.count(a),a); t=t.replace(a,b+b" "*(len(a)-len(b)))
i=t.index(b"if (captureReveal) electron.app.focus();"); e=t.index(b"window.focus();",i)+len(b"window.focus();")
rep(t[i:e],b"if (!window.isVisible()) window.showInactive();")
rep(b"if (!splash.isDestroyed()) splash.show();",b"")
d[s:s+v["size"]]=t; open(p,"wb").write(d)
subprocess.run(["plutil","-replace","LSUIElement","-bool","true",app+"/Contents/Info.plist"],check=True)
subprocess.run(f'codesign -d --entitlements - --xml "{app}" 2>/dev/null > "{app}.rights"; codesign -f -s - --entitlements "{app}.rights" "{app}"; rm "{app}.rights"',shell=True,check=True)
