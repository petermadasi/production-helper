# Guards against stray braces in the hub stylesheet (a stray "}" silently disables the next CSS rule).
import re, os
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s=open(os.path.join(R,'src/hub_src.html')).read()
css=re.sub(r'/\*.*?\*/','',s[s.index('<style>')+7:s.index('</style>')],flags=re.S)
d=0
for i,ch in enumerate(css):
    d+=ch=='{'; d-=ch=='}'
    assert d>=0, 'stray } near: '+css[max(0,i-80):i+20]
assert d==0, 'unclosed {'
print('PASS css braces balanced')
