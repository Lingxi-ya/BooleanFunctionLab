(async()=>{
 const info={checks:[]}
 const check=(v,label)=>{if(!v)throw Error(label);info.checks.push(label)}
 const pause=ms=>new Promise(r=>setTimeout(r,ms))
 try{
   await pause(300)
   const bf=window.bfDesktop, v=window.vbfDesktop, ms=window.mspaceDesktop
   check(!!bf && !!v && !!ms,'bridge')
   check(document.querySelectorAll('.sidebar-nav button').length===5,'pages')
   info.folders={}
   for(const mode of ['scalar','vector','mspace']){
     const old=await bf.outputFolder(mode,'read')
     const pick=await bf.outputFolder(mode,'pick')
     check(!pick.problem&&pick.folder,mode+' folder')
     info.folders[mode]={folder:pick.folder,restored:old.folder===pick.folder}
   }
   const [csv,raw,large]=await bf.pickFiles(2)
   check((await bf.inspect({input:csv})).n===2,'CSV')
   check((await bf.inspect({input:raw})).n===3,'BIN')
   check((await bf.inspect({input:large})).ok,'large')
   check(!(await bf.inspect({text:'001'})).ok,'invalid')
   const r=await bf.run({input:csv,metrics:['balance','degree','walsh_dist','ea'],outputDir:info.folders.scalar.folder})
   check(r.ok && r.results[0].value==='满足' && r.transformedResults.length===3,'scalar '+(r.error||''))
   const cross=await bf.run({text:'x1+x2',text2:'0x6',metrics:['crosscorr_dist']})
   check(cross.ok && cross.results[0].counts.length===2,'cross '+(cross.error||''))
   const b=await bf.run({input:raw,metrics:[]})
   check(b.ok && b.inputs[0].n===3,'unpack '+(b.error||''))
   const t=await v.analyze({text:'[0,2,1,3]',metrics:['balance','image_size'],ddt:true,lat:true,outputDir:info.folders.vector.folder})
   check(t.ok && t.files.length===4,'vector '+(t.error||''))
   const m=await ms.run({input:r.files[0],radix:'bin',outputDir:info.folders.mspace.folder})
   check(m.ok && m.rows[0].count==='3','counter '+(m.error||''))
   const a=await ms.run({text:'x1+x2',radix:'auto'})
   check(a.ok && a.rows[0].count==='3','ANF '+(a.error||''))
   const pending=ms.run({input:large,radix:'bin'})
   check(!(await ms.run({text:'0110'})).ok,'duplicate refused')
   check(await ms.cancel() && (await pending).error.includes('中止'),'cancel')
   check((await ms.run({text:'01',radix:'bin'})).ok,'restart')
   info.reports=[]
   for(const [mode,result] of [['scalar',r],['vector',t],['mspace',m]]){
     check(result.reportFile,mode+' auto '+(result.reportError||''))
     info.reports.push(await bf.saveReport(mode,result,'xlsx'))
     info.reports.push(await bf.saveReport(mode,result,'txt'))
     info.reports.push(await bf.saveReport(mode,result,'txt'))
   }
   if(window.fullTest) {
     const big=await bf.run({text:'n=26; x1 + x26 + 1',n:26,metrics:['balance','degree'],outputDir:info.folders.scalar.folder})
     check(big.ok && big.inputs[0].n===26 && big.results[1].value==='1' && big.files.length===1,'26 scalar '+(big.error||''))
     const identity=Array.from({length:16},(_,i)=>'f'+(i+1)+'=x'+(i+1)).join('\n')
     const wide=await v.analyze({text:identity,metrics:['balance','image_size'],outputDir:info.folders.vector.folder})
     check(wide.ok && wide.input.n===16 && wide.input.m===16 && wide.results[1].value==='65536','16 vector '+(wide.error||''))
     info.largeFiles=[big.files[0],wide.files[0]]
   }
   const click=async selector=>{document.querySelector(selector).click();await pause(180)}
   const nav=n=>click('.sidebar-nav button:nth-child('+n+')')
   await nav(2)
   await click('.paste-switch button')
   const field=document.querySelector('textarea')
   Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'[0,2,1,3]')
   field.dispatchEvent(new Event('input',{bubbles:true}))
   await pause(450)
   check(document.querySelector('.format-note').textContent.includes('2 → 2'),'preview')
   await nav(4)
   check(document.querySelectorAll('.guide-example').length===8,'formats')
   await nav(5)
   check(document.querySelectorAll('.reference-item').length===25,'metrics')
   await nav(2)
   await click('.multi-page .action button')
   for(let i=0;i<60&&!document.querySelector('.results');i++)await pause(100)
   check(!!document.querySelector('.results'),'UI calculation')
   window.scrollTo(0,0)
   await pause(200)
   info.ok=true
 }catch(e){info.error=e.message;info.stack=e.stack;info.page=document.body.innerText.slice(0,250)}
 chrome.webview.postMessage({id:-1,op:'smoke',params:info})
})()
