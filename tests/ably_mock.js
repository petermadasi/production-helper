/* Minimal stand-in for the Ably browser SDK, for tests only. Pages in one browser context share
   messages through localStorage (history) and BroadcastChannel (live), like separate devices on one channel. */
(function(){
  const LS=localStorage;
  class Chan{
    constructor(name){this.name=name;this.subs=[];this.bc=new BroadcastChannel('mockably:'+name);this.persist=name==='hbcc:show';
      this.bc.onmessage=e=>this.subs.forEach(f=>f(e.data));}
    store(){return JSON.parse(LS.getItem('mockably:'+this.name)||'[]')}
    subscribe(f){this.subs.push(f)}
    async attach(){this.attachIdx=this.store().length}
    async history(o){
      if(o&&o.untilAttach&&o.direction==='forwards')throw new Error('Cannot use direction=forwards with untilAttach');
      let items=this.store();if(o&&o.untilAttach)items=items.slice(0,this.attachIdx);
      if(!o||o.direction!=='forwards')items=items.slice().reverse();   // real Ably default: newest first
      return {items,hasNext:()=>false,next:async()=>null};
    }
    async publish(name,data){
      const n=+(LS.getItem('mockably:seq')||0)+1;LS.setItem('mockably:seq',n);
      const m={id:'a'+n,name,data:JSON.parse(JSON.stringify(data)),timestamp:Date.now()};
      window.__pubCount=(window.__pubCount||0)+1;(window.__pubByCh=window.__pubByCh||{})[this.name]=((window.__pubByCh||{})[this.name]||0)+1;
      if(this.persist){const s=this.store();s.push(m);LS.setItem('mockably:'+this.name,JSON.stringify(s))}
      this.bc.postMessage(m);setTimeout(()=>this.subs.forEach(f=>f(m)),0);
    }
  }
  class Realtime{
    constructor(o){this.o=o;this.chs={};this.connection={state:'connecting',_h:[],on:(ev,cb)=>{(Array.isArray(ev)?ev:[ev]).forEach(e=>this.connection._h.push([e,cb]))}};
      this.channels={get:n=>this.chs[n]||(this.chs[n]=new Chan(n))};
      setTimeout(()=>{this.connection.state='connected';this.connection._h.filter(h=>h[0]==='connected').forEach(h=>h[1]())},20);}
    async time(){return Date.now()}
    close(){this.connection.state='closed'}
  }
  window.AblyDevice={createClient:o=>new Realtime(o)};
})();
