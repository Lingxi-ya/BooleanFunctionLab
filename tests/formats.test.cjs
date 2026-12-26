const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const runFile = require('node:util').promisify(require('node:child_process').execFile)
const { recognize, decoded } = require('../app/electron/formats.cjs')
const { inspect, withImport } = require('../app/electron/import.cjs')
const vector = {vector:true}
const table = [12,5,6,11,9,0,10,13,3,14,15,8,4,7,1,2]
const root = path.resolve(__dirname,'..')
const tableText = 'n=4; m=4\n'+table.map(y=>y.toString(2).padStart(4,'0')).join('\n')
const read = async file => (await fs.readFile(file,'utf8')).replace(/\r/g,'').trim()
async function temp(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'bf-format-test-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  return dir
}
async function core(r, multi = false) {
  const exe = path.join(root, multi ? 'multi-output/cpp/build/vbf-core.exe' : 'cpp/build/bf-core.exe')
  const args = ['--input',r.input,'--kind',r.kind,'--radix',r.radix,'--metrics',r.input2?'crosscorr_dist':'','--out',r.outputDir]
  if (r.n) args.push('--n',String(r.n))
  if (multi) args.push('--m',String(r.m))
  if (r.transpose) args.push('--transpose')
  if (r.input2) args.push('--input2',r.input2)
  try { return JSON.parse((await runFile(exe,args,{windowsHide:true})).stdout) }
  catch (e) { if (e.stdout) return JSON.parse(e.stdout); throw e }
}
const scalar = r=>core(r)
async function convert(req,dir,mode='scalar',run=mode==='vector'?r=>core(r,true):scalar) {
  const data = await withImport({...req,outputDir:path.join(dir,"out")},mode,dir,scalar,run)
  assert.equal(data.ok,true,JSON.stringify(req).slice(0,120)+' '+data.error)
  return data
}

test('M 子空间入口的十六进制、ANF 与真值表使用相同的位序',async t=>{
  const dir=await temp(t)
  const counter=require('../app/electron/mspace.cjs').createCounter(path.join(root,'mspace/build/mspace.exe'))
  const samples = [{text:'x1*x2 + x3*x4'},{text:'0001000100011110'},{text:'0x111E'}]
  const rows=[]
  for (const sample of samples) {
    const result=await convert(sample,dir,'mspace',r=>counter.run(r))
    assert.equal(result.n,4)
    rows.push(result.rows)
  }
  assert.ok(rows[0]?.length)
  assert.deepEqual(rows[0],rows[1])
  assert.deepEqual(rows[1],rows[2])
})
test('文本、UTF-16、常数、函数头、坐标顺序和维数校验',()=>{
  assert.equal(decoded(Buffer.from('\ufeff0110','utf16le')),'0110')
  assert.equal(recognize('【0110】').n,2)
  assert.equal(recognize('n=4;0001').radix,'hex')
  assert.equal(recognize('f(x1,x2) = x₁ ⊕ x[2]').text,'n=2;x1+x2')
  assert.equal(recognize('n=2;y2=1;y1=0',vector).text,'n=2; m=2\nf1 = 0\nf2 = 1')
  assert.equal(recognize('n=2;m=2\n0 2 3 1',vector).n,2)
  assert.equal(recognize('0x0123',vector).text,'0 1 2 3')
  assert.equal(recognize('0x 01').n,3)
  assert.equal(recognize('x1,x2,f\n0,0,0\n0,1,1\n1,0,1\n1,1,0').text,'0110')
  assert.equal(recognize('00→0\n01→1\n10→1\n11→0').text,'0110')
  assert.equal(recognize('x1,x2,y1,y2\n0,0,0,0\n0,1,1,0\n1,0,0,1\n1,1,1,1',vector).text,'0\n2\n1\n3')
  assert.equal(recognize('0b00011011',{...vector,m:2}).text,'0 1 2 3')
  for (const raw of ['n=2;x3','n=3;0110','0,1,0','0x3 0b1','0→0\n2→1','x1 + eval(1)'])
    assert.throws(()=>recognize(raw),raw)
  for (const raw of ['f1=x1;f1=x2','f1=x1;f3=x2','m=1;0 2 0 1','01010101','[1,-1]'])
    assert.throws(()=>recognize(raw,vector),raw)
})

