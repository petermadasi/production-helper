# Director screen: PM fires script lines -> every role's view follows and teams get their cues; shared countdown.
# Run ./src/build_all.sh first (it refreshes /tmp/srv).
import subprocess, time, json, urllib.request, os
from playwright.sync_api import sync_playwright
PORT=8792; PIN='4321'
for f in os.listdir('/tmp/srv'):
    if f.startswith('show_') and f!='show_server.js': os.remove('/tmp/srv/'+f)
srv=subprocess.Popen(['node','/tmp/srv/show_server.js',str(PORT),'--pin',PIN],stdout=subprocess.PIPE,stderr=subprocess.STDOUT); time.sleep(1)
get=lambda p: urllib.request.urlopen(f'http://127.0.0.1:{PORT}{p}').read().decode()
res=[]
def ok(c,m): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+m)
errs=[]
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    def dev(name,role,w=1366,h=900):
        c=b.new_context(viewport={'width':w,'height':h}); pg=c.new_page()
        pg.on('pageerror',lambda e:errs.append((name,str(e)))); pg.on('dialog',lambda d:d.accept())
        pg.goto(f'http://127.0.0.1:{PORT}/hub'); pg.fill('#lgName',name); pg.select_option('#lgRole',role); pg.fill('#lgPin',PIN); pg.click('#lgGo')
        pg.wait_for_selector('#app:not([hidden])',timeout=5000); return pg
    pm=dev('Pat','PM'); cam=dev('Cam','CAM'); li=dev('Lena','LIGHTS'); so=dev('Sol','SOUND',w=390,h=800)
    pm.wait_for_timeout(800)
    ok(pm.locator('#dFire').count()==1,'PM sees the Director card')
    ok(li.locator('#dFire').count()==0 and cam.locator('#dFire').count()==0,'team and camera views have no director controls')
    # find a script line that has a Lights cue
    gi=pm.evaluate("ITEMS.findIndex(i=>i.k==='cue'&&i.it.cues.some(c=>c.team==='LIGHTS')&&!i.it.cues.some(c=>c.team==='SOUND'))")
    ok(gi>0,f'script has a Lights-only cue line (gi={gi})')
    uid=pm.evaluate(f"ITEMS[{gi}].it.cues.find(c=>c.team==='LIGHTS').uid")
    pm.locator(f'#g{gi}').click(); pm.wait_for_timeout(200)
    ok(pm.locator('.armed').count()==1,'tapping a line arms it')
    pm.click('#dFire'); pm.wait_for_timeout(700)
    st=json.loads(get(f'/state?pin={PIN}'))
    ok(st['pos']==gi,'server playhead moved to the fired line')
    ok(uid in st['fired'],'cue marked fired on the server')
    li.wait_for_timeout(300)
    ok(li.locator('#dirBanner.on').count()==1 and 'your cue' in li.inner_text('#dirBanner').lower(),'Lights sees YOUR CUE banner')
    ok(cam.locator('#dirBanner.on').count()==1 and 'your cue' not in cam.inner_text('#dirBanner').lower(),'Camera sees the line but not a team cue')
    ok(so.locator('#dirBanner.on').count()==1 and 'your cue' not in so.inner_text('#dirBanner').lower(),'Sound (no cue on this line) sees the line only')
    ok(li.locator('.ln.cur').count()==1,'Lights script follows the playhead')
    # countdown: default 10, change to 7 with a label
    pm.click('#dCd'); pm.wait_for_selector('#cdSec')
    ok(pm.input_value('#cdSec')=='10','countdown defaults to 10 seconds')
    pm.fill('#cdSec','7'); pm.fill('#cdLbl','Scene starts'); pm.click('#cdGo'); pm.wait_for_timeout(700)
    for n,pg in (('PM',pm),('Camera',cam),('Lights',li),('Sound',so)):
        t=pg.inner_text('#cdOv') if pg.locator('#cdOv.on').count() else ''
        ok(pg.locator('#cdOv.on').count()==1 and t.split('\n')[-1 if n!='PM' else -2].strip().isdigit() or ('Scene starts' in t),f'{n} sees the countdown ({t.replace(chr(10)," ")!r})')
    vals=[int(x.inner_text('#cdOv .n')) for x in (pm,cam,li,so)]
    ok(max(vals)-min(vals)<=1 and 5<=vals[0]<=7,f'countdown values agree across devices {vals}')
    ok(pm.locator('#cdStop').count()==1 and cam.locator('#cdStop').count()==0,'only PM gets a stop button')
    pm.wait_for_timeout(7000)
    ok('GO' in li.inner_text('#cdOv .n'),'everyone sees GO at zero')
    pm.wait_for_timeout(3000)
    ok(all(pg.locator('#cdOv.on').count()==0 for pg in (pm,cam,li,so)),'countdown clears after GO')
    # default remembered, stop works
    pm.click('#dCd'); pm.wait_for_selector('#cdSec'); ok(pm.input_value('#cdSec')=='7','changed duration is remembered'); pm.click('#cdGo'); pm.wait_for_timeout(600)
    pm.click('#cdStop'); pm.wait_for_timeout(600)
    ok(li.locator('#cdOv.on').count()==0,'PM can stop the countdown for everyone')
    # a non-PM cannot fire
    li.evaluate("post({t:'direct',gi:5,cues:[]})"); li.wait_for_timeout(500)
    ok(json.loads(get(f'/state?pin={PIN}'))['pos']==gi,'a team device cannot move the playhead')
    # fire again walks forward (auto-arm next)
    pm.click('#dFire'); pm.wait_for_timeout(600)
    ok(json.loads(get(f'/state?pin={PIN}'))['pos']==gi+1,'FIRE again moves to the next line')
    # panels can be hidden in settings; layout re-flows
    pm.click('#hMore'); pm.wait_for_selector('#mpChat'); pm.uncheck('#mpChat'); pm.uncheck('#mpNotes'); pm.click('#mClose'); pm.wait_for_timeout(300)
    ok(pm.locator('#P-chat').is_hidden() and pm.locator('#P-notes').is_hidden(),'Chat and Notes panels hidden')
    ok(pm.locator('#P-script').bounding_box()['width']>600,'script panel expands when both are hidden')
    pm.reload(); pm.wait_for_selector('#app:not([hidden])'); ok(pm.locator('#P-chat').is_hidden(),'hidden setting survives reload')
    pm.click('#hMore'); pm.wait_for_selector('#mpChat'); pm.check('#mpChat'); pm.click('#mClose'); pm.wait_for_timeout(300)
    ok(pm.locator('#P-chat').is_visible() and pm.locator('#P-notes').is_hidden(),'Chat back, Notes still hidden')
    pm.click('#hMore'); pm.wait_for_selector('#mpTeam'); pm.uncheck('#mpTeam'); pm.click('#mClose'); pm.wait_for_timeout(300)
    ok(pm.locator('#P-team').is_hidden() and pm.locator('#P-time').bounding_box()['height']>200,'Teams hidden; Timing grows into the space')
    pm.click('#hMore'); pm.wait_for_selector('#mpTeam'); pm.check('#mpTeam'); pm.click('#mClose'); pm.wait_for_timeout(300)
    ok(pm.locator('#P-team').is_visible(),'Teams back')
    # timing strip in the header, optional Timing panel, report at end of show
    pm.click('[data-show=start]'); pm.wait_for_timeout(1500)
    ok('Scene' in pm.inner_text('#hTms'),'header shows scene timing: '+pm.inner_text('#hTms').replace(chr(10),' '))
    pm.click('[data-show=end]'); pm.wait_for_selector('#sheet.on'); ok('Show ended' in pm.inner_text('#sheet') and pm.locator('#sheet >> text=Show report').count()==1,'End show opens the report sheet')
    pm.click('#endX'); pm.wait_for_timeout(300); ok(pm.locator('#t-time >> text=Show report').count()==1,'Timing panel keeps a Show report button after the end')
    pm.click('#hMore'); pm.wait_for_selector('#mpTime'); pm.uncheck('#mpTime'); pm.click('#mClose'); pm.wait_for_timeout(300)
    ok(pm.locator('#P-time').is_hidden() and pm.locator('#hTmw').is_hidden(),'Timing switch hides panel and header strip')
    pm.click('#hMore'); pm.wait_for_selector('#mpTime'); pm.check('#mpTime'); pm.click('#mClose'); pm.wait_for_timeout(300)
    ok(pm.locator('#P-time').is_visible() and pm.locator('#hTmw').is_visible(),'Timing back')
    pm.screenshot(path='/tmp/director_pm.png'); li.screenshot(path='/tmp/director_lights.png')
finally:
    srv.terminate()
print('page errors:',errs); print(f'{sum(res)}/{len(res)} passed'); raise SystemExit(0 if all(res) and not errs else 1)
