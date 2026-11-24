# FIRE button stays put; sound mic/channel patch; amber -> green approaching-cue states; SM sees next stage task.
import subprocess, time, json, os
from playwright.sync_api import sync_playwright
PORT=8798; PIN='4321'
for f in os.listdir('/tmp/srv'):
    if f.startswith('show_') and f!='show_server.js': os.remove('/tmp/srv/'+f)
srv=subprocess.Popen(['node','/tmp/srv/show_server.js',str(PORT),'--pin',PIN],stdout=subprocess.DEVNULL); time.sleep(1)
res=[]
def ok(c,m): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+m)
errs=[]
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    def dev(name,role):
        pg=b.new_context(viewport={'width':1366,'height':900}).new_page(); pg.on('pageerror',lambda e:errs.append((name,str(e)))); pg.on('dialog',lambda d:d.accept())
        pg.goto(f'http://127.0.0.1:{PORT}/hub'); pg.fill('#lgName',name); pg.select_option('#lgRole',role); pg.fill('#lgPin',PIN); pg.click('#lgGo'); pg.wait_for_selector('#app:not([hidden])',timeout=6000); return pg
    pm=dev('Pat','PM'); so=dev('Sol','SOUND'); li=dev('Lena','LIGHTS'); sm=dev('Sam','SM')
    pm.wait_for_timeout(800)
    # 1. FIRE button does not move between a long and a short next item
    ys=set()
    for kind in ('say','dir','cue'):
        gi=pm.evaluate(f"ITEMS.findIndex((i,n)=>n>3&&i.k==='{kind}')"); pm.locator(f'#g{gi}').click(); pm.wait_for_timeout(150)
        ys.add(round(pm.locator('#dFire').bounding_box()['y']))
    ok(len(ys)==1,f'FIRE button stays in one place for dialogue / direction / cue lines {ys}')
    # 2. sound patch
    gl=pm.evaluate("ITEMS.findIndex(i=>i.k==='say'&&i.it.who==='Gabriel')")
    so.click('#patchOpen'); so.wait_for_selector('#patchSave')
    so.fill('[data-pm="Gabriel"][data-f=mic]','Headset 2'); so.fill('[data-pm="Gabriel"][data-f=ch]','5')
    so.fill('[data-ps=VO]','9'); so.fill('[data-ps=MUSIC]','17'); so.click('#patchSave'); so.wait_for_timeout(700)
    pm.locator(f'#g{gl}').click(); pm.click('#dFire'); pm.wait_for_timeout(900)
    t=so.inner_text('#t-mics'); ok('Gabriel' in t and 'Headset 2' in t and 'Ch 5' in t,'Sound sees who is speaking with mic and channel')
    pm.evaluate("LS.hbccNoMics='0';applyPanels();renderAll()"); pm.wait_for_timeout(300)
    ok('Headset 2' in pm.inner_text('#t-mics'),'PM can switch the mic panel on and sees the same')
    ok(pm.locator('#P-mics').is_visible() and li.locator('#P-mics').is_hidden(),'mics panel: Sound/PM only, hidden for Lights')
    ok(li.locator('#t-mics').inner_text().strip()=='','Lights does not get mic content')
    vo=pm.evaluate("ITEMS.findIndex(i=>i.k==='say'&&/voice\\s*over/i.test(i.it.who))")
    pm.locator(f'#g{vo}').click(); pm.click('#dFire'); pm.wait_for_timeout(800)
    ok('Voiceover' in so.inner_text('#t-mics') and 'Ch 9' in so.inner_text('#t-mics'),'voiceover line shows playback channel')
    pm.reload(); pm.wait_for_selector('#app:not([hidden])'); pm.wait_for_timeout(600)
    ok(pm.evaluate("H.patch.mic.Gabriel.mic")=='Headset 2','patch survives reload')
    # 3. amber -> green for Lights
    # find a playhead position with no unfired Lights cue within 10 lines, and the cue that follows it
    far,ci=li.evaluate("()=>{const L=TEAMCUES.LIGHTS.filter(c=>!H.fired[c.uid]);for(let p=0;p<ITEMS.length;p++){const n=L.find(c=>c.gi>=p);if(n&&n.gi-p>10)return [p,n.gi]}return [0,0]}")
    def pos(n): sm.evaluate(f"post({{t:'pos',pos:{n}}})"); li.wait_for_timeout(500)
    pos(far); ok(li.locator('.tstate.amber,.tstate.go').count()==0,'far away: neutral')
    pos(ci-5); ok(li.locator('.tstate.amber').count()==1 and 'STAND BY' in li.inner_text('.tstate'),'approaching: amber STAND BY')
    pos(ci-1); ok(li.locator('.tstate.go').count()==1 and 'GO' in li.inner_text('.tstate'),'next line: green GO')
    ok(pm.locator('.tm.amber,.tm.go').count()>=1,'PM team board shows the colour too')
    # 4. stage manager sees next stage task
    si=sm.evaluate("TEAMCUES.STAGE.filter(c=>c.gi>20)[0].gi"); pos(si-4)
    ok('next on stage' in sm.inner_text('#t-now').lower(),'SM has a Next on stage card')
    ok(sm.locator('.tstate.amber').count()==1,'SM card turns amber before the stage task')
    pos(si); ok(sm.locator('.tstate.go').count()==1 and 'GO NOW' in sm.inner_text('.tstate.go'),'SM card says GO NOW at the stage task')
    # 5. Sound role cannot be spoofed by a team device
    li.evaluate("post({t:'patch',mic:{Mary:{mic:'HACK',ch:'1'}},src:{}})"); li.wait_for_timeout(500)
    ok(pm.evaluate("(H.patch.mic.Mary||{}).mic")!='HACK','team device cannot change the patch')
finally:
    srv.terminate()
print('page errors:',errs); print(f'{sum(res)}/{len(res)} passed'); raise SystemExit(0 if all(res) and not errs else 1)
