import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {JSDOM} from 'jsdom'

const file = name => readFileSync('dist/'+name,'utf8')
const wait = () => new Promise(resolve=>setTimeout(resolve,15))
const url = 'https://example.org/write'
const origin = 'https://example.org/*'
const ext = 'chrome-extension://kanga/'
const noop = ()=>{}
const event = () => ({addListener(fn){this.fire=fn}})

// Simulate the asynchronous browser APIs the built worker uses. Keep the same
// backing stores between worker launches to exercise close/reopen behavior.
function database() {
  const stores = {}
  const db = {
    createObjectStore(name) { stores[name]=new Map() },
    transaction() {
      const tx = {
        objectStore(name) {
          const data=stores[name]
          return {
            getAll:()=>read([...data.values()]),
            get:key=>read(data.get(key)),
            put:(value,key)=>data.set(key,structuredClone(value)),
            delete:key=>data.delete(key)
          }
        }
      }
      setTimeout(()=>tx.oncomplete?.(),0)
      return tx
    }
  }
  function read(result){
    const req={result:structuredClone(result)}
    queueMicrotask(()=>req.onsuccess())
    return req
  }
  return {open(){
    const req={result:db}
    queueMicrotask(()=>{if(!stores.entries)req.onupgradeneeded();req.onsuccess()})
    return req
  }}
}

function worker(indexedDB=database(), origins=new Set()) {
  const registered=[]
  const injections=[]
  const chrome={
    runtime:{id:'kanga',onMessage:event(),onInstalled:event(),openOptionsPage:noop},
    permissions:{
      getAll:async()=>({origins:[...origins]}),
      request:async p=>{for(const origin of p.origins) origins.add(origin);return true},
      remove:async p=>{for(const origin of p.origins) origins.delete(origin);return true},
      onAdded:event(),onRemoved:event()
    },
    tabs:{query:async()=>[{id:1,url}],sendMessage:async()=>{}},
    scripting:{
      getRegisteredContentScripts:async()=>registered,
      registerContentScripts:async arr=>registered.push(...arr),
      unregisterContentScripts:async()=>registered.pop(),
      updateContentScripts:async arr=>Object.assign(registered[0],arr[0]),
      executeScript:async p=>injections.push(p)
    }
  }
  vm.runInNewContext(file('worker.js'),{chrome, indexedDB, URL})
  const send=(request,from=ext+'practice.html')=>new Promise(resolve=>{
    chrome.runtime.onMessage.fire(request,{url:from},value=>resolve(structuredClone(value)))
  })
  return {chrome,send,registered,injections,origins}
}

function page(name, app) {
  const dom = new JSDOM(file(name+'.html'),{url:ext+name+'.html',runScripts:'outside-only'})
  const win = dom.window
  win.chrome={...app.chrome,runtime:{...app.chrome.runtime,sendMessage:m=>app.send(m,win.location.href)}}
  win.HTMLElement.prototype.scrollIntoView=noop
  win.eval(file(name+'.js'))
  return win
}

test('manifest, opt-in permission, popup injection and permission revocation',async()=>{
  const m=JSON.parse(file('manifest.json'))
  assert.ok(!m.host_permissions && !m.content_scripts)
  assert.equal(m.incognito,'not_allowed')
  const app=worker()
  const predict={op:'predict',before:'proj'}
  assert.deepEqual((await app.send(predict,url)).words,[])
  assert.ok((await app.send({op:'summary'},url)).error)
  const popup=page('popup',app)
  await wait()
  const button=popup.document.querySelector('#access')
  assert.equal(button.disabled,false)
  button.click()
  await wait()
  assert.deepEqual([...app.origins],[origin])
  assert.equal(app.registered[0].matches[0],origin)
  assert.equal(app.injections[0].files[0],'content.js')
  assert.equal((await app.send(predict,url)).words[0],'project')
  assert.deepEqual((await app.send(predict,'https://other.example/')).words,[])
  button.click()
  await wait()
  assert.equal(app.registered.length,0)
  assert.deepEqual((await app.send(predict,url)).words,[])
  popup.close()
})

