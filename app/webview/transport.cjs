// Only implement the operations used by the shared import and report modules.
// All filesystem permissions, native dialogs and subprocesses stay in the host.
const channel=window.chrome.webview
const pending=new Map()
let seq=0
function call(op, params={}, files) {
  return new Promise((resolve,reject)=>{
    const id=++seq
    pending.set(id,{resolve,reject})
    try {
      const msg={id,op,params}
      if(files) channel.postMessageWithAdditionalObjects(msg,files)
      else channel.postMessage(msg)
    } catch(e) { pending.delete(id); reject(e) }
  })
}
channel.addEventListener('message',({data})=>{
  const job=pending.get(data.id)
  if (!job) return
  pending.delete(data.id)
  if(data.error) job.reject(Object.assign(new Error(data.error),{code:data.code}))
  else job.resolve(data.value)
})
const bytes = value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0))
const io={
  async stat(file){ const size=await call('stat',{file}); return {size,isFile:()=>true} },
  readFile:async file=>bytes(await call('read',{file})),
  open:async(file,mode)=>{
    if(mode!=='r') throw new Error('仅支持读取文件头。')
    return {read:async dst=>{dst.set(bytes(await call('prefix',{file})))},close:async()=>{}}
  },
  mkdtemp:()=>call('temp'),
  mkdir:folder=>call('mkdir',{folder}),
  rm:folder=>call('cleanup',{folder}),
  writeFile:(file,text,opts)=>call('write',{file,text,create:opts?.flag==='wx'})
}
const win={
  basename:p=>p.split(/[\\/]/).pop(),
  dirname:p=>p.slice(0,Math.max(p.lastIndexOf('/'),p.lastIndexOf('\\'))).replace(/^([A-Za-z]:)$/,'$1\\'),
  extname:p=>win.basename(p).match(/\.[^.]+$/)?.[0] || '',
  join:(...parts)=>parts.map(x=>x.replace(/[\\/]+$/,'')).filter(Boolean).join('\\'),
  isAbsolute:p=>typeof p==='string' && /^(?:[a-z]:[\\/]|\\\\)/i.test(p)
}
function execFile(exe,args,options,done) {
  if (exe!=='mspace') throw new Error('计数引擎无效。')
  call('count',{args}).then(log=>done(null,log,''),e=>done(e,'',e.message))
  return {kill:()=>call('cancel').catch(()=>{})}
}
module.exports={call,io,win,execFile}
