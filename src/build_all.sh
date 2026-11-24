#!/bin/sh
# rebuild hub.html (laptop), web/public/index.html (online/Ably), the player; refresh the test dir
cd /home/claude/work
python3 - <<'P'
s=open('hub_src.html').read();q=open('qrcode.js').read().replace('</script','<\\/script')
open('hub.html','w').write(s.replace('/*QR*/',q).replace('<!--ABLYLIBS-->',''))
ably=open('ably-device.min.js').read().replace('</script','<\\/script');core=open('core.js').read().replace('</script','<\\/script')
libs="<script>window.HUB_MODE='ably'</script>\n<script>"+ably+"</script>\n<script>"+core+"</script>"
open('web/public/index.html','w').write(s.replace('/*QR*/',q).replace('<!--ABLYLIBS-->',libs))
t=open('template.html').read();c=open('cues.json').read();sc=open('script_linked.json').read()
open('HBCC_Cue_Player.html','w').write(t.replace('/*CUES*/[]',c.strip(),1).replace('/*SCRIPT*/{}',sc.strip().replace('</','<\\/'),1))
P
rm -rf /tmp/srv; mkdir /tmp/srv; cp show_server.js core.js hub.html HBCC_Cue_Player.html script_linked.json /tmp/srv/