test('popup recovers a missing all-site list on load and after permission changes',async()=>{
  const app=worker(database(),new Set([origin]))
  const send=app.send
  app.send=async (request,from)=>{
    const result=await send(request,from)
    if(request.op==='summary' || request.op==='refresh') delete result.allSiteGrants
    return result
  }
  const popup=page('popup',app)
  await wait()
  const doc=popup.document
  const all=doc.querySelector('#all-access')
  assert.equal(doc.querySelector('[role=alert]').textContent,'')
  assert.equal(doc.querySelector('#access').textContent,'Disable on this site')
  assert.equal(all.textContent,'Enable on all sites')
  all.click()
  await wait()
  assert.equal(doc.querySelector('[role=alert]').textContent,'')
  assert.equal(all.textContent,'Disable all-site access')
  all.click()
  await wait()
  assert.deepEqual([...app.origins],[origin])
  popup.close()
})

test('old worker replies preserve site controls and offer an extension reload',async()=>{
  const app=worker(database(),new Set([origin]))
  const send=app.send
  app.send=async (request,from)=>{
    const result=await send(request,from)
    if(request.op==='summary' || request.op==='refresh') {
      delete result.allSiteGrants
      delete result.excludedSites
    }
    return result
  }
  let reloaded=false
  app.chrome.runtime.reload=()=>{reloaded=true}
  const popup=page('popup',app)
  const practice=page('practice',app)
  practice.location.hash='settings'
  await wait()
  assert.equal(popup.document.querySelector('[role=alert]').textContent,'')
  assert.equal(popup.document.querySelector('#access').textContent,'Disable on this site')
  assert.equal(practice.document.querySelector('[role=alert]').textContent,'')
  assert.match(practice.document.querySelector('#sites').textContent,/example.org/)
  popup.document.querySelector('#all-access').click()
  assert.equal(reloaded,true)
  assert.deepEqual([...app.origins],[origin])
  popup.close()
  practice.close()
})

test('all-site access covers new hosts, honors persistent exceptions and restores per-site access',async()=>{
  const db=database()
  const app=worker(db,new Set([origin]))
  const predict={op:'predict',before:'proj'}
  const newSite='https://another.example/write'
  const popup=page('popup',app)
  await wait()
  assert.deepEqual((await app.send(predict,newSite)).words,[])

  popup.document.querySelector('#all-access').click()
  await wait()
  assert.deepEqual([...app.registered[0].matches],['http://*/*','https://*/*',origin])
  assert.equal((await app.send(predict,newSite)).words[0],'project')
  assert.equal((await app.send(predict,'http://another.example/write')).words[0],'project')
  assert.deepEqual((await app.send(predict,'file:///example.html')).words,[])

  popup.document.querySelector('#access').click()
  await wait()
  assert.deepEqual([...app.registered[0].excludeMatches],[origin])
  assert.deepEqual((await app.send(predict,url)).words,[])
  assert.equal((await app.send(predict,newSite)).words[0],'project')
  assert.deepEqual((await worker(db,app.origins).send(predict,url)).words,[])

  popup.document.querySelector('#access').click()
  await wait()
  assert.deepEqual([...app.registered[0].excludeMatches],[])
  assert.equal((await app.send(predict,url)).words[0],'project')

  popup.document.querySelector('#all-access').click()
  await wait()
  assert.deepEqual([...app.origins],[origin])
  assert.deepEqual([...app.registered[0].matches],[origin])
  assert.deepEqual((await app.send(predict,newSite)).words,[])
  assert.equal((await app.send(predict,url)).words[0],'project')
  popup.close()
})

