import subprocess, time, json
from playwright.sync_api import sync_playwright
PORT=8795; PIN='4321'
srv=subprocess.Popen(['node','/home/claude/work/tests/mock_online_server.js',str(PORT),'/tmp/online_mock.html','/home/claude/work/script_linked.json'])
time.sleep(.8)
res=[]
def ok(c,m): res.append(c); print(('PASS ' if c else 'FAIL ')+m)
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    ctx=b.new_context(viewport={'width':390,'height':800},has_touch=True,is_mobile=True)
    def dev(name,role,pin=PIN):
        pg=ctx.new_page(); pg.add_init_script(f"window.HUB_NS='{name}_'"); pg.on('pageerror',lambda e:errs.append((name,str(e)))); pg.on('dialog',lambda d:d.accept('4:30') if d.type=='prompt' else d.accept())
        pg.goto(f'http://127.0.0.1:{PORT}/'); pg.fill('#lgName',name); pg.select_option('#lgRole',role); pg.fill('#lgPin',pin); pg.click('#lgGo'); return pg
    bad=dev('X','LIGHTS','0000'); bad.wait_for_timeout(1000); ok('PIN' in bad.inner_text('#lgErr'),'wrong PIN rejected: '+bad.inner_text('#lgErr'))
    sm=dev('Sam','SM'); pm=dev('Pat','PM'); li=dev('Lena','LIGHTS'); so=dev('Sol','SOUND')
    for pg in (sm,pm,li,so): pg.wait_for_selector('#app:not([hidden])',timeout=6000)
    sm.wait_for_timeout(600)
    # playhead
    sm.click('[data-tab=script]'); sm.wait_for_selector('.ln'); sm.locator('.ln').nth(2).click(); sm.wait_for_selector('#nPlay'); sm.click('#nPlay'); sm.wait_for_timeout(700)
    li.click('[data-tab=script]'); li.wait_for_timeout(500); ok(li.locator('.ln.cur').count()==1,'Lights follows SM playhead over the live channel')
    # timing + scenechg
    sm.click('[data-tab=time]'); sm.click('[data-show=start]'); sm.wait_for_timeout(2500)
    sm.click('[data-tab=script]'); sm.locator('.sc').nth(2).click(); sm.wait_for_selector('#nPlay'); sm.click('#nPlay'); sm.wait_for_timeout(700)
    pm.click('[data-tab=time]'); pm.wait_for_timeout(500)
    vis=pm.evaluate("()=>H.visits.map(v=>v.k)"); ok(len(vis)>=1,'timing visits shared: '+str(vis))
    pm.locator('[data-plan]').first.dispatch_event('click'); pm.wait_for_timeout(500); ok('4:30' in pm.inner_text('#t-time'),'PM planned time shared')
    # stand by / ready / go
    sm.click('[data-tab=now]'); sm.click('#bSb'); sm.wait_for_selector('#sbSend')
    for v in ('LIGHTS','SOUND'): sm.locator(f'#sheet input[value={v}]').check()
    sm.click('#sbSend'); sm.wait_for_timeout(600)
    ok(li.locator('#ov.on').count()==1 and 'STAND BY' in li.inner_text('#ov'),'Lights STAND BY overlay')
    li.click('#ov [data-a=ready]'); li.wait_for_timeout(600); ok('READY' in sm.inner_text('#t-now'),'SM sees READY')
    sm.click('#bGo'); sm.wait_for_selector('#goNow'); ok('not ready' in sm.inner_text('#sheet'),'GO warns')
    sm.click('#goNow'); sm.wait_for_timeout(600); ok('GO' in li.inner_text('#ov'),'GO reaches Lights')
    li.click('#ov [data-a=got]'); li.wait_for_timeout(300)
    # chat / alert / notes
    pm.click('[data-tab=chat]'); pm.fill('#cmText','Doors open in 5'); pm.click('#cmSend'); pm.wait_for_timeout(500)
    li.click('[data-tab=chat]'); li.wait_for_timeout(300); ok('Doors open in 5' in li.inner_text('#chatList'),'chat works')
    li.click('#composer [data-alert="Need help"]'); li.wait_for_timeout(500); ok(sm.locator('#ov.on').count()==1,'SM alerted')
    sm.click('#ov [data-a=got]'); pm.click('#ov [data-a=got]')
    li.click('[data-tab=script]'); li.wait_for_selector('.ln'); li.locator('.ln').nth(3).click(); li.wait_for_selector('#nText'); li.fill('#nText','Fade lights slower here'); li.click('#nSave'); li.wait_for_timeout(500)
    pm.click('[data-tab=notes]'); pm.click('[data-nf=all]'); pm.wait_for_timeout(300); ok('Fade lights slower' in pm.inner_text('#t-notes'),'note shared')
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
    sm.screenshot(path='/home/claude/work/shot_online.png')
    b.close()
srv.terminate()
print('page errors:',errs); print('ALL PASS' if all(res) else 'SOME FAILED')
