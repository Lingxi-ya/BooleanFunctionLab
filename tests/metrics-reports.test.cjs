const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const {finishResult,saveReportAs} = require('../app/electron/reports.cjs')
const reference = require('../app/src/metric-reference.json')

async function temp(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'自选目录 测试-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  return dir
}
test('指标说明覆盖两个模块全部允许的指标和完整表格',async()=>{
  const main = await fs.readFile(path.resolve(__dirname,'../app/electron/main.cjs'),'utf8')
  for (const [group,key] of [['single','allowedMetrics'],['multi','allowedVectorMetrics']]) {
    const block = main.split('const '+key+' = new Set([')[1].split('])')[0]
    const ids = [...block.matchAll(/'([a-z_]+)'/g)].map(m=>m[1])
    if (key==='allowedVectorMetrics') ids.push('ddt','lat')
    assert.deepEqual(Object.keys(reference[group]).sort(),ids.sort())
    for (const id of ids) {
      const [description,formula,note] = reference[group][id]
      assert.ok(description && formula && note,id)
      assert.doesNotMatch(formula.replace(/[_^]\{[^}]*\}/g,''),/[_^]/)
    }
  }
})

test('指定目录的报告跟随实际导出子目录，含分布和变换结果',async t=>{
  const root=await temp(t)
  const folder=path.join(root,'run-2')
  const result = {ok:true, files:[path.join(folder,'Truth_table.txt')], inputs:[{name:'示例.txt',n:2}],
    results:[{title:'分布',value:'已统计',counts:[{value:-4,count:1}]}],
    transformedResults:[{title:'平衡性',value:'满足'}]}
  const automatic=await finishResult('scalar','',structuredClone(result))
  assert.equal(automatic.reportFile,undefined)
  const saved=await finishResult('scalar',root,result)
  assert.equal(saved.outputDir,folder)
  const data=await fs.readFile(saved.reportFile,'utf8')
  assert.match(data,/示例.txt/)
  assert.match(data,/-4\t1/)
  assert.match(data,/EA 变换后/)
  assert.match(data,/平衡性/)
  assert.match(data,/Truth_table.txt/)
})
test('M 子空间大整数原样保留，自动保存避开同名文件',async t=>{
  const folder=await temp(t)
  const result={ok:true,n:26,format:'二进制',rows:[{m:10,count:'12345678901234567890123456789012345'}]}
  const first=await finishResult('mspace',folder,structuredClone(result))
  await fs.writeFile(first.reportFile,'旧文件')
  const second=await finishResult('mspace',folder,result)
  assert.notEqual(first.reportFile,second.reportFile)
  assert.equal(await fs.readFile(first.reportFile,'utf8'),'旧文件')
  assert.ok((await fs.readFile(second.reportFile,'utf8')).includes(result.rows[0].count))
  const target=path.join(folder,'我的报告.json')
  assert.equal(await saveReportAs(async()=>({filePath:target}),'mspace',result),target)
  assert.deepEqual(JSON.parse(await fs.readFile(target,'utf8')).rows,result.rows)
})
test('取消另存为不写文件，报告保存失败保留结果',async t=>{
  const folder=await temp(t)
  const result={ok:true,results:[{title:'测试',value:'示例'}]}
  assert.equal(await saveReportAs(async()=>({canceled:true}),'vector',result),'')
  assert.deepEqual(await fs.readdir(folder),[])
  const file=path.join(folder,'已有文件.txt')
  assert.equal(await saveReportAs(async()=>({filePath:file}),'vector',result),file)
  const saved=await finishResult('vector',file,result)
  assert.ok(saved.ok && saved.reportError)
  assert.match(await fs.readFile(file,'utf8'),/测试/)
  await assert.rejects(saveReportAs(async()=>({filePath:path.join(folder,'x.exe')}),'vector',result))
})
