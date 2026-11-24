const crypto=require('crypto');process.env.ABLY_API_KEY='app123.key456:SECRETVALUE';process.env.SHOW_PIN='4321';
const tok=require('./web/api/token.js'),scr=require('./web/api/script.js');
function run(h,q){return new Promise(r=>{const res={h:{},setHeader(k,v){this.h[k]=v},status(c){this.c=c;return this},send(b){r({c:this.c,b,h:this.h})},json(b){r({c:this.c,b:JSON.stringify(b).length,h:this.h})}};h({query:q},res)})}
(async()=>{
 let r=await run(tok,{pin:'0000',cid:'abc'});console.log('bad pin',r.c);
 r=await run(tok,{pin:'4321',cid:'abc'});console.log('ok',r.c,r.h['Content-Type']);
 const [h,c,s]=r.b.split('.');const hh=JSON.parse(Buffer.from(h,'base64url')),cc=JSON.parse(Buffer.from(c,'base64url'));
 const exp=crypto.createHmac('sha256','SECRETVALUE').update(h+'.'+c).digest('base64url');
 console.log('kid',hh.kid,'sig ok',s===exp,'clientId',cc['x-ably-clientId'],'cap',cc['x-ably-capability'],'ttl',cc.exp-cc.iat);
 r=await run(tok,{pin:'4321'});console.log('no cid',r.c);
 r=await run(scr,{pin:'4321'});console.log('script',r.c,r.b>1000);r=await run(scr,{pin:'x'});console.log('script bad',r.c);
})();
