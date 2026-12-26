const fs = require('node:fs/promises')
const path = require('node:path')
const labels = { scalar:'单输出分析', vector:'多输出分析', mspace:'M子空间计数' }

function reportText(mode, result) {
  const lines = [labels[mode]]
  for (const input of result.inputs || (result.input ? [result.input] : [])) {
    lines.push(input.name + '  ' + input.n + (mode==='vector' ? ' → ' + input.m : ' 元'))
  }
  if (mode==='mspace') {
    if (result.detected?.[0]?.name) lines.push(result.detected[0].name)
    lines.push(result.n+' 元  '+(result.format || ''), '维数 m\tM 子空间个数')
    for (const row of result.rows) lines.push(row.m+'\t'+row.count)
  }
  for (const [title,items] of [['分析结果',result.results],['EA 变换后',result.transformedResults]]) {
    if (!items?.length) continue
    lines.push('',title)
    for (const item of items) {
      lines.push('',item.title+'  '+item.value)
      if (item.detail) lines.push(item.detail)
      if (item.counts) {
        const stats = item.stats
        if (stats) {
          lines.push('绝对值最小值  '+stats.minAbs+'  最大值  '+stats.maxAbs)
          if (stats.nonzeroMinAbs!=null) lines.push('非零方向绝对值最小值  '+stats.nonzeroMinAbs+'  最大值  '+stats.nonzeroMaxAbs)
        }
        lines.push('取值\t次数')
        for (const row of item.counts) lines.push(row.value+'\t'+row.count)
      }
    }
  }
  if (result.files?.length) lines.push('','输出文件',...result.files.map(file=>path.basename(file)))
  return lines.join('\r\n')+'\r\n'
}

async function writeReport(target,mode,result,flag,excelWriter) {
  const ext = path.extname(target).toLowerCase()
  if (ext === '.xlsx') return (excelWriter || require('./excel-report.cjs').exportExcel)(target,mode,result)
  if (!['.json','.txt'].includes(ext)) throw new Error('报告请使用 .xlsx、.txt 或 .json 扩展名。')
  const content = ext === '.json' ? JSON.stringify(result,null,2) : '\uFEFF'+reportText(mode,result)
  await fs.writeFile(target,content,{flag,encoding:'utf8'})
}

// Native exporters already select an unused run directory. Keep the report beside their files.
async function finishResult(mode,requestedDir,result) {
  if (!result.ok) return result
  const folder = result.files?.[0] ? path.dirname(result.files[0]) : requestedDir
  if (folder) result.outputDir = folder
  if (!requestedDir) return result
  try {
    await fs.mkdir(folder,{recursive:true})
    for (let i=1;i<=10000;i++) {
      const file = path.join(folder,labels[mode]+(i===1?'':'-'+i)+'.txt')
      try {
        await writeReport(file,mode,result,'wx')
        result.reportFile = file
        return result
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
      }
    }
    throw new Error('同名文件过多，请换一个目录。')
  } catch (error) {
    result.reportError = '报告未能自动保存，请另存为。'+error.message
    return result
  }
}

async function saveReportAs(choose,mode,result,format='txt',excelWriter) {
  if (!Object.hasOwn(labels,mode) || !result?.ok) throw new Error('请先完成计算。')
  const excel = {name:'Excel 工作簿',extensions:['xlsx']}
  const onlyExcel = format === 'xlsx'
  const selected = await choose({
    title:onlyExcel ? '导出 Excel 工作簿' : '分析报告另存为',
    defaultPath:path.join(result.outputDir || '',labels[mode]+'-报告'+(onlyExcel?'.xlsx':'.txt')),
    filters:onlyExcel ? [excel] : [{name:'文本报告',extensions:['txt']},excel,{name:'JSON 数据',extensions:['json']}]
  })
  if (selected.canceled || !selected.filePath) return ''
  if (onlyExcel && path.extname(selected.filePath).toLowerCase()!=='.xlsx') throw new Error('Excel 工作簿请使用 .xlsx 扩展名。')
  // The native Save As dialog handles replacement confirmation.
  await writeReport(selected.filePath,mode,result,'w',excelWriter)
  return selected.filePath
}
module.exports = { finishResult,saveReportAs }
