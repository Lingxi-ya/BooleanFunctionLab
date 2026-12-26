const fs = require('node:fs/promises')
const path = require('node:path')
const { finished } = require('node:stream/promises')
const ExcelJS = require('exceljs')

const titles = {scalar:'单输出布尔函数',vector:'多输出布尔函数',mspace:'M 子空间计数'}
const fill = argb => ({type:'pattern', pattern:'solid', fgColor:{argb:'FF'+argb}})
const font = (color, bold=false, size=11) => ({
  name:'Microsoft YaHei',size,bold,color:{argb:'FF'+color}
})
// Excel keeps only 15 significant decimal digits in a numeric cell. Never round counts.
function numeric(value) {
  const s = String(value)
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s) ||
      s.replace(/[-.]/g,'').replace(/^0+/,'').length>15) return s
  const n = Number(s)
  return Number.isFinite(n) && String(n)===s ? n : s
}

function table(book, name, message, columns) {
  const sheet = book.addWorksheet(name,{
    views:[{state:'frozen',ySplit:3,showGridLines:false}],
    pageSetup:{orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0}
  })
  sheet.columns=columns.map(([,width])=>({width}))
  function banner(text,bg,fg,height,size) {
    const row=sheet.addRow([text])
    sheet.mergeCells(row.number,1,row.number,columns.length)
    row.height=height
    const cell=row.getCell(1)
    cell.font=font(fg,size>11,size)
    cell.fill=fill(bg)
    cell.alignment={vertical:'middle',horizontal:'left',indent:1,wrapText:true}
    row.commit()
  }
  banner('布尔函数实验室   /   '+name,'16324B','FFFFFF',36,15)
  banner(message,'E7F4F2','14655C',34,10)
  const header=sheet.addRow(columns.map(([label])=>label))
  header.height=26
  header.eachCell(cell=>{
    cell.font=font('FFFFFF',true)
    cell.fill=fill('087C73')
    cell.alignment={vertical:'middle',horizontal:'left',indent:1}
  })
  header.commit()
  let last=3
  return {
    add(values) {
      if (last >= 1048576) throw new Error('工作表超出 Excel 行数上限。')
      const row=sheet.addRow(values)
      last=row.number
      let lines=1
      row.eachCell((cell,i)=>{
        const text=String(cell.value)
        if (text.length>32767) throw new Error('单个单元格过长，请改用 JSON 保存完整数据。')
        const number=typeof cell.value==='number'
        cell.font=font(i===1?'17465E':'223C52',i===1)
        cell.fill=fill(last%2?'F1F6FA':'FFFFFF')
        cell.alignment={vertical:'middle',horizontal:number?'right':'left',indent:1,wrapText:!number}
        if (!number) {
          cell.numFmt='@'
          const width=columns[i-1][1]-4
          lines=Math.max(lines,text.split(/\r?\n/).reduce((sum,line)=>
            sum+Math.max(1,Math.ceil(line.replace(/[^\x00-\x7f]/g,'xx').length/width)),0))
        } else if (columns[i-1][2]) cell.numFmt=columns[i-1][2]
      })
      row.height=Math.min(405,10+lines*17)
      row.commit()
    },
    end() {
      if (last>3) sheet.autoFilter={from:{row:3,column:1},to:{row:last,column:columns.length}}
      sheet.commit?.()
    }
  }
}

