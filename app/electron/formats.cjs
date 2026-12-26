// Text-only recognition. Never evaluate input as a JS or Python expression.
const radixNames = { bin: '二进制', hex: '十六进制', dec: '十进制' }
const fail = message => { throw new Error(message) }
function dimension(value, label) {
  if (value == null || value === '') return 0
  if (!/^\d+$/.test(String(value)) || +value < 1 || +value > 26) fail(label + ' 须为 1–26 的整数。')
  return +value
}
function merge(a, b, name) {
  if (a && b && a !== b) fail(name + ' 不一致，指定 ' + a + '，检测到 ' + b + '。')
  return a || b
}
const power = size => size >= 2 && size <= 2**26 && Number.isInteger(Math.log2(size))
const bitLength = max => Math.max(1, 32 - Math.clz32(max))
function decoded(buffer) {
  const enc = buffer[0] === 255 && buffer[1] === 254 ? 'utf-16le' :
    buffer[0] === 254 && buffer[1] === 255 ? 'utf-16be' : 'utf-8'
  try { return new TextDecoder(enc, { fatal: true }).decode(buffer) }
  catch { fail('请使用 UTF-8 或带 BOM 的 UTF-16 文本。原始字节文件请用 .bin。') }
}
function unpackJson(raw, opts) {
  const json = JSON.parse(raw)
  const data = Array.isArray(json) ? { table: json } : json
  if (!data || typeof data !== 'object') fail('JSON 需要数组或包含 table、truth、anf 的对象。')
  opts.n = merge(opts.n, dimension(data.n, 'n'), 'n')
  opts.m = merge(opts.m, dimension(data.m, 'm'), 'm')
  if (data.radix != null) {
    if ( !['bin','hex','dec'].includes(data.radix)) fail('JSON radix 应为 bin、hex 或 dec。')
    if (opts.radix !== 'auto' && opts.radix !== data.radix) fail('文件声明的进制与手动设置冲突。')
    opts.radix = data.radix
  }
  const anf = data.anf != null
  const body = anf ? data.anf : data.table ?? data.truth ?? data.values ?? data.sbox
  if (anf) {
    if (opts.kind === 'truth') fail('已选择真值表，但 JSON 中是 ANF。')
    opts.kind = 'anf'
  }
  if (data.transpose === true && opts.layout === 'auto') opts.layout = 'rows'
  if (typeof body === 'string') return body
  if (!Array.isArray(body) || !body.length) fail('JSON 缺少有效的输入数据。')
  if (body.every(x => typeof x === 'number') && opts.vector && opts.radix === 'auto') opts.radix = 'dec'
  const item = x => {
    if (typeof x === 'string' || (Number.isSafeInteger(x) && x >= 0)) return String(x)
    fail('JSON 元素必须是非负整数或字符串。')
  }
  return body.map(x => Array.isArray(x) ? x.map(item).join(' ') : item(x))
    .join(anf || Array.isArray(body[0]) || data.transpose ? '\n' : ' ')
}
function cleanText(raw, opts) {
  let s = raw.trim()
  if (opts.json || (/^\s*\{\s*"/.test(s))) s = unpackJson(s, opts)
  else if (/^\[/.test(s)) {
    try { s = unpackJson(s, opts) } catch (e) { if (!(e instanceof SyntaxError)) throw e }
  }
  s = s.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0)-0xfee0))
    .replace(/[₀-₉]/g, c => String(c.charCodeAt(0)-0x2080))
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '').replace(/\r\n?/g, '\n')
    .replace(/(?:#|\/\/)[^\n]*/g, '').replace(/、/g, ',').trim()
  // Leading dimensions, with or without a separator between n and m.
  let h
  while ((h = s.match(/^([nm])\s*[:=]\s*(\d+)(?=[\s;,]|$)[\s;,]*/i))) {
    const k = h[1].toLowerCase()
    opts[k] = merge(opts[k], dimension(h[2], k), k)
    s = s.slice(h[0].length)
  }
  if (!opts.vector && opts.m > 1) fail('检测到多个输出，请切换到多输出页面。')
  s = s.replace(/^(?:(?:static|const|unsigned|char|int|uint\d+_t)\s+)*(?:s_?box|table|truth(?:_table)?|lut|s|tt|真值表)\s*(?:\[\d*\]\s*)*[:=]\s*/i, '')
    .replace(/([xfy])\s*_\s*\{?(\d+)\}?/gi, '$1$2')
    .replace(/([xfy])\[(\d+)\]/gi, '$1$2')
    .replace(/\]\s*,?\s*\[/g, '\n').replace(/\}\s*,?\s*\{/g, '\n')
    .replace(/[\[\]{}"【】]/g, '').replace(/[⊕⊻^]/g, '+').replace(/[·⋅×]/g, '*').trim()
  if (!s) fail('未找到函数数据。')
  return s
}
function anfInput(s, opts) {
  let n = opts.n, largest = 0
  const coords = new Map()
  const lines = opts.vector ? s.split(/[\n;]+/).map(x => x.trim()).filter(Boolean) : [s.replace(/;\s*$/, '')]
  for (const [i,line] of lines.entries()) {
    let expr = line.replace(/\s/g, '').toLowerCase()
    const header = expr.match(/^(?:f|y)(\d*)(?:\(([^)]*)\))?[:=]/)
    const index = header?.[1] ? dimension(header[1], '坐标编号') : i+1
    if (!opts.vector && index !== 1) fail('多个坐标请在多输出页面导入。')
    if (coords.has(index)) fail('坐标 f' + index + ' 重复。')
    if (header?.[2] && header[2] !== 'x') {
      const args = header[2].split(',')
      if (!args.every(a => /^x[1-9]\d*$/.test(a)) || new Set(args).size !== args.length ||
          args.some(a => +a.slice(1) > args.length)) fail('函数头须完整列出 x1 到 xn。')
      n = merge(n, dimension(args.length, 'n'), 'n')
    }
    if (header) expr = expr.slice(header[0].length)
    for (const term of expr.split('+')) {
      if (term === '1' || term === '0') continue
      if (!/^x\d+(?:\*?x\d+)*$/.test(term)) fail('ANF 只接受 x1、x2 等变量的乘积、常数和异或。')
      for (const match of term.matchAll(/x(\d+)/g)) largest = Math.max(largest, dimension(match[1], '变量下标'))
    }
    coords.set(index, expr)
  }
  if (!n) n = largest
  if (!n) fail('常数 ANF 请指定输入位数 n。')
  if (largest > n) fail('ANF 中有变量下标超过 n。')
  const m = merge(opts.m, coords.size, 'm')
  if (m > n) fail('坐标数超过 n，请核对输入位数。')
  const body = []
  for (let i=1; i<=m; ++i) {
    if (!coords.has(i)) fail('缺少坐标 f' + i + '。')
    body.push('f'+i+' = '+coords.get(i))
  }
  return { kind:'anf', n, m, radix:'auto', transpose:false,
    text: opts.vector ? 'n='+n+'; m='+m+'\n'+body.join('\n') : 'n='+n+';'+coords.get(1),
    label: opts.vector ? '逐坐标 ANF' : 'ANF', note: opts.n ? '' : '按变量下标或函数头推断 n' }
}
function truthRows(s, opts) {
  // Only strip an index column when the notation explicitly identifies it.
  let lines = s.split(/[\n;]+/).map(x=>x.trim()).filter(Boolean)
  const columns = lines[0]?.toLowerCase().split(/[,\s]+/) || []
  if (columns[0] === 'x1') {
    const split = columns.findIndex(x=>!/^x\d+$/.test(x))
    const outputs = columns.slice(split)
    if (split<1 || !columns.slice(0,split).every((x,i)=>x==='x'+(i+1)) ||
        !(outputs.length===1 && /^(?:f|y|f\(x\))$/.test(outputs[0]) ||
          outputs.every((x,i)=>x==='y'+(i+1) || x==='f'+(i+1))))
      fail('表头须按 x1 到 xn、f1 到 fm 顺序排列。')
    if ((!opts.vector && outputs.length>1) || outputs.length>split) fail('请核对表格的输出列数。')
    if (opts.layout==='rows' || !['bin','auto'].includes(opts.radix)) fail('分列位表请按二进制逐词导入。')
    opts.n=merge(opts.n,dimension(split,'n'),'n')
    opts.m=merge(opts.m,outputs.length,'m')
    opts.radix='bin'
    opts.layout='words'
    return lines.slice(1).map((line,i)=>{
      const bits=line.split(/[,\s]+/)
      if (bits.length!==columns.length || !bits.every(x=>/^[01]$/.test(x)) ||
          parseInt(bits.slice(0,split).join(''),2)!==i) fail('请检查分列位表第 '+(i+1)+' 行的输入顺序和位数。')
      return [bits.slice(split).join('')]
    })
  }
  const header = /^(?:x|index|input|输入)[,\s]+(?:y|f(?:\(x\))?|output|输出)$/i
  const pairHeader = header.test(lines[0])
  if (pairHeader) lines.shift()
  if (pairHeader || lines.some(x => /(?:->|→|:)/.test(x))) {
    const pairs = lines.map(line=>line.split(pairHeader ? /[,\s]+/ : /\s*(?:->|→|:)\s*/))
    const binaryIndex = power(pairs.length) && pairs.every(([x])=>/^[01]+$/.test(x) && x.length===Math.log2(pairs.length))
    lines = pairs.map(([x,y,...extra],i) => {
      const index = binaryIndex ? parseInt(x,2) : /^(?:\d+|0x[\da-f]+|0b[01]+)$/i.test(x) ? Number(x) : NaN
      if (index!==i || !y || extra.length) fail('索引列必须从 0 开始连续递增，第 '+(i+1)+' 个索引不符。')
      return y
    })
  }
  if (opts.vector && lines.some(x=>/^[fy]\d+\s*=/i.test(x))) {
    if (opts.layout === 'words') fail('检测到逐行坐标标签，请选转置。')
    opts.layout = 'rows'
    lines = lines.map((x,i) => {
      const match = x.match(/^[fy](\d+)\s*=\s*(.*)$/i)
      if (!match || +match[1]!==i+1) fail('转置坐标须依次为 f1 到 fm。')
      return match[2]
    })
  }
  return lines.map(x=>x.split(/[\s,|]+/).filter(Boolean)).filter(x=>x.length)
}
function truthInput(s, opts) {
  if (!opts.vector) s = s.replace(/^(?:f|y)(?:\(x\))?\s*=\s*/i,'')
  s = s.replace(/^0([bx])\s+(?=[0-9a-f])/i,'0$1')
  let rows = truthRows(s, opts)
  if (!rows.length) fail('真值表为空。')
  let radix=opts.radix, pref='', letters=false, binary=true, total=0, longest=0, count=0
  for (const row of rows) for (let i=0; i<row.length; ++i) {
    let word=row[i]
    const hint = /^0x/i.test(word) ? 'hex' : radix!=='hex' && /^0b[01]+$/i.test(word) ? 'bin' : ''
    if (hint) {
      if (pref && pref !== hint || radix!=='auto' && hint!==radix) fail('进制前缀冲突，请核对输入。')
      pref=hint
      word=word.slice(2)
    }
    if (!/^[\da-f]+$/i.test(word)) fail('真值表含非法内容，请检查第 '+(count+1)+' 个数值。')
    letters ||= /[a-f]/i.test(word)
    binary &&= /^[01]+$/.test(word)
    total+=word.length
    longest=Math.max(longest,word.length)
    row[i]=word
    ++count
  }
  if (radix==='auto') {
    radix=pref || (binary ? 'bin' : letters || !opts.vector || count===1 ? 'hex' : 'dec')
    if (!pref && binary && !opts.vector && opts.n && total*4===2**opts.n) radix='hex'
  }
  if (radix==='bin' && !binary || radix==='dec' && letters) fail('数值不符合指定进制。')
  if (!opts.vector) {
    const digits=rows.map(r=>r.join('')).join('')
    const size=digits.length*(radix==='hex'?4:1)
    if (!power(size)) fail('真值表展开为 '+size+' 位，长度须为 2 的幂，最多 26 元。')
    const n=merge(opts.n,Math.log2(size),'n')
    return {kind:'truth', n, m:1, radix, transpose:false, text:digits,
      label:radixNames[radix]+'真值表',note:binary && !pref && opts.radix==='auto' ? '只含 0/1，可手动切换进制' : ''}
  }
  const unit=radix==='hex'?4:1
  let {n,m,layout}=opts
  const rowWidth=rows[0].reduce((a,x)=>a+x.length,0)
  const canRows=radix!=='dec' && rows.length<=26 && power(rowWidth*unit) &&
    rows.length<=Math.log2(rowWidth*unit) && (!m || rows.length===m) && (!n || 2**n===rowWidth*unit)
    && rows.every(r=>r.reduce((a,x)=>a+x.length,0)===rowWidth)
  const canWords=power(count) && (!n || count===2**n) &&
    longest <= Math.ceil((m || Math.log2(count))/unit)
  if (layout==='auto' && canRows && !canWords && count>1) layout='rows'
  if (layout==='rows') {
    if (radix==='dec') fail('转置格式请选择二进制或十六进制。')
    m=merge(m,rows.length,'m')
    if (!n && power(rowWidth*unit)) n=Math.log2(rowWidth*unit)
    if (!n || m>n || rows.some(r=>r.join('').length!==Math.ceil(2**n/unit))) fail('转置行数或每行长度不匹配，请核对 n、m 和进制。')
    return {kind:'truth',n,m,radix,transpose:true,text:rows.map(r=>r.join('')).join('\n'),
      label:radixNames[radix]+' · 转置坐标',note:'每行对应一个输出坐标'}
  }
  if (count===1) {
    if (radix==='dec') fail('十进制输出值之间需要分隔符。')
    const widths=[]
    for (let w=1; w<=Math.ceil(26/unit); ++w) {
      const size=total/w
      if (power(size) && (!n || size===2**n) && (!m || w===Math.ceil(m/unit)) &&
          (m || (w-1)*unit+1)<=Math.log2(size)) widths.push(w)
    }
    if (widths.length!==1) fail('连续位串的分组不唯一，请指定输入位数 n 或输出位数 m，或选择转置。')
    const w=widths[0]
    rows=[rows[0][0].match(new RegExp('.{'+w+'}', 'g'))]
    count=rows[0].length
    longest=w
  }
  if (!power(count)) fail('共 '+count+' 个输出词，数量须为 2 的幂。')
  n=merge(n,Math.log2(count),'n')
  const base={bin:2,hex:16,dec:10}[radix]
  let max=0
  for (const row of rows) for (let i=0;i<row.length;++i) {
    const value=parseInt(row[i],base)
    if (!Number.isSafeInteger(value) || value >= 2**26) fail('输出值超过 26 位。')
    max=Math.max(max,value)
    row[i]=value
  }
  const notes=[]
  if (!m) {
    m=radix==='dec' ? bitLength(max) : Math.min(n,longest*unit)
    if (m<bitLength(max)) fail('输出值超出输入维数允许的范围，请检查进制或转置设置。')
    notes.push(radix==='dec' ? '按最大值推断最小 m' : '按词宽推断 m')
  }
  if (m>n || max>=2**m) fail('输出值超过指定的 m 位，或 m 大于 n。')
  if (!pref && opts.radix==='auto' && !letters && longest>1) notes.push('纯数字按'+radixNames[radix]+'读取，可手动更改')
  const width=Math.ceil(m/4)
  return {kind:'truth',n,m,radix:'hex',transpose:false,
    text:rows.map(r=>r.map(y=>y.toString(16).padStart(width,'0')).join(' ')).join('\n'),
    label:radixNames[radix]+' · 逐词真值表',note:notes.join('，')}
}
function recognize(raw, request={}) {
  const opts={kind:'auto',radix:'auto',layout:'auto',...request,
    n:dimension(request.n,'n'),m:dimension(request.m,'m')}
  if (!['bin','hex','dec','auto'].includes(opts.radix)) fail('进制设置无效。')
  if (!opts.vector && opts.radix==='dec') fail('单输出真值表仅支持二进制或十六进制。')
  const s=cleanText(raw,opts)
  const anf = opts.kind==='anf' || (opts.kind==='auto' &&
    (/(?:^|[^0])x\d|[+*]/i.test(s) && !/^x1[,\t ][^\n]*[fy][^\n]*\n/i.test(s) ||
      /^[fy]\d+\s*=\s*[01]\s*(?:[;\n]|$)/im.test(s) ||
      (opts.radix!=='hex' && /^(?:[fy](?:\(x\))?\s*=\s*)?[01]$/i.test(s))))
  return anf ? anfInput(s,opts) : truthInput(s,opts)
}
module.exports = { recognize, decoded }