test('declining all-site access leaves site permissions as they were',async()=>{
  const app=worker()
  app.chrome.permissions.request=async()=>false
  const popup=page('popup',app)
  await wait()
  const button=popup.document.querySelector('#all-access')
  button.click()
  await wait()
  assert.equal(button.disabled,false)
  assert.equal(button.textContent,'Enable on all sites')
  assert.equal(app.registered.length,0)
  assert.equal(app.injections.length,0)
  popup.close()
})

test('worker persists learning, handles pause and erases only learned data',async()=>{
  const db=database()
  const {send}=worker(db)
  const message={op:'learn',words:['kangalocal']}
  await Promise.all([send(message),send(message)])
  await send({op:'save',text:'Custom phrase'})
  await send({op:'change',key:'learning',value:false})
  await send(message)
  const next=worker(db)
  const summary=await next.send({op:'summary'})
  assert.equal(summary.settings.learning,false)
  assert.equal(summary.entries.find(e=>e.text==='kangalocal').count,2)
  assert.equal((await next.send({op:'predict',before:'kang'})).words[0],'kangalocal')
  await next.send({op:'clear'})
  assert.deepEqual((await next.send({op:'summary'})).entries.map(e=>e.text),['Custom phrase'])
  await next.send({op:'change',key:'enabled',value:false})
  assert.deepEqual((await next.send({op:'predict',before:'cus'})).words,[])
})

test('practice page samples, navigation and personal dictionary controls',async()=>{
  const app=worker()
  const win=page('practice',app)
  const doc=win.document
  await wait()
  assert.equal(doc.querySelector('#practice').hidden,false)
  doc.querySelector('.samples button').click()
  await wait()
  assert.equal(doc.querySelector('#editor').value,'Can you please ch')
  doc.querySelector('#clear').click()
  assert.equal(doc.querySelector('#editor').value,'')
  win.location.hash='dictionary'
  await wait()
  doc.querySelector('#phrase').value='Kanga weekly report'
  doc.querySelector('#add button').click()
  await wait()
  assert.match(doc.querySelector('#saved').textContent,/Kanga weekly report/)
  doc.querySelector('#saved button').click()
  await wait()
  assert.equal((await app.send({op:'summary'})).entries.length,0)
  win.close()
})

// jsdom has no user input device. Only the test harness marks simulated
// keypresses trusted, and captures the closed shadow root for assertions.
async function field(html, app=worker(), pageURL=url) {
  app.origins.add(new URL(pageURL).origin+'/*')
  await app.send({op:'refresh'})
  const win=new JSDOM(html,{url:pageURL,runScripts:'outside-only',pretendToBeVisual:true}).window
  const doc=win.document
  const element=doc.querySelector('textarea,input,[contenteditable]')
  const messages=[]
  const runtime={onMessage:event(),sendMessage:m=>{messages.push(m);return app.send(m,pageURL)}}
  win.chrome={runtime}
  const attach=win.HTMLElement.prototype.attachShadow
  let view
  win.HTMLElement.prototype.attachShadow=function(o){return view=attach.call(this,o)}
  const handlers={}
  const add=doc.addEventListener.bind(doc)
  doc.addEventListener=(type,fn,options)=>{
    if(type==='input'||type==='keydown') handlers[type]=fn
    add(type,fn,options)
  }
  win.eval(file('content.js'))
  await wait()
  element.focus()
  function type(data,inputType='insertText',isComposing=false){
    element.value+=data
    const ev=Object.create(win.InputEvent.prototype)
    Object.defineProperties(ev,Object.fromEntries(Object.entries({
      target:element,data,inputType,isComposing,isTrusted:true
    }).map(([k,value])=>[k,{value}])))
    return handlers.input(ev)
  }
  function key(key){
    let prevented=false
    handlers.keydown({key,isTrusted:true,preventDefault(){prevented=true},stopImmediatePropagation:noop})
    return prevented
  }
  return {app,win,messages,view,type,key,element,runtime,handlers}
}

