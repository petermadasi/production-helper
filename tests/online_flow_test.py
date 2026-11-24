import subprocess, time, json, os
from playwright.sync_api import sync_playwright
PORT=8795; PIN='4321'
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))     # repo root
rd=lambda f: open(os.path.join(R,f)).read().replace('</script','<\\/script')
src=open(os.path.join(R,'src/hub_src.html')).read()               # online page = hub source + mocked Ably SDK + the real core.js
open('/tmp/online_mock.html','w').write(src.replace('/*QR*/',rd('src/qrcode.js')).replace('<!--ABLYLIBS-->',"<script>window.HUB_MODE='ably'</script>\n<script>"+rd('tests/ably_mock.js')+"</script>\n<script>"+rd('core.js')+"</script>"))
srv=subprocess.Popen(['node',os.path.join(R,'tests/mock_online_server.js'),str(PORT),'/tmp/online_mock.html',os.path.join(R,'script_linked.json')])
time.sleep(.8)
res=[]
def ok(c,m): res.append(c); print(('PASS ' if c else 'FAIL ')+m)
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    ctx=b.new_context(viewport={'width':1366,'height':900})
    def dev(name,role,pin=PIN):
        pg=ctx.new_page(); pg.add_init_script(f"window.HUB_NS='{name}_'"); pg.on('pageerror',lambda e:errs.append((name,str(e)))); pg.on('dialog',lambda d:d.accept('4:30') if d.type=='prompt' else d.accept())
        pg.goto(f'http://127.0.0.1:{PORT}/'); pg.fill('#lgName',name); pg.select_option('#lgRole',role); pg.fill('#lgPin',pin); pg.click('#lgGo'); return pg
    bad=dev('X','LIGHTS','0000'); bad.wait_for_timeout(1000); ok('PIN' in bad.inner_text('#lgErr'),'wrong PIN rejected: '+bad.inner_text('#lgErr'))
    sm=dev('Sam','SM'); pm=dev('Pat','PM'); li=dev('Lena','LIGHTS'); so=dev('Sol','SOUND')
    for pg in (sm,pm,li,so): pg.wait_for_selector('#app:not([hidden])',timeout=6000)
    sm.wait_for_timeout(600)
    # playhead
    None; sm.wait_for_selector('.ln'); sm.locator('.ln').nth(2).click(); sm.wait_for_selector('#nPlay'); sm.click('#nPlay'); sm.wait_for_timeout(700)
    None; li.wait_for_timeout(500); ok(li.locator('.ln.cur').count()==1,'Lights follows SM playhead over the live channel')
    # timing + scenechg
    None; sm.click('[data-show=start]'); sm.wait_for_timeout(2500)
    None; sm.locator('.sc').nth(2).click(); sm.wait_for_selector('#nPlay'); sm.click('#nPlay'); sm.wait_for_timeout(700)
    None; pm.wait_for_timeout(500)
    vis=pm.evaluate("()=>H.visits.map(v=>v.k)"); ok(len(vis)>=1,'timing visits shared: '+str(vis))
    pm.locator('[data-plan]').first.dispatch_event('click'); pm.wait_for_timeout(1200); ok('4:30' in pm.inner_text('#t-time'),'PM planned time shared')
    # stand by / ready / go
    None; sm.click('#bSb'); sm.wait_for_selector('#sbSend')
    for v in ('LIGHTS','SOUND'): sm.locator(f'#sheet input[value={v}]').check()
    sm.click('#sbSend'); sm.wait_for_timeout(1500)
    ok(li.locator('#ov.on').count()==1 and 'STAND BY' in li.inner_text('#ov'),'Lights STAND BY overlay')
    li.click('#ov [data-a=ready]'); li.wait_for_timeout(600); ok('READY' in sm.inner_text('#t-now'),'SM sees READY')
    sm.click('#bGo'); sm.wait_for_selector('#goNow'); ok('not ready' in sm.inner_text('#sheet'),'GO warns')
    sm.click('#goNow'); sm.wait_for_timeout(600); ok('GO' in li.inner_text('#ov'),'GO reaches Lights')
    li.click('#ov [data-a=got]'); li.wait_for_timeout(300)
    # chat / alert / notes
    None; pm.fill('#cmText','Doors open in 5'); pm.click('#cmSend'); pm.wait_for_timeout(500)
    None; li.wait_for_timeout(300); ok('Doors open in 5' in li.inner_text('#chatList'),'chat works')
    li.click('#composer [data-alert="Need help"]'); li.wait_for_timeout(500); ok(sm.locator('#ov.on').count()==1,'SM alerted')
    sm.click('#ov [data-a=got]'); pm.click('#ov [data-a=got]')
    None; li.wait_for_selector('.ln'); li.locator('.ln').nth(3).click(); li.wait_for_selector('#nText'); li.fill('#nText','Fade lights slower here'); li.click('#nSave'); li.wait_for_timeout(500)
    None; pm.click('[data-nf=all]'); pm.wait_for_timeout(300); ok('Fade lights slower' in pm.inner_text('#t-notes'),'note shared')
    # director: PM fires a line, Lights gets its cue, shared countdown (online)
    gi=pm.evaluate("ITEMS.findIndex(i=>i.k==='cue'&&i.it.cues.some(c=>c.team==='LIGHTS')&&!i.it.cues.some(c=>c.team==='SOUND'))")
    pm.locator(f'#g{gi}').click(); pm.click('#dFire'); pm.wait_for_timeout(700)
    ok(li.evaluate("()=>H.pos")==gi and 'your cue' in li.inner_text('#dirBanner').lower(),'online: PM fire moves playhead and Lights gets YOUR CUE')
    ok('your cue' not in so.inner_text('#dirBanner').lower() and so.locator('#dirBanner.on').count()==1,'online: Sound sees the line only')
    ok(sm.evaluate("()=>H.pos")==gi,'online: SM follows the fired line')
    pm.click('#dCd'); pm.wait_for_selector('#cdSec'); ok(pm.input_value('#cdSec')=='10','online: countdown defaults to 10 s')
    pm.fill('#cdSec','6'); pm.click('#cdGo'); pm.wait_for_timeout(800)
    v=[int(x.inner_text('#cdOv .n')) for x in (pm,li,so,sm)]; ok(max(v)-min(v)<=1 and v[0]<=6,f'online: countdown agrees on all devices {v}')
    pm.click('#cdStop'); pm.wait_for_timeout(700); ok(li.locator('#cdOv.on').count()==0,'online: PM stops the countdown')
    sm.wait_for_timeout(21000) if False else None
    # late joiner replays history
    late=dev('Mia','MUSIC'); late.wait_for_selector('#app:not([hidden])',timeout=6000); late.wait_for_timeout(800)
    ok(late.evaluate("()=>H.messages.length")>=4,'late joiner got message history: %s'%late.evaluate("()=>H.messages.length"))
    ok(late.evaluate("()=>H.notes.length")==1 and late.evaluate("()=>Object.keys(H.plan).length")==1,'late joiner got notes and plan')
    ok(late.evaluate("()=>H.visits.length")==pm.evaluate("()=>H.visits.length"),'late joiner got timing')
    # determinism: every device's core state is identical
    states=[json.dumps(x.evaluate("()=>{const d={...AB.core.D};delete d.pos;return d}"),sort_keys=True) for x in (sm,pm,li,so,late)]
    ok(len(set(states))==1,'all 5 devices hold identical state (%d bytes)'%len(states[0]))
    # throttle: many playhead moves -> few publishes
    before=sm.evaluate("()=>(window.__pubByCh||{})['hbcc:live']||0")
    sm.evaluate("()=>{for(let i=0;i<40;i++)post({t:'pos',pos:5+i})}"); sm.wait_for_timeout(1200)
    after=sm.evaluate("()=>(window.__pubByCh||{})['hbcc:live']||0")
    ok(after-before<=4,'40 playhead moves published as %d messages'%(after-before))
    # late joiner learns playhead from SM hello
    sm.screenshot(path='/tmp/shot_online.png')
    b.close()
srv.terminate()
print('page errors:',errs); print('ALL PASS' if all(res) else 'SOME FAILED')
