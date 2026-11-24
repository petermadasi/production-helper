# Hide every panel, cue size, tech-test scene with cues for every team, Load test data.
import subprocess, time, json, os
from playwright.sync_api import sync_playwright
PORT=8801; PIN='4321'
for f in os.listdir('/tmp/srv'):
    if f.startswith('show_') and f!='show_server.js': os.remove('/tmp/srv/'+f)
srv=subprocess.Popen(['node','/tmp/srv/show_server.js',str(PORT),'--pin',PIN],stdout=subprocess.DEVNULL); time.sleep(1)
res=[]
def ok(c,m): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+m)
errs=[]
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    def dev(name,role,w=1366,h=900):
        pg=b.new_context(viewport={'width':w,'height':h}).new_page(); pg.on('pageerror',lambda e:errs.append((name,str(e)))); pg.on('dialog',lambda d:d.accept())
        pg.goto(f'http://127.0.0.1:{PORT}/hub'); pg.fill('#lgName',name); pg.select_option('#lgRole',role); pg.fill('#lgPin',PIN); pg.click('#lgGo'); pg.wait_for_selector('#app:not([hidden])',timeout=6000); return pg
    pm=dev('Pat','PM'); li=dev('Lena','LIGHTS'); pm.wait_for_timeout(800)
    # tech test scene
    cnt=pm.evaluate("()=>{const o={};TEAMS.forEach(t=>o[t]=TEAMCUES[t].filter(c=>/^Test:/.test(c.text)).length);return o}")
    ok(all(v>=5 for v in cnt.values()),f'tech-test scene has test cues for every team {cnt}')
    ok(pm.evaluate("ITEMS.some(i=>i.k==='seg'&&/TEST TRANSITION/.test(i.it.text))") and pm.evaluate("ITEMS.some(i=>i.k==='say'&&/Voiceover/.test(i.it.who)&&/Test voiceover/.test(i.it.text))"),'test scene includes a transition and a voiceover line')
    # cue size
    li.evaluate("post({t:'pos',pos:ITEMS.findIndex(i=>i.k==='cue')})"); li.wait_for_timeout(500)
    big=li.evaluate("parseFloat(getComputedStyle(document.querySelector('.tstate .big1')).fontSize)")
    ok(big>=24,f'cue text is large by default ({big}px)')
    li.click('#hMore'); li.wait_for_selector('[data-cz]'); li.click('[data-cz="1.9"]'); li.click('#mClose'); li.wait_for_timeout(200)
    big2=li.evaluate("parseFloat(getComputedStyle(document.querySelector('.tstate .big1')).fontSize)")
    ok(big2>big+4,f'Extra large makes it bigger ({big2}px)')
    # hide all panels
    pm.click('#hMore'); pm.wait_for_selector('#mpAllOff'); pm.click('#mpAllOff'); pm.click('#mClose'); pm.wait_for_timeout(300)
    ok(all(pm.locator('#P-'+k).is_hidden() for k in ('now','script','chat','team','time','notes')),'Hide all hides every panel')
    ok(pm.locator('#noPanels').is_visible(),'empty-state message shows how to get panels back')
    ok(pm.locator('#hMore').is_visible(),'gear stays available')
    pm.click('#hMore'); pm.wait_for_selector('#mpNow'); pm.check('#mpScript'); pm.click('#mClose'); pm.wait_for_timeout(300)
    ok(pm.locator('#P-script').is_visible() and pm.locator('#P-script').bounding_box()['width']>1000,'only Script on: it fills the screen')
    pm.click('#hMore'); pm.wait_for_selector('#mpAllOn'); pm.click('#mpAllOn'); pm.click('#mClose'); pm.wait_for_timeout(300)
    ok(all(pm.locator('#P-'+k).is_visible() for k in ('now','script','chat','team','time','notes')),'Show all brings them back')
    # load test data
    pm.click('#hMore'); pm.wait_for_selector('#mTestData'); pm.click('#mTestData'); pm.wait_for_timeout(2000)
    st=pm.evaluate("()=>({mics:Object.keys(H.patch.mic).length,plans:Object.keys(H.plan).length,notes:H.notes.filter(n=>/^\\[TEST\\]/.test(n.text)).length,vo:(H.patch.src.VO||{}).ch})")
    ok(st['mics']>=10 and st['plans']>=16 and st['notes']==19 and st['vo']=='19',f'test data loaded {st}')
    ok(li.evaluate("H.notes.filter(n=>n.team==='LIGHTS'&&/TEST/.test(n.text)).length")==8,'Lights device received its 8 test notes')
    ok(pm.evaluate("H.notes.filter(n=>n.team==='SOUND'&&/TEST/.test(n.text)).length")==8,'Sound has 8 test notes')
    pm.click('#hMore'); pm.wait_for_selector('#mTestData'); pm.click('#mTestData'); pm.wait_for_timeout(1500)
    ok(pm.evaluate("H.notes.filter(n=>/^\\[TEST\\]/.test(n.text)).length")==19,'loading twice does not duplicate notes')
    ok(not pm.evaluate("'9-1' in H.plan"),'no plan time is set for the tech-test scene')
    # movement lines are visually distinct and show the mover's mic for Sound/PM
    mv=pm.evaluate("ITEMS.findIndex(i=>i.k==='dir'&&/^Gabriel enters/i.test(i.it.text))")
    pm.evaluate(f"document.getElementById('g{mv}').scrollIntoView()"); pm.wait_for_timeout(300)
    ok(pm.locator(f'#g{mv} .mv').count()==1 and 'MOVE' in pm.inner_text(f'#g{mv}'),'movement line carries a MOVE tag')
    ok('Gabriel:' in pm.inner_text(f'#g{mv}') and 'Ch ' in pm.inner_text(f'#g{mv}'),'movement line shows the mover mic and channel to PM')
    ok('Ch ' not in li.inner_text(f'#g{mv}') and li.locator(f'#g{mv} .mv').count()==1,'Lights sees MOVE but no mic chip')
    col=pm.evaluate(f"getComputedStyle(document.getElementById('g{mv}')).borderLeftColor"); ok(col!='rgba(0, 0, 0, 0)' and col!='','movement has its own colour bar '+col)
finally:
    srv.terminate()
print('page errors:',errs); print(f'{sum(res)}/{len(res)} passed'); raise SystemExit(0 if all(res) and not errs else 1)
