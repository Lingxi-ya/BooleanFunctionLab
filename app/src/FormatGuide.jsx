import React, { useRef, useState } from 'react'
import examples from './format-examples.json'
import './format-guide.css'

const sections = { single:'单输出', multi:'多输出', mspace:'M 子空间', files:'文件与排错' }
const files = [
  ['TXT · CSV · TSV', '文本使用 UTF-8 或带 BOM 的 UTF-16。支持空格、制表符、逗号、分号和换行。Excel 表格可以直接复制单元格，也可另存为 CSV。'],
  ['ANF · HEX', '文件扩展名提示函数类型或进制。ANF 使用变量、常数、乘积和异或。HEX 表示十六进制文本，保留前导零。'],
  ['JSON', '支持数组或包含 table、truth、values、sbox、anf 字段之一的对象。可声明 n、m、radix 和 transpose。请使用标准 JSON 双引号。'],
  ['BIN', '这是原始字节文件。单输出每字节 8 位，最高位在前。多输出每字节一个输出，默认 m 为 n 与 8 的较小值。字符 0 和 1 组成的文本请用 TXT。'],
  ['超过 2 MiB', '自动规范化适用于不超过 2 MiB 的文本。更大的文本请用原生 TXT 文件，大段单输出粘贴使用原生语法。多输出可手动指定 n、m、进制和排列。']
]
const issues = [
  ['识别的位数不对', '检查前导零和进制。ANF 如果省略高编号变量，请显式填写 n。多输出如果最高位恒为零，请手动填写 m。'],
  ['真值表长度不符', '单输出须有 2ⁿ 位。多输出逐词格式须有 2ⁿ 个输出词，转置格式须有 m 行，每行展开为 2ⁿ 位。'],
  ['表格提示索引错误', '从 0 开始按输入顺序排列。检查缺行和重复行。没有表头或箭头时，普通数值列都按数据处理。'],
  ['找不到结果文件', '文件导入默认保存在源文件旁。粘贴默认保存在文档目录的 BooleanFunctionLab 下。单输出和多输出的子目录分别为 bf_output 和 vbf_output。']
]

function Example({sample}) {
  const [name, text, note] = sample
  const code = useRef(null)
  const [status, setStatus] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('已复制')
    } catch {
      if (!code.current) return
      window.getSelection().selectAllChildren(code.current)
      setStatus('请按 Ctrl+C')
    }
    setTimeout(() => setStatus(''), 2000)
  }
  return <article className="surface guide-example">
    <div className="guide-example-head">
      <h3>{name}</h3>
      <button type="button" onClick={copy} aria-label={'复制' + name}>
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <rect x="7" y="7" width="10" height="11" rx="2"/><path d="M4.5 13H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v.5"/>
        </svg><span aria-live="polite">{status || '复制'}</span>
      </button>
    </div>
    <pre><code ref={code}>{text}</code></pre>
    <p>{note}</p>
  </article>
}

function Notes({items}) {
  return <dl className="surface guide-notes">{items.map(([title,text]) =>
    <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
}

export default function FormatGuide({origin, onBack}) {
  const [topic, setTopic] = useState(origin)
  const data = examples[topic]
  return <main className="main-content format-guide">
    <div className="topbar">
      <div className="breadcrumb">使用帮助 <span>/</span> 输入格式说明</div>
      <button className="guide-back" type="button" onClick={onBack}>← 返回{sections[origin]}{origin === 'mspace' ? '计数' : '分析'}</button>
    </div>
    <div className="content-wrap">
      <header className="page-header"><div>
        <div className="page-kicker">INPUT FORMATS</div>
        <h1>输入格式说明</h1>
        <p>复制示例，返回分析页选择“粘贴输入”。计算前请核对识别出的位数、进制和排列方式。</p>
      </div></header>
      <div className="guide-topics" role="group" aria-label="选择说明类别">
        {Object.entries(sections).map(([id,label]) =>
          <button type="button" key={id} aria-pressed={topic === id} onClick={()=>setTopic(id)}>{label}</button>)}
      </div>
      {data ? <section key={topic}>
        <h2>{data.title}</h2>
        <p className="guide-intro">{data.intro}</p>
        <div className="guide-grid">{data.samples.map(item => <Example key={item[0]} sample={item}/>)}</div>
        <h2>填写提示</h2><Notes items={data.tips}/>
      </section> : <section>
        <h2>文件格式与大小</h2><Notes items={files}/>
        <h2>常见问题</h2><Notes items={issues}/>
      </section>}
    </div>
  </main>
}
