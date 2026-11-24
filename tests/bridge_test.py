# ProPresenter bridge: PM fires a line -> the Pro-P device (opened through bridge/pp_bridge.js) calls ProPresenter.
# Uses a fake ProPresenter API. Run ./src/build_all.sh first.
import subprocess, time, json, os, threading, re
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIN='4321'; HUB=8796; BR=3011; PPP=8797
for f in os.listdir('/tmp/srv'):
    if f.startswith('show_') and f!='show_server.js': os.remove('/tmp/srv/'+f)
calls=[]
class PP(BaseHTTPRequestHandler):
    def do_GET(self): calls.append(self.path); self.send_response(200); self.send_header('Content-Type','application/json'); self.end_headers(); self.wfile.write(b'{}')
    def log_message(self,*a): pass
pp=HTTPServer(('127.0.0.1',PPP),PP); threading.Thread(target=pp.serve_forever,daemon=True).start()
hub=subprocess.Popen(['node','/tmp/srv/show_server.js',str(HUB),'--pin',PIN],stdout=subprocess.DEVNULL)
br=subprocess.Popen(['node',os.path.join(R,'bridge/pp_bridge.js'),'--hub',f'http://127.0.0.1:{HUB}','--port',str(BR),'--pp-port',str(PPP)],stdout=subprocess.DEVNULL)
time.sleep(1.2)
res=[]
def ok(c,m): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+m)
errs=[]
nxt=lambda: [c for c in calls if c=='/v1/presentation/active/next/trigger']
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    def dev(name,role,base):
        pg=b.new_context(viewport={'width':1366,'height':900}).new_page(); pg.on('pageerror',lambda e:errs.append((name,str(e)))); pg.on('dialog',lambda d:d.accept())
        pg.goto(base+'/hub'); pg.fill('#lgName',name); pg.select_option('#lgRole',role); pg.fill('#lgPin',PIN); pg.click('#lgGo'); pg.wait_for_selector('#app:not([hidden])',timeout=6000); return pg
    pm=dev('Pat','PM',f'http://127.0.0.1:{HUB}')
    pro=dev('Pia','PROJ',f'http://127.0.0.1:{BR}')       # through the bridge
    plain=dev('Pete','PROJ',f'http://127.0.0.1:{HUB}')   # another Pro-P device, no bridge
    pm.wait_for_timeout(800)
    ok(pro.locator('text=ProPresenter').count()>=1 and pro.locator('.dot.on').count()>=1,'bridge page shows ProPresenter connected')
    ok(plain.locator('h3:has-text("ProPresenter")').count()==0,'device without the bridge shows no ProPresenter card')
    # a line with Pro-P cues that the skip rule does not exclude
    info=pm.evaluate("()=>{const out=[];ITEMS.forEach((i,gi)=>{if(i.k==='cue'){const n=i.it.cues.filter(c=>c.team==='PROJ'&&!/^video ends/i.test(c.text)).length;if(n)out.push([gi,n])}});return out[0]}")
    gi,n=info; print('line',gi,'expects',n,'slide advance(s)')
    base=len(nxt())
    pm.locator(f'#g{gi}').click(); pm.click('#dFire'); pm.wait_for_timeout(1800)
    ok(len(nxt())-base==n,f'P cues advanced ProPresenter {len(nxt())-base}x (expected {n})')
    ok(all(c.startswith('/v1/') for c in calls),'only /v1/ API paths were called')
    pm.evaluate(f"()=>{{ARM={gi};}}"); pm.click('#dFire'); pm.wait_for_timeout(1200)
    ok(len(nxt())-base==n,'firing the same line again does not advance twice')
    # manual button
    pro.click('[data-pp=next]'); pro.wait_for_timeout(500); ok(len(nxt())-base==n+1,'manual Next slide button works')
    # music rule has an empty path -> nothing called for a MUSIC-only line
    mg=pm.evaluate("()=>ITEMS.findIndex(i=>i.k==='cue'&&i.it.cues.every(c=>c.team==='MUSIC'))")
    if mg>=0:
        before=len(calls); pm.locator(f'#g{mg}').click(); pm.click('#dFire'); pm.wait_for_timeout(1000); ok(len(calls)==before,'music cue with no endpoint configured calls nothing')
    # blocked paths
    import urllib.request, urllib.error
    try: urllib.request.urlopen(f'http://127.0.0.1:{BR}/pp/etc/passwd'); blocked=False
    except urllib.error.HTTPError as e: blocked=e.code==403
    ok(blocked,'bridge refuses non-/v1/ paths')
finally:
    hub.terminate(); br.terminate(); pp.shutdown()
print('page errors:',errs); print(f'{sum(res)}/{len(res)} passed'); raise SystemExit(0 if all(res) and not errs else 1)
