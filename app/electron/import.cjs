const fs = require('node:fs')
const fsp = fs.promises
const path = require('node:path')
const os = require('node:os')
const { recognize, decoded } = require('./formats.cjs')

const extensions = ['txt','csv','tsv','anf','hex','json','bin']
const smartLimit = 2 * 1024 * 1024
const fail = message => { throw new Error(message) }
function describe(info) {
  const { n, m, label, note, transpose, kind, radix, name } = info
  return { n, m, label, note, transpose, kind, radix, name }
}
async function largeText(file, stat, options) {
  // Do not load huge truth tables into the Electron process.
  const {vector,kind,layout} = options
  let n=Number(options.n)||undefined, m=Number(options.m)||undefined, radix=options.radix
  if (vector) {
    const handle = await fsp.open(file,'r')
    const prefix=new Uint8Array(8192)
    try { await handle.read(prefix,0,prefix.length,0) } finally { await handle.close() }
    const head=new TextDecoder().decode(prefix).trimStart()
    const meta=head.match(/^n\s*=\s*(\d+)\s*;\s*m\s*=\s*(\d+)/i)
    if (meta) {
      n ||= Number(meta[1]); m ||= Number(meta[2])
      if (radix==='auto') radix='bin'
    } else {
      const first=head.match(/^([a-f0-9]+)(\r?\n)/i)
      if (first && layout!=='rows') {
        const size=stat.size/first[0].length
        if (Number.isInteger(Math.log2(size))) n ||= Math.log2(size)
        if (radix==='auto') {
          if (path.basename(file).toLowerCase()==='truth_table_hex.txt' || /[a-f2-9]/i.test(head)) radix='hex'
          else if (first[1].length>Math.ceil((n||26)/4)) radix='bin'
        }
        if (n && radix!=='auto') m ||= Math.min(n,first[1].length*(radix==='hex'?4:1))
      }
    }
    if (!n || !m || radix==='auto' || radix==='dec') fail('大文件请填写 n、m 并指定二进制或十六进制，转置格式请手动选择。')
  }
  return {file,n,m,kind,radix,transpose:layout==='rows',label:'大文件 · 原生读取',
    note:'请核对位数、进制与排列方式，完整校验在计算时执行'}
}
async function inspect(req) {
  const pasted = typeof req.text==='string'
  const name = pasted ? '粘贴输入.txt' : path.basename(req.input || '')
  const ext = pasted ? 'txt' : path.extname(name).slice(1).toLowerCase()
  if (!extensions.includes(ext)) fail('不支持该扩展名，请使用 TXT、CSV、TSV、ANF、HEX、JSON 或 BIN。')
  const options = {vector:!!req.vector, n:req.n, m:req.m, kind:req.kind || 'auto',radix:req.radix || 'auto',
    layout:req.layout || (req.transpose ? 'rows':'auto'),json:ext==='json'}
  if (options.kind==='auto' && ext==='anf') options.kind='anf'
  if (options.radix==='auto' && (ext==='hex' || (options.vector && name.toLowerCase()==='truth_table_hex.txt'))) options.radix='hex'
  let text=req.text
  if (!pasted) {
    if (!path.isAbsolute(req.input)) fail('请选择本机文件。')
    const stat=await fsp.stat(req.input)
    if (!stat.isFile() || !stat.size) fail('输入文件为空或无效。')
    if (ext==='bin') {
      const n=Math.log2(stat.size)+(options.vector?0:3)
      const m=options.vector?Number(req.m || Math.min(n,8)):1
      if (!Number.isInteger(n) || n<1 || n>26 || !Number.isInteger(m) || m<1 || m>Math.min(n,8))
        fail('BIN 长度须为 2 的幂，多输出 BIN 每字节一个输出，最多 8 位。')
      if (req.n && Number(req.n)!==n) fail('指定 n 与 BIN 长度不符。')
      if (options.kind==='anf' || options.layout==='rows') fail('BIN 文件按原始字节读取，不支持 ANF 和转置。')
      return {name,vector:options.vector,raw:req.input,n,m,radix:'hex',kind:'truth',transpose:false,
        label:options.vector?'BIN · 每字节一个输出':'BIN · 每字节 8 位，最高位在前', note:options.vector?'请核对 m，默认按字节宽度读取':''}
    }
    if (stat.size>smartLimit) {
      if (ext!=='txt') fail('超过 2 MiB 的文本请使用原生 TXT 格式。')
      return {name,...await largeText(req.input,stat,options)}
    }
    text=decoded(await fsp.readFile(req.input))
  }
  if (pasted && new TextEncoder().encode(text).length>smartLimit) {
    if (options.vector) fail('多输出粘贴超过 2 MiB，请用原生 TXT 文件导入。')
    return {name,text,n:Number(req.n)||undefined,kind:options.kind,radix:options.radix,native:true,
      label:'大段文本 · 原生读取',note:'请使用原生 TXT 语法，完整校验在计算时执行'}
  }
  return {name,...recognize(text,options)}
}
async function rawToText(info,target) {
  const out=await fsp.open(target,'wx')
  try {
    if (!info.vector) await out.writeFile('0x','ascii')
    for await (const chunk of fs.createReadStream(info.raw)) {
      if (info.vector) {
        const limit=2**info.m
        if (limit<256 && chunk.some(x=>x>=limit)) fail('BIN 中有输出超过指定 m 位。')
        if (info.m<=4) {
          const digits=Buffer.alloc(chunk.length)
          for (let i=0;i<chunk.length;i++) digits[i]=chunk[i]<10 ? 48+chunk[i] : 55+chunk[i]
          await out.writeFile(digits)
          continue
        }
      }
      await out.writeFile(chunk.toString('hex'),'ascii')
    }
  } finally { await out.close() }
}
// Keep normalized inputs separate from the permanent result directory.
async function withImport(req, mode, documents, scalar, run, writeBinary=rawToText) {
  let dir
  const vector=mode==='vector', cross=!!req.input2 || typeof req.text2==='string'
  try {
    const outputDir=req.outputDir || path.join(typeof req.text==='string' ?
      path.join(documents,'BooleanFunctionLab') : path.dirname(req.input),vector?'vbf_output':'bf_output')
    const prepare=async (input,text,idx) => {
      const info=await inspect({...req,input,text,vector})
      info.original=describe(info)
      if (!info.file) {
        dir ||= await fsp.mkdtemp(path.join(os.tmpdir(),'bf-import-'))
        info.file=path.join(dir,'input'+idx+'.txt')
        if (info.raw) await writeBinary(info,info.file)
        else {
          const prefix = !info.native && !vector && info.radix==='hex' ? '0x' : ''
          await fsp.writeFile(info.file,prefix+info.text,'utf8')
        }
      }
      if ((mode==='mspace' && (info.kind==='anf' || (info.kind==='auto' && /^\s*(?:n\s*=|f\s*\(|x\d)/i.test(info.text || '')))) || (cross && (info.kind!=='truth' || info.radix!=='bin'))) {
        dir ||= await fsp.mkdtemp(path.join(os.tmpdir(),'bf-import-'))
        const converted=await scalar({input:info.file,kind:info.kind,radix:info.radix,n:info.n,
          metrics:[],outputDir:path.join(dir,'converted'+idx)})
        if (!converted.ok) fail(converted.error)
        info.file=converted.files[0]
        info.radix='bin'; info.kind='truth'
      }
      return info
    }
    const a=await prepare(req.input,req.text,1)
    const b=cross?await prepare(req.input2,req.text2,2):null
    if (b?.n && a.n && b.n!==a.n) fail('两份函数的变量数不一致。')
    const data=await run({...req, input:a.file, input2:b?.file, text:undefined, text2:undefined,
      n:a.n,m:a.m,radix:vector && a.kind==='anf'?'hex':a.radix,kind:a.kind,transpose:a.transpose,legacyHex:a.raw ? false : req.legacyHex,outputDir})
    if (data.ok) {
      if (data.input) data.input.name=a.name
      if (data.inputs) data.inputs.forEach((x,i)=>{ x.name=(i?b:a).name })
      data.detected=b ? [a.original,b.original] : [a.original]
    }
    return data
  } catch (error) { return {ok:false,error:error.message} }
  finally { if (dir) await fsp.rm(dir,{recursive:true,force:true,maxRetries:3}).catch(()=>{}) }
}
module.exports={extensions,describe,inspect,withImport}