function sheets(book,mode,result) {
  const title=titles[mode]
  const overview=table(book,'分析概览',title+'   ·   本地分析报告',[
    ['项目',24],['内容',46],['说明',66]
  ])
  const inputs=result.inputs || (result.input ? [result.input] : [{}])
  overview.add(['分析类型',title,inputs.length===2?'双函数互相关':''])
  inputs.forEach((input,i)=>{
    const info=result.detected?.[i] || {}
    const n=input.n ?? result.n ?? info.n
    const m=input.m ?? info.m
    const tag=inputs.length>1 ? (i===0?' f':' g') : ''
    overview.add(['输入'+tag,input.name || info.name || '粘贴输入',info.label || result.format || input.kind || ''])
    overview.add(['输入位数 n'+tag,n,info.note || ''])
    if (mode==='vector') overview.add(['输出位数 m',m??'',input.transposed?'已转置输入':''])
  })
  if (mode==='mspace') {
    overview.add(['计数范围',result.rows[0]?.m+' – '+result.rows.at(-1)?.m,'按子空间维数 m 排列'])
    if (result.seconds!=null) overview.add(['耗时',numeric(result.seconds),'秒'])
  } else {
    overview.add(['指标条数',result.results?.length || 0,'含超出范围和不适用的返回项'])
    if (result.transformedResults?.length) overview.add(['EA 变换后条数',result.transformedResults.length,'见 EA 变换工作表'])
  }
  overview.add(['数值精度','大整数保留原始十进制文本','超过 15 位的整数不转换为 Excel 数值。'])
  for (const file of result.files || []) overview.add(['关联文件',path.basename(file),'保存在原计算输出目录中'])
  overview.end()

  if (mode==='mspace') {
    const counts=table(book,'M 子空间计数','逐维计数   ·   超过 15 位的整数以文本保存',[
      ['维数 m',18],['M 子空间个数',68]
    ])
    for (const {m,count} of result.rows) counts.add([m,numeric(count)])
    counts.end()
    return
  }

  const distributions=[]
  for (const [name,items] of [['指标结果',result.results],['EA 变换',result.transformedResults]]) {
    if (!items?.length) continue
    const metrics=table(book,name,title+'   ·   '+(name==='EA 变换'?'变换后的指标':'原函数的指标'),[
      ['指标',28],['结果',27],['详细说明',78],['指标标识',28]
    ])
    for (const item of items) {
      const {stats,counts}=item
      const notes=[item.detail]
      if (stats) {
        notes.push('绝对值最小值 '+stats.minAbs+'，最大值 '+stats.maxAbs)
        if (stats.nonzeroMinAbs!=null) notes.push('非零方向的绝对值最小值 '+stats.nonzeroMinAbs+'，最大值 '+stats.nonzeroMaxAbs)
      }
      if (counts?.length) {
        distributions.push([name,item])
        notes.push('共 '+counts.length+' 种取值，见分布明细。')
      }
      metrics.add([item.title,numeric(item.value),notes.filter(Boolean).join('\n'),item.id])
    }
    metrics.end()
  }
  let detail, size=0, index=0
  for (const [name,item] of distributions) {
    const total=item.counts.reduce((s,row)=>s+Number(row.count),0)
    for (const row of item.counts) {
      if (!detail || size>=1048573) {
        detail?.end()
        index++
        size=0
        detail=table(book,'分布明细'+(index===1?'':' '+index),
          '占比按各组指标的次数合计计算。可按结果来源和指标筛选。',[
            ['结果来源',22],['指标',28],['取值',22],['次数',22],['占比',20,'0.000000%']
          ])
      }
      detail.add([name,item.title,numeric(row.value),numeric(row.count),total?Number(row.count)/total:0])
      size++
    }
  }
  detail?.end()
}

// Write a complete workbook before replacing a file confirmed by the native dialog.
async function exportExcel(target,mode,result) {
  const temp=await fs.mkdtemp(path.join(path.dirname(target),'.bf-excel-'))
  const staged=path.join(temp,'report.xlsx')
  try {
    const handle=await fs.open(staged,'wx')
    const stream=handle.createWriteStream()
    const done=finished(stream)
    const book=new ExcelJS.stream.xlsx.WorkbookWriter({stream,useStyles:true,useSharedStrings:false})
    try {
      sheets(book,mode,result)
      await Promise.all([book.commit(),done])
    } catch (e) {
      stream.destroy()
      await done.catch(()=>{})
      throw e
    }
    await fs.rename(staged,target)
  } finally {
    await fs.rm(temp,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
  }
}
module.exports={exportExcel,sheets}
