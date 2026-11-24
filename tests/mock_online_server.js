// tests only: serves the online hub page and stand-ins for /api/token and /api/script
const http=require('http'),fs=require('fs');
const [,, port, pageFile, scriptFile]=process.argv;
http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x');
  if(u.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html'});return res.end(fs.readFileSync(pageFile))}
  if(u.pathname==='/api/token'){if(u.searchParams.get('pin')!=='4321'){res.writeHead(401);return res.end('no')}res.writeHead(200);return res.end('tok')}
  if(u.pathname==='/api/script'){if(u.searchParams.get('pin')!=='4321'){res.writeHead(401);return res.end('no')}res.writeHead(200,{'Content-Type':'application/json'});return res.end(fs.readFileSync(scriptFile))}
  res.writeHead(404);res.end();
}).listen(+port);
