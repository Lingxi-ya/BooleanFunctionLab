// Browser entry. The page and all assets are served from the private virtual host.
const {call} = require('./transport.cjs')
const {inspect,describe,withImport} = require('../electron/import.cjs')
const {createCounter} = require('../electron/mspace.cjs')
const {finishResult,saveReportAs} = require('../electron/reports.cjs')
const counter = createCounter('mspace')
const documents = call('documents')
const scalar = r=>call('run',{mode:'scalar',request:r})
const vector = r=>call('run',{mode:'vector',request:r})

async function run(req,mode,engine) {
  try {
    if (req.outputDir) await call('validate',{mode,folder:req.outputDir})
    const data=await withImport(req,mode,await documents,scalar,engine,(info,file)=>
      call('unpack',{source:info.raw,file,m:info.m,vector:info.vector}))
    return await finishResult(mode,req.outputDir,data)
  } catch(e) { return {ok:false,error:e.message} }
}

let excelReady
async function excel(file,mode,result) {
  if (!excelReady) excelReady=new Promise((resolve,reject)=>{
    const script=document.createElement('script')
    script.src='exceljs.min.js'
    script.onload=resolve
    script.onerror=()=>{excelReady=null; reject(new Error('无法加载本地 Excel 导出模块。'))}
    document.head.append(script)
  })
  await excelReady
  const book=new window.ExcelJS.Workbook()
  require('../electron/excel-report.cjs').sheets(book,mode,result)
  const bytes=new Uint8Array(await book.xlsx.writeBuffer())
  const parts=[]
  for(let p=0;p<bytes.length;p+=24576) parts.push(btoa(String.fromCharCode(...bytes.subarray(p,p+24576))))
  await call('write',{file,base64:parts.join('')})
}

const pathForFile = file=>call('drop',{},[file])
const openOutput = file=>call('open',{file})
const pickFiles = count=>call('pick',{count})
window.bfDesktop={
  pathForFile,openOutput,pickFiles,
  outputFolder:(mode,action)=>call('folder',{mode,action}),
  saveReport:(mode,result,format)=>saveReportAs(
    async options=>({filePath:await call('save',{options,folder:result.outputDir || ''})}),mode,result,format,excel),
  inspect:async req=>{
    try {return {ok:true,...describe(await inspect(req))}}
    catch(e){return {ok:false,error:e.message}}
  },
  run:req=>run(req,'scalar',scalar)
}
window.vbfDesktop={pathForFile,openFile:openOutput,pickInput:async()=> (await pickFiles(1))[0],
  analyze:req=>run(req,'vector',vector)}
let job
window.mspaceDesktop={
  async run(req) {
    if(job) return {ok:false,error:'已有计数任务正在运行。'}
    const current=job={cancelled:false}
    try {
      return await run(req,'mspace',r=>current.cancelled
        ? {ok:false,error:'已中止，未保留部分计数。'} : counter.run(r))
    } finally { job=null }
  },
  async cancel() {
    if(!job)return false
    job.cancelled=true
    counter.cancel()
    return true
  }
}