test('多输出的逐词、转置、ANF、数组和文件格式得到相同真值表',async t=>{
  const dir=await temp(t)
  const examples=path.join(root,'examples/multi-output')
  const sources=(await fs.readdir(examples)).filter(name=>name.endsWith('.txt')).map(name=>({input:path.join(examples,name)}))
  const asHex=table.map(x=>'0x'+x.toString(16))
  for (const text of [table.join('，'), JSON.stringify(table), '0xC56B90AD3EF84712',
    'const uint8_t sbox[16] = {'+asHex.join(',')+'}; // example',
    'x,y\n'+table.map((y,i)=>i+','+y).join('\n'),
    table.map((y,i)=>i+' → '+y).join('\n'),
    'f1=9B70;f2=E16C;f3=32E5;f4=59A6',
    JSON.stringify({n:4,m:4,transpose:true,truth:['9B70','E16C','32E5','59A6']})])
    sources.push({text})
  for (const [ext,data] of Object.entries({csv:table.join(','),tsv:table.join('\t'),bin:Buffer.from(table),
    json:JSON.stringify({n:4,m:4,table}),hex:table.map(x=>x.toString(16)).join(' ')})) {
    const input=path.join(dir,'data.'+ext)
    await fs.writeFile(input,data)
    sources.push({input})
  }
  for (const source of sources) {
    const data=await convert(source,dir,'vector')
    assert.equal(await read(data.files[0]),tableText,JSON.stringify(source))
  }
})
test('单输出各表示法保留位序和前导零',async t=>{
  const dir=await temp(t)
  const examples=path.join(root,'examples/single-output')
  for (const name of (await fs.readdir(examples)).filter(name=>name.endsWith('.txt'))) {
    const data=await convert({input:path.join(examples,name)},dir)
    assert.equal(await read(data.files[0]),'1100110011000011')
  }
  const input=path.join(dir,'bits.bin')
  await fs.writeFile(input,Buffer.from([0x0b]))
  for (const req of [{input},{text:'0x0B'},{text:'0,0,0,0,1,0,1,1'},{text:'[0,0,0,0,1,0,1,1]'}])
    assert.equal(await read((await convert(req,dir)).files[0]),'00001011')
  for (const text of ['x₁⊕x₂','f(x1,x2)=x_1 ^ x[2]','0x6','０，１，１，０ # UTF','{"anf":"x1+x2"}'])
    assert.equal(await read((await convert({text},dir)).files[0]),'0110')
})
test('两份不同格式的输入及 ANF 转换，临时文件自动清理',async t=>{
  const dir=await temp(t)
  await convert({text:'x1+x2',text2:'0x6'},dir)
  let file
  await convert({text:'x1 + x2'},dir,'mspace',async req=>{
    file=req.input
    assert.equal(await read(file),'0110')
    assert.equal(req.radix,'bin')
    return {ok:true}
  })
  await assert.rejects(fs.access(file))
  assert.deepEqual(await fs.readdir(dir).then(a=>a.filter(x=>x.startsWith('bf-import-'))),[])
})
test('大 TXT 保留原生读取路径，非法输入报错',async t=>{
  const dir=await temp(t)
  const input=path.join(dir,'large.txt')
  await fs.writeFile(input,'0'.repeat(2**22))
  assert.equal((await inspect({input})).file,input)
  await assert.rejects(inspect({input:path.join(dir,'file.exe')}))
  assert.equal((await withImport({text:'000',text2:'0x6'},'scalar',dir,scalar,scalar)).ok,false)
})