test('typing shows three suggestions, cycles, accepts, dismisses and learns',async()=>{
  const {win,type,key,view,element,messages}=await field('<textarea style="font:16px Arial"></textarea>')
  for(const c of 'hel') await type(c)
  assert.equal(view.querySelectorAll('button').length,3)
  assert.equal(view.querySelector('span').textContent,'lo')
  assert.equal(key('ArrowDown'),true)
  assert.equal(key('Tab'),true)
  assert.equal(element.value,'help')
  assert.equal(key('Tab'),false)
  for(const c of ' proj') await type(c)
  assert.equal(key('Escape'),true)
  await type(' ')
  assert.equal(key('Tab'),false)
  assert.deepEqual([...messages.find(m=>m.op==='learn').words],['proj'])
  win.close()
})

test('mail subjects and message bodies support completion even with browser autofill off',async()=>{
  for(const html of [
    '<form><input name="subjectbox" aria-label="Subject" autocomplete="off"><input type=email name=to></form>',
    '<label for="emailSubject">Email subject</label><input id="emailSubject" autocomplete="off">',
    '<input placeholder="Add a subject" autocomplete="off">',
    '<textarea aria-label="Email body" autocomplete="off"></textarea>'
  ]) {
    const {win,type,key,element}=await field(html,worker(),'https://mail.google.com/mail/u/0/')
    for(const c of 'proj') await type(c)
    assert.equal(key('Tab'),true,html)
    assert.equal(element.value,'project')
    win.close()
  }
})

test('ordinary fields with browser autofill off still support completion',async()=>{
  for(const html of ['<input autocomplete="off">','<textarea placeholder="Ask anything" autocomplete="off"></textarea>']) {
    const {win,type,key,element}=await field(html)
    for(const c of 'proj') await type(c)
    assert.equal(key('Tab'),true,html)
    assert.equal(element.value,'project')
    win.close()
  }
})

test('sensitive and disabled fields never submit typing data',async()=>{
  for(const html of ['<input type=password>','<input type=email>','<input autocomplete=one-time-code>',
    '<input autocomplete=cc-number>','<input aria-label="Debit card">','<form><input><input type=password></form>',
    '<input name="user_name">','<input placeholder="User ID">','<input name="loginId">',
    '<input name="pass">','<input name="loginfmt">','<input aria-label="Enter OTP1">',
    '<input placeholder="you@example.com">','<input name="userId" placeholder="Email subject">',
    '<input aria-labelledby="hint"><span id="hint">Sign in</span>',
    '<label for="user">Username</label><input id="user">','<input name="identifier">',
    '<input aria-label="Email address">','<input name="email" placeholder="Subject">',
    '<input name="to">','<textarea aria-label="Cc"></textarea>','<input placeholder="Bcc">',
    '<input name="recipients">','<input autocomplete="current-password" placeholder="Subject">',
    '<input name="clientSecret">','<input name="otpCode">','<input name="password" type="text">',
    '<input name="cardNumber">','<input aria-label="Security code">','<input name="recovery_phrase">',
    '<form action="/sign-in"><input type="text"></form>','<form id="checkout"><input placeholder="Subject"></form>',
    '<input type=search>','<input name="q">','<input name="query">','<input class="searchBox">',
    '<input enterkeyhint="search">','<input role="searchbox">','<input inputmode="search">',
    '<form role="search"><textarea></textarea></form>','<form action="/search"><input></form>',
    '<textarea aria-label="Search messages"></textarea>','<input placeholder="Search by subject" autocomplete="off">',
    '<input name="subject" type="password">',
    '<textarea data-kanga-ignore></textarea>','<input name="api_key">','<input readonly>']) {
    const {win,type,messages}=await field(html)
    await type('a')
    await type(' ')
    assert.deepEqual(messages.map(m=>m.op),['status'],html)
    win.close()
  }
})

