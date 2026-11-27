(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.ChapterHistory=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  function copy(value){return JSON.parse(JSON.stringify(value));}
  function id(){return typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);}
  function same(a,b){return JSON.stringify(a)===JSON.stringify(b);}
  function localKey(source){var hash=14695981039346656037n;for(var i=0;i<source.length;i++){hash^=BigInt(source.charCodeAt(i));hash=BigInt.asUintN(64,hash*1099511628211n);}return 'local-'+hash.toString(16);}
  function safeState(state){
    if(!state||!Array.isArray(state.pages)||!Array.isArray(state.reviews)||state.pages.length>10000)throw new Error('Invalid chapter history state.');
    var keys=new Set(),pages=state.pages.map(function(p){
      if(!p||typeof p.key!=='string'||!p.key||p.key.length>128||keys.has(p.key)||typeof p.name!=='string'||!p.name||p.name.length>255||/[\\/\u0000]/.test(p.name)||p.name==='.'||p.name==='..'||['auto','cover','single','start','paired'].indexOf(p.mode)<0)throw new Error('Invalid page in history backup.');
      keys.add(p.key);return {key:p.key,name:p.name,mode:p.mode};
    });
    var reviews=state.reviews.map(function(r){if(!r||!Array.isArray(r.pages)||r.pages.length!==2||r.pages[0]===r.pages[1]||!r.pages.every(function(k){return keys.has(k);})||['join','confirmed','separate'].indexOf(r.kind)<0)throw new Error('Invalid spread in history backup.');return {pages:r.pages.slice(),kind:r.kind};});
    return {pages:pages,reviews:reviews};
  }
  function safeRecord(r){
    if(!r||r.version!==1||typeof r.id!=='string'||!r.id||typeof r.chapter!=='string'||typeof r.title!=='string'||typeof r.label!=='string'||typeof r.kind!=='string'||!Number.isFinite(Date.parse(r.time)))throw new Error('Invalid history record.');
    return {version:1,id:r.id,chapter:r.chapter,title:r.title,kind:r.kind,label:r.label,time:r.time,before:safeState(r.before),after:safeState(r.after)};
  }
  function changes(before,after){
    var out=[],old=new Map(before.pages.map(function(p,i){return [p.key,{page:p,index:i}];}));
    after.pages.forEach(function(p,i){var prior=old.get(p.key);if(!prior){out.push('Added '+p.name);return;}
      if(prior.page.name!==p.name)out.push('Rename: '+prior.page.name+' → '+p.name);
      if(prior.page.mode!==p.mode)out.push(p.name+': '+prior.page.mode+' → '+p.mode);
    });
    if(!same(before.pages.map(function(p){return p.key;}),after.pages.map(function(p){return p.key;})))out.push('Order: '+before.pages.map(function(p){return p.name;}).join(' · ')+' → '+after.pages.map(function(p){return p.name;}).join(' · '));
    if(!same(before.reviews,after.reviews)){
      var prior=new Map(before.reviews.map(function(r){return [JSON.stringify(r.pages),r.kind];}));
      var next=new Map(after.reviews.map(function(r){return [JSON.stringify(r.pages),r.kind];}));
      var names=new Map(before.pages.concat(after.pages).map(function(p){return [p.key,p.name];}));
      new Set(Array.from(prior.keys()).concat(Array.from(next.keys()))).forEach(function(key){if(prior.get(key)!==next.get(key))out.push(JSON.parse(key).map(function(k){return names.get(k)||k;}).join(' + ')+': '+(prior.get(key)||'automatic')+' → '+(next.get(key)||'automatic'));});
    }
    return out;
  }
  function Store(options){
    this.options=options||{};this.records=[];this.pending=[];this.loaded=false;this.error='';this.path='';this.queue=Promise.resolve();
    this.load();
  }
  Store.prototype.load=function(){
    var self=this;
    this.ready=(async function(){
      if(self.options.read){var saved=await self.options.read();self.path=saved.path||'';self.records=(saved.text||'').split(/\r?\n/).filter(function(line){return line.trim();}).map(function(line){try{return safeRecord(JSON.parse(line));}catch(_){return null;}}).filter(Boolean);}
      else if(self.options.storage){var saved=self.options.storage.getItem('manga-edit-history-v1');if(saved)self.records=JSON.parse(saved);}
      var seen=new Set();self.records=self.records.filter(function(r){if(seen.has(r.id))return false;seen.add(r.id);return true;}).sort(function(a,b){return Date.parse(a.time)-Date.parse(b.time);});
      self.error='';self.loaded=true;return self;
    })().catch(function(error){self.error=String(error.message||error);if(self.options.onError)self.options.onError(error);throw error;});
    this.ready.catch(function(){});return this.ready;
  };
  Store.prototype.append=function(chapter,title,kind,label,before,after){
    if(same(before,after)&&kind==='change')return null;
    var description=changes(before,after)[0]||'Chapter settings';
    var record={version:1,id:id(),chapter:chapter,title:title,kind:kind,label:label||(description.indexOf('Order: ')===0?'Reordered pages':description.length>120?description.slice(0,117)+'…':description),time:new Date().toISOString(),before:copy(before),after:copy(after)};
    this.records.push(record);this.pending.push(record);this.persist();return record;
  };
  Store.prototype.persist=function(){
    var self=this;
    this.queue=this.queue.catch(function(){}).then(async function(){
      while(self.pending.length){
        if(self.options.append)await self.options.append(JSON.stringify(self.pending[0]));
        else if(self.options.storage)self.options.storage.setItem('manga-edit-history-v1',JSON.stringify(self.records));
        self.pending.shift();
      }
      self.error='';
    }).catch(function(error){self.error=String(error.message||error);if(self.options.onError)self.options.onError(error);throw error;});
    this.queue.catch(function(){});return this.queue;
  };
  Store.prototype.flush=async function(){await this.ready;await this.persist();if(this.error)throw new Error(this.error);};
  Store.prototype.list=function(chapter){return this.records.filter(function(r){return r.chapter===chapter;});};
  Store.prototype.bind=function(chapter,title,pages,reviews){
    var commits=this.list(chapter).filter(function(r){return r.kind==='commit'||r.kind==='baseline';});
    var prior=commits.length?commits[commits.length-1].after.pages:[];
    var keys=pages.map(function(p){var found=prior.find(function(old){return old.name===p.name;});return p.key||(found&&found.key)||id();});
    var state={pages:pages.map(function(p,i){return {key:keys[i],name:p.name,mode:p.mode||'auto'};}),reviews:[]};
    Object.keys(reviews||{}).sort().forEach(function(key){try{var pair=JSON.parse(key);if(pair.length===2&&pair.every(function(i){return keys[i];}))state.reviews.push({pages:pair.map(function(i){return keys[i];}),kind:reviews[key]});}catch(_){}});
    state.reviews.sort(function(a,b){return JSON.stringify(a.pages).localeCompare(JSON.stringify(b.pages));});
    if(!commits.length||!same(commits[commits.length-1].after,state))this.append(chapter,title,'baseline','Opened saved chapter',state,state);
    return {chapter:chapter,title:title,current:copy(state),keys:keys};
  };
  Store.prototype.record=function(session,state,label,kind){var record=this.append(session.chapter,session.title,kind||'change',label,session.current,state);session.current=copy(state);return record;};
  Store.prototype.export=function(){return JSON.stringify({version:1,exported:new Date().toISOString(),records:this.records},null,2);};
  Store.prototype.import=async function(text){
    await this.ready;if(text.length>25000000)throw new Error('History backup is too large.');
    var backup=JSON.parse(text);if(!backup||backup.version!==1||!Array.isArray(backup.records))throw new Error('Choose an exported chapter history JSON file.');
    var records=backup.records.map(safeRecord),seen=new Set(this.records.map(function(r){return r.id;})),added=0,self=this;
    records.forEach(function(r){if(seen.has(r.id))return;seen.add(r.id);self.records.push(r);self.pending.push(r);added++;});
    this.records.sort(function(a,b){return Date.parse(a.time)-Date.parse(b.time);});
    await this.flush();return added;
  };
  function compatible(current,target){var a=current.pages.map(function(p){return p.key;}).sort(),b=target.pages.map(function(p){return p.key;}).sort();return a.length===new Set(a).size&&b.length===new Set(b).size&&same(a,b);}
  function undo(current,before,after){
    var state=copy(current),problems=[];
    if(!compatible(current,before)||!compatible(current,after))return {state:state,problems:['The set of pages has changed.']};
    var old=new Map(before.pages.map(function(p){return [p.key,p];})),next=new Map(after.pages.map(function(p){return [p.key,p];}));
    state.pages.forEach(function(p){['name','mode'].forEach(function(field){var a=old.get(p.key)[field],b=next.get(p.key)[field];if(a===b)return;if(p[field]!==a&&p[field]!==b)problems.push(p.name+': '+(field==='name'?'filename':'display setting')+' changed again after this step.');else p[field]=a;});});
    var beforeOrder=before.pages.map(function(p){return p.key;}),afterOrder=after.pages.map(function(p){return p.key;}),currentOrder=current.pages.map(function(p){return p.key;});
    if(!same(beforeOrder,afterOrder)){
      if(!same(currentOrder,beforeOrder)&&!same(currentOrder,afterOrder))problems.push('Page order changed again after this step.');
      else {var pages=new Map(state.pages.map(function(p){return [p.key,p];}));state.pages=beforeOrder.map(function(key){return pages.get(key);});}
    }
    var prior=new Map(before.reviews.map(function(r){return [JSON.stringify(r.pages),r.kind];})),later=new Map(after.reviews.map(function(r){return [JSON.stringify(r.pages),r.kind];})),reviews=new Map(current.reviews.map(function(r){return [JSON.stringify(r.pages),r.kind];}));
    new Set(Array.from(prior.keys()).concat(Array.from(later.keys()))).forEach(function(key){var a=prior.get(key),b=later.get(key),value=reviews.get(key);if(a===b)return;if(value!==a&&value!==b)problems.push('Spread review changed again after this step.');else if(a)reviews.set(key,a);else reviews.delete(key);});
    state.reviews=Array.from(reviews,function(pair){return {pages:JSON.parse(pair[0]),kind:pair[1]};}).sort(function(a,b){return JSON.stringify(a.pages).localeCompare(JSON.stringify(b.pages));});
    if(new Set(state.pages.map(function(p){return p.name;})).size!==state.pages.length)problems.push('Undo would give two pages the same filename.');
    return {state:problems.length?copy(current):state,problems:problems};
  }
  return {Store:Store,changes:changes,compatible:compatible,copy:copy,localKey:localKey,undo:undo};
});
