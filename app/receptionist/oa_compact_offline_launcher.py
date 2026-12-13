"""Python-level network denial during isolated diagnostic numeric inference."""
import runpy,sys
from pathlib import Path
def deny(event,args):
    if event in ("socket.connect","socket.connect_ex","socket.getaddrinfo","socket.gethostbyname","socket.gethostbyaddr","socket.bind","socket.sendto","socket.sendmsg"):
        raise RuntimeError("Offline probe forbids Python network operation: "+event)
sys.addaudithook(deny)
if __name__=="__main__":
    script=Path(__file__).with_name("oa_compact_runtime_probe.py")
    sys.argv[0]=str(script)
    runpy.run_path(str(script),run_name="__main__")
