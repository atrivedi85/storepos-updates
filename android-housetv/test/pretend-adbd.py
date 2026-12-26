# a strict pretend adbd: checks sums, the signature and the key layout
import socket,struct,os,base64,subprocess
from cryptography.hazmat.primitives.asymmetric import rsa,padding,utils
from cryptography.hazmat.primitives import hashes
s=socket.socket();s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind(('127.0.0.1',5556));s.listen();known=[]
for _ in range(3):
    c,_a=s.accept();f=c.makefile('rb')
    def rd():
        cmd,a,b,n,k,m=struct.unpack('<6I',f.read(24));d=f.read(n);assert m==cmd^0xffffffff and k==sum(d)&0xffffffff;return struct.pack('<I',cmd).decode(),a,b,d
    def wr(cmd,a,b,d=b''):
        q=struct.unpack('<I',cmd.encode())[0];c.sendall(struct.pack('<6I',q,a,b,len(d),sum(d),q^0xffffffff)+d)
    assert rd()[0]=='CNXN';t=os.urandom(20);wr('AUTH',1,0,t);m=rd();assert m[:2]==('AUTH',2)
    def ok(k):
        try:k.verify(m[3],t,padding.PKCS1v15(),utils.Prehashed(hashes.SHA1()));return True
        except Exception:return False
    if any(map(ok,known)):print('signature known')
    else:
        wr('AUTH',1,0,os.urandom(20));p=rd();assert p[1]==3;r=base64.b64decode(p[3].split(b' ')[0]);w,n0=struct.unpack('<2I',r[:8]);n=int.from_bytes(r[8:264],'little');rr=int.from_bytes(r[264:520],'little');e=struct.unpack('<I',r[520:])[0]
        assert w==64 and e==65537 and rr==pow(2,4096,n) and (n0*(n%2**32)+1)%2**32==0;k=rsa.RSAPublicNumbers(e,n).public_key();assert ok(k);known.append(k);print('key ok, signature ok')
    wr('CNXN',0x01000000,4096,b'device::\0');m=rd();assert m[0]=='OPEN';print(m[3],flush=True);r=subprocess.run(['adb','shell',m[3][6:-1].decode()],capture_output=True,stdin=subprocess.DEVNULL).stdout;print(r,flush=True);wr('OKAY',7,1);wr('WRTE',7,1,b'done\n');assert rd()[:3]==('OKAY',1,7);wr('CLSE',7,1)
