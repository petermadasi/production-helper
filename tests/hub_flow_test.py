import subprocess, time, json, urllib.request, sys
from playwright.sync_api import sync_playwright
PORT=8791; PIN='4321'
def start():
    return subprocess.Popen(['node','/tmp/srv/show_server.js',str(PORT),'--pin',PIN],stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
import os
for f in os.listdir('/tmp/srv'):
    if f.startswith('show_'): os.remove('/tmp/srv/'+f) if f!='show_server.js' else None
srv=start(); time.sleep(1)
def get(p):
    return urllib.request.urlopen(f'http://127.0.0.1:{PORT}{p}').read().decode()
ok=lambda c,m: print(('PASS ' if c else 'FAIL ')+m)
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    def dev(name,role,pin=PIN,w=390,h=800):
        c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=True)
        pg=c.new_page(); pg.on('pageerror',lambda e:errs.append((name,str(e)))); pg.on('dialog',lambda d:d.accept('4:30') if d.type=='prompt' else d.accept())
        pg.goto(f'http://127.0.0.1:{PORT}/hub')
        pg.fill('#lgName',name); pg.select_option('#lgRole',role); pg.fill('#lgPin',pin); pg.click('#lgGo')
        return pg
    bad=dev('X','LIGHTS',pin='9999'); bad.wait_for_timeout(1200)
    ok('PIN' in bad.inner_text('#lgErr') or 'not' in bad.inner_text('#lgErr'),'wrong PIN rejected: '+bad.inner_text('#lgErr'))
    sm=dev('Sam','SM'); pm=dev('Pat','PM'); li=dev('Lena','LIGHTS'); so=dev('Sol','SOUND')
    for pg in (sm,pm,li,so): pg.wait_for_selector('#app:not([hidden])',timeout=5000)
    sm.wait_for_timeout(800)
    ok(len(json.loads(get(f'/state?pin={PIN}'))['fired'])==0,'state ok')
    # SM sets playhead from script
    sm.click('[data-tab=script]'); sm.wait_for_selector('.ln')
    sm.locator('.ln').nth(2).click(); sm.wait_for_selector('#nPlay'); sm.click('#nPlay'); sm.wait_for_timeout(500)
    ok(json.loads(get(f'/state?pin={PIN}'))['pos']>=0,'SM set playhead from phone')
    li.wait_for_timeout(300); li.click('[data-tab=script]'); li.wait_for_timeout(400)
    ok(li.locator('.ln.cur').count()==1,'lights view follows playhead')
    # timing
    sm.click('[data-tab=time]'); sm.click('[data-show=start]'); sm.wait_for_timeout(2600)
    sm.click('[data-tab=script]'); sm.locator('.sc').nth(2).click(); sm.wait_for_timeout(100)
    sm.wait_for_selector('#nPlay'); sm.click('#nPlay'); sm.wait_for_timeout(400)
    sm.click('[data-tab=time]'); sm.wait_for_timeout(500)
    txt=sm.inner_text('#t-time'); ok('Running time' in txt and any(r.inner_text().strip().find(':')>0 for r in sm.locator('tr.cur').all()),'timing table has current scene')
    # PM plan edit
    pm.click('[data-tab=time]'); pm.locator('[data-plan]').first.click(); pm.wait_for_timeout(500)
    ok('4:30' in pm.inner_text('#t-time'),'PM set planned time 4:30')
    # stand by flow
    sm.click('[data-tab=now]'); sm.click('#bSb'); sm.wait_for_selector('#sbSend')
    for v in ('LIGHTS','SOUND'):
        sm.locator(f'#sheet input[value={v}]').check()
    sm.click('#sbSend'); sm.wait_for_timeout(600)
    ok(li.locator('#ov.on').count()==1 and 'STAND BY' in li.inner_text('#ov'),'Lights gets STAND BY overlay')
    ok(pm.locator('#ov.on').count()==0,'PM not alerted by team stand-by')
    li.click('#ov [data-a=ready]'); li.wait_for_timeout(500)
    sm.wait_for_timeout(300)
    ok('READY' in sm.inner_text('#t-now'),'SM sees Lights READY')
    sm.screenshot(path='shot_hub_now.png')
    sm.click('#bGo'); sm.wait_for_selector('#goNow'); ok('not ready' in sm.inner_text('#sheet'),'GO warns Sound not ready')
    sm.click('#goNow'); sm.wait_for_timeout(600)
    ok('GO' in li.inner_text('#ov'),'Lights gets GO overlay'); ok(so.locator('#ov.on').count()==1,'Sound (stand-by pending) gets overlays')
    li.click('#ov [data-a=got]'); li.wait_for_timeout(300); ok(li.locator('#ov.on').count()==0,'Lights overlay cleared')
    # chat
    pm.click('[data-tab=chat]'); pm.fill('#cmText','Doors open in 5'); pm.click('#cmSend'); pm.wait_for_timeout(500)
    li.click('[data-tab=chat]'); li.wait_for_timeout(300)
    ok('Doors open in 5' in li.inner_text('#chatList'),'chat message reaches Lights')
    li.click('#composer [data-alert="Need help"]'); li.wait_for_timeout(500)
    ok(sm.locator('#ov.on').count()==1 and 'Need help' in sm.inner_text('#ov'),'SM alerted by Lights help')
    ok('Need help' not in so.inner_text('#chatList'),'Sound does not see Lights alert')
    sm.click('#ov [data-a=got]')
    ok(pm.locator('#ov.on').count()==1,'PM also alerted by Lights help'); pm.click('#ov [data-a=got]')
    # notes
    li.click('[data-tab=script]'); li.wait_for_selector('.ln'); li.locator('.ln').nth(3).click(); li.wait_for_selector('#nText')
    li.fill('#nText','Fade lights slower here'); li.click('#nSave'); li.wait_for_timeout(500)
    pm.click('[data-tab=notes]'); pm.click('[data-nf=all]'); pm.wait_for_timeout(300)
    ok('Fade lights slower' in pm.inner_text('#t-notes'),'PM sees Lights note')
    pm.locator('[data-nd]').first.click(); pm.wait_for_timeout(400); ok('Reopen' in pm.inner_text('#t-notes'),'note marked done')
    # board / readiness
    li.click('[data-tab=now]'); li.click('[data-st=ready]'); li.wait_for_timeout(400)
    pm.click('[data-tab=board]'); pm.wait_for_timeout(300); ok('Ready' in pm.inner_text('#t-board'),'board shows status')
    pm.screenshot(path='shot_hub_board.png'); sm.click('[data-tab=chat]'); sm.screenshot(path='shot_hub_chat.png')
    # PM scene highlight
    pm.click('[data-tab=script]'); pm.locator('.sc').nth(4).click(); pm.wait_for_timeout(400)
    li.click('[data-tab=script]'); li.wait_for_timeout(300); ok(li.locator('.sc.hl').count()==1,'PM highlight visible to Lights')
    pm.screenshot(path='shot_hub_script.png')
    # report
    rep=get(f'/report?pin={PIN}'); ok('Fade lights slower' in rep and 'STAND BY' in rep,'report content')
    try: urllib.request.urlopen(f'http://127.0.0.1:{PORT}/report'); ok(False,'report without PIN blocked')
    except Exception as e: ok('401' in str(e),'report without PIN blocked')
    # player banner
    pc=b.new_context(viewport={'width':1200,'height':800}); pl=pc.new_page(); pl.on('pageerror',lambda e:errs.append(('player',str(e))))
    pl.goto(f'http://127.0.0.1:{PORT}/?pin={PIN}'); pl.wait_for_timeout(800)
    pl.evaluate("()=>{const S=__hbcc.S;S.role='SOUND';S.name='Sound laptop';localStorage.setItem('hbccS',JSON.stringify(S))}"); pl.reload(); pl.wait_for_timeout(1200)
    ok('connected' in pl.inner_text('#pSync'),'player connects with PIN: '+pl.inner_text('#pSync'))
    sm.click('[data-tab=now]'); sm.click('button[data-call="HOLD"]'); sm.wait_for_timeout(800)
    ok(pl.locator('#callBar.on').count()==1 and 'Hold' in pl.inner_text('#callBar').title() or 'HOLD' in pl.inner_text('#callBar'),'player shows HOLD banner')
    pl.screenshot(path='shot_player_call.png'); pl.click('#callBar [data-ack]'); pl.wait_for_timeout(500)
    st=json.loads(get(f'/export?pin={PIN}')); last=[m for m in st['messages'] if m['text']=='HOLD'][-1]
    ok(any(a['role']=='SOUND' for a in last['acks'].values()),'player ack recorded on server')
    # persistence
    srv.terminate(); srv.wait(); time.sleep(.5); srv=start(); time.sleep(1)
    st2=json.loads(get(f'/export?pin={PIN}')); ok(len(st2['messages'])>=5 and len(st2['notes'])==1 and st2['plan'],'data survived restart')
    ok(st2['pin']==PIN,'pin kept')
    b.close()
srv.terminate()
print('page errors:',errs)