test('search sites stay inactive with all-site permission, including unlabelled editors',async()=>{
  for(const host of ['www.google.co.in','www.google.com','bing.com','duckduckgo.com','search.yahoo.com','search.brave.com']) {
    const app=worker(database(),new Set(['https://*/*']))
    const pageURL='https://'+host+'/search'
    const {win,handlers,messages}=await field('<textarea></textarea>',app,pageURL)
    assert.equal(handlers.input,undefined,host)
    assert.deepEqual(messages,[],host)
    assert.equal((await app.send({op:'status'},pageURL)).enabled,false,host)
    win.close()
  }
})

test('a field switching from writing to credentials drops the suggestion and typing history',async()=>{
  const {win,type,key,element,messages,view}=await field('<input name="subject">')
  for(const c of 'proj') await type(c)
  assert.equal(view.querySelector('aside').hidden,false)
  element.name='username'
  const before=messages.length
  await type('x')
  await type(' ')
  assert.equal(key('Tab'),false)
  assert.equal(view.querySelector('aside').hidden,true)
  assert.equal(messages.length,before)
  win.close()
})

test('an inline email address interrupts learning and predictions until the next word',async()=>{
  const {win,type,messages,view}=await field('<textarea aria-label="Message body"></textarea>')
  for(const c of 'first.last@') await type(c)
  const start=messages.length
  for(const c of 'example.org ') await type(c)
  assert.equal(messages.length,start)
  assert.equal(view.querySelector('aside').hidden,true)
  for(const c of 'proj') await type(c)
  assert.equal(view.querySelector('button').textContent,'project')
  assert.equal(messages.at(-1).before,'proj')
  assert.ok(!messages.some(m=>m.op==='learn' || m.before?.includes('@')))
  await type('.')
  await type(' ')
  assert.deepEqual([...messages.find(m=>m.op==='learn').words],['proj'])
  win.close()
})

test('paste, composition, untrusted events, and revoked access are ignored',async()=>{
  const {win,app,type,element,runtime,messages}=await field('<input>')
  await type('something pasted','insertFromPaste')
  await type('x','insertText',true)
  element.dispatchEvent(new win.InputEvent('input',{data:'a',inputType:'insertText',bubbles:true}))
  app.origins.clear()
  await app.send({op:'refresh'})
  runtime.onMessage.fire({op:'status'})
  await wait()
  await type('k')
  assert.deepEqual(messages.map(m=>m.op),['status','status'])
  win.close()
})

test('completion inside a sentence preserves following text and hides ghost text',async()=>{
  const {win,type,key,element,view}=await field('<input value=" today">')
  element.value='hel today'
  element.setSelectionRange(3,3)
  await type('')
  assert.equal(view.querySelector('span').hidden,true)
  assert.equal(key('Tab'),true)
  assert.equal(element.value,'hello today')
  win.close()
})

test('rich text uses a collapsed range, inserts only the missing suffix and keeps formatting',async()=>{
  const {win,type,key,element}=await field('<div tabindex="0" contenteditable="true"><b>proj</b></div>')
  Object.defineProperty(element,'isContentEditable',{value:true})
  win.Range.prototype.getBoundingClientRect=()=>({left:0,top:0,height:20})
  win.getSelection().collapse(element.firstChild.firstChild,4)
  element.value=''
  win.document.execCommand=(name,ui,text)=>{
    assert.equal(name,'insertText')
    const range=win.getSelection().getRangeAt(0)
    range.insertNode(win.document.createTextNode(text))
    return true
  }
  await type('j')
  assert.equal(key('Tab'),true)
  assert.equal(element.innerHTML,'<b>project</b>')
  win.close()
})

test('accepting stale suggestions and learning partial pasted words are prevented',async()=>{
  const {win,type,key,element,messages}=await field('<input>')
  await type('p')
  element.value='elsewhere'
  assert.equal(key('Tab'),false)
  await type('prefix','insertFromPaste')
  for(const c of 'tail ') await type(c)
  assert.ok(!messages.some(m=>m.op==='learn'))
  win.close()
})
