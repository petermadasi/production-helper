# PM "Show monitor" demo (simulated ProPresenter slides / video / music)
import subprocess, time, os
from playwright.sync_api import sync_playwright
PORT=8793; PIN='4321'
for f in os.listdir('/tmp/srv'):
    if f.startswith('show_') and f!='show_server.js': os.remove('/tmp/srv/'+f)
srv=subprocess.Popen(['node','/tmp/srv/show_server.js',str(PORT),'--pin',PIN],stdout=subprocess.PIPE,stderr=subprocess.STDOUT); time.sleep(1)
res=[]; errs=[]
def ok(c,m): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+m)
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    def dev(name,role):
        c=b.new_context(viewport={'width':1366,'height':900}); pg=c.new_page()
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
        pg.goto(f'http://127.0.0.1:{PORT}/hub'); pg.fill('#lgName',name); pg.select_option('#lgRole',role); pg.fill('#lgPin',PIN); pg.click('#lgGo')
        pg.wait_for_selector('#app:not([hidden])'); pg.wait_for_timeout(700); return pg
    pm=dev('Boss','PM'); li=dev('Lx','LIGHTS')
    ok(pm.locator('#P-out').is_visible(),'PM sees the show monitor by default')
    pm.click('#hMore'); pm.wait_for_selector('#mDemo'); pm.uncheck('#mDemo'); pm.wait_for_timeout(300)
    ok(pm.locator('#P-out').is_hidden(),'monitor can be switched off')
    pm.check('#mDemo'); pm.click('#mClose'); pm.wait_for_timeout(400)
    ok(li.locator('#P-out').is_hidden(),'other roles never get the monitor')
    gp=pm.evaluate("ITEMS.findIndex((i,n)=>i.k==='cue'&&(i.cues||[]).some(c=>c.team==='PROJ'))")
    gp=pm.evaluate("(()=>{const x=Object.values(CUEBY).find(c=>c.team==='PROJ'&&!/video/i.test(c.text));return x?x.gi:-1})()")
    pm.locator(f'#g{gp}').click(); pm.click('#dFire'); pm.wait_for_timeout(700)
    ok('Slide 1' in pm.inner_text('#t-out') or pm.evaluate('DM.slide')>=1,'firing a Pro-P line advances the simulated slide')
    pm.click('[data-dm=aud]'); pm.wait_for_timeout(600)
    ok('music playing' in pm.inner_text('#t-out').lower(),'music shows as playing')
    pm.click('[data-dm=vid]'); pm.wait_for_timeout(1200)
    ok('video playing' in pm.inner_text('#t-out').lower() and pm.locator('.vu.on').count()==1,'video playing with audio meter')
    pm.click('[data-dm=aud]'); pm.wait_for_timeout(2200)
    t=pm.inner_text('#dmT'); ok('/' in t and '0:0' in t and '\u2212' in t,'audio shows elapsed / length / remaining: '+t)
    ok(float(pm.evaluate("parseFloat($('#dmA').style.width)"))>0,'audio bar is moving')
    pm.click('[data-dm=next]'); pm.wait_for_timeout(1600)
    ok(pm.inner_text('#dmS').strip() in ('0:01','0:02','0:00'),'slide time counts from the slide change: '+pm.inner_text('#dmS'))
    pm.click('[data-dm=auto]'); pm.wait_for_timeout(1500)
    ok('stop demo' in pm.inner_text('#t-out').lower(),'Run demo starts the sample sequence')
    pm.click('[data-dm=stop]'); pm.wait_for_timeout(300)
    ok('audio idle' in pm.inner_text('#t-out').lower(),'stop all')
    pm.screenshot(path='/tmp/demo_pm.png')
finally: srv.terminate()
print('page errors:',errs); print(f'{sum(res)}/{len(res)} passed'); raise SystemExit(0 if all(res) and not errs else 1)
