const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const {createRequire} = require('node:module')
const appRequire = createRequire(path.resolve(__dirname, '../app/package.json'))
const Excel = appRequire('exceljs')
const {createOutputFolders} = require('../app/electron/output-folders.cjs')
const {saveReportAs} = require('../app/electron/reports.cjs')

async function temporary(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'保存目录 测试-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  return dir
}
test('三个目录分开记忆，重开后读取。取消不改设置，恢复默认只影响当前模块',async t=>{
  const root=await temporary(t)
  const config=path.join(root,'配置')
  const first=createOutputFolders(config)
  const dirs=['单输出 目录','多输出','M空间'].map(x=>path.join(root,x))
  const modes=['scalar','vector','mspace']
  await Promise.all(dirs.map(d=>fs.mkdir(d)))
  assert.equal((await first.get('scalar')).folder,'')
  await Promise.all(modes.map((mode,i)=>first.pick(mode,async()=>({filePaths:[dirs[i]]}))))
  const next=createOutputFolders(config)
  for (const [i,mode] of modes.entries()) assert.deepEqual(await next.get(mode),{folder:dirs[i],problem:''})
  const cancelled=await next.pick('vector',async options=>{
    assert.equal(options.defaultPath,dirs[1])
    return {canceled:true}
  })
  assert.equal(cancelled.folder,dirs[1])
  await next.set('scalar','')
  const afterReset=createOutputFolders(config)
  assert.equal((await afterReset.get('scalar')).folder,'')
  assert.equal((await afterReset.get('vector')).folder,dirs[1])
  await fs.rmdir(dirs[2])
  const missing=await afterReset.get('mspace')
  assert.ok(missing.problem)
  assert.equal(missing.folder,dirs[2])
  await fs.mkdir(dirs[2])
  assert.equal((await afterReset.get('mspace')).problem,'')
  await assert.rejects(next.set('vector','relative'))
  assert.equal((await next.get('vector')).folder,dirs[1])
})
test('空配置或损坏配置可恢复',async t=>{
  const root=await temporary(t)
  const store=createOutputFolders(root)
  await fs.writeFile(path.join(root,'output-folders.json'),'{')
  assert.equal((await store.get('scalar')).folder,'')
  await store.set('scalar',root)
  assert.equal((await createOutputFolders(root).get('scalar')).folder,root)
})
async function workbook(dir,mode,result,format='xlsx') {
  const output=path.join(dir,mode+'.xlsx')
  const file=await saveReportAs(async options=>{
    assert.ok(options.filters.some(f=>f.extensions.includes('xlsx')))
    if (format==='xlsx') assert.match(options.defaultPath,/\.xlsx$/)
    return {filePath:output}
  },mode,{ok:true,...result},format)
  const book=new Excel.Workbook()
  await book.xlsx.readFile(file)
  assert.equal(book.worksheets[0].name,'分析概览')
  for(const sheet of book.worksheets) {
    assert.equal(sheet.views[0].ySplit,3)
    assert.ok(sheet.autoFilter)
  }
  return book
}

test('Excel 单输出分布保留正负值、频数及 EA 分组，输入名不能变成公式',async t=>{
  const dir=await temporary(t)
  const item={id:'walsh_dist',title:'频谱次数分布',value:'已统计',counts:[{value:-4,count:1},{value:0,count:3}],stats:{minAbs:0,maxAbs:4}}
  const book=await workbook(dir,'scalar',{inputs:[{name:'=1+2.txt',n:2}],results:[item],transformedResults:[item]})
  assert.equal(book.getWorksheet('分析概览').getCell('B5').value,'=1+2.txt')
  assert.equal(book.getWorksheet('指标结果').getCell('A4').value,item.title)
  assert.equal(book.getWorksheet('EA 变换').getCell('A4').value,item.title)
  const detail=book.getWorksheet('分布明细')
  assert.equal(detail.getCell('C4').value,-4)
  assert.equal(detail.getCell('D4').value,1)
  assert.equal(detail.getCell('E4').value,0.25)
  assert.equal(detail.getCell('A6').value,'EA 变换')
})
test('Excel 多输出保留数值、文字和输入输出位数，兼容普通另存为',async t=>{
  const dir=await temporary(t)
  const book=await workbook(dir,'vector',{input:{name:'例子.txt',n:3,m:2},results:[
    {id:'image_size',title:'像集大小',value:'4',detail:'四个输出'},
    {id:'fixed_points',title:'不动点数',value:'不适用'}]},'txt')
  assert.equal(book.getWorksheet('分析概览').getCell('B7').value,2)
  assert.equal(book.getWorksheet('指标结果').getCell('B4').value,4)
  assert.equal(book.getWorksheet('指标结果').getCell('B5').value,'不适用')
})
test('M 子空间超长计数逐位保留，取消和失败不破坏原文件',async t=>{
  const dir=await temporary(t)
  const count='123456789012345678901234567890123456789'
  const result={ok:true,n:26,rows:[{m:1,count:'15'},{m:2,count}]}
  const book=await workbook(dir,'mspace',result)
  const sheet=book.getWorksheet('M 子空间计数')
  assert.equal(sheet.getCell('B4').value,15)
  assert.equal(sheet.getCell('B5').value,count)
  assert.equal(sheet.getCell('B5').numFmt,'@')
  const filePath=path.join(dir,'mspace.xlsx')
  const data=await fs.readFile(filePath)
  assert.equal(await saveReportAs(async()=>({canceled:true}),'mspace',result,'xlsx'),'')
  await assert.rejects(saveReportAs(async()=>({filePath}),'mspace',{...result,rows:undefined},'xlsx'))
  assert.deepEqual(await fs.readFile(filePath),data)
  assert.deepEqual(await fs.readdir(dir),['mspace.xlsx'])
})
