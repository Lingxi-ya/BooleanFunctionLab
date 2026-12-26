import React, { useState } from 'react'
import reference from './metric-reference.json'
import './metric-guide.css'

const limits = {
  scalar: '1 ≤ n ≤ 26',
  vector: '1 ≤ m ≤ n ≤ 26',
  spectrum: 'n ≤ 22 时 n+m ≤ 34，n ≥ 23 时 n+m ≤ 30',
  summary: 'n ≤ 12 且 m ≤ 8',
  table: 'n ≤ 12、m ≤ 8 且 n+m ≤ 17'
}
const notation = {
  single: [
    ['代数正规型', 'f(x) = ⊕_{S} c_{S} ∏_{i∈S} x_{i}', 'S 是变量下标集合，c 为二元系数。空集对应常数项。'],
    ['Walsh 谱', 'W_{f}(a) = ∑_{x} (−1)^{f(x) ⊕ a·x}', 'a 遍历全部 n 位掩码。谱值等于两者相同与不同的输入个数之差。'],
    ['导数与自相关', 'D_{a}f(x) = f(x) ⊕ f(x ⊕ a)\nC_{f}(a) = ∑_{x} (−1)^{Dₐf(x)}', 'a 为平移方向，C 取值为 N 减去导数重量的两倍。']
  ],
  multi: [
    ['坐标与分量', 'F = (f₁, …, fₘ) ,   F_{b}(x) = b·F(x)', 'b 为 m 位掩码。非零分量指 b ≠ 0，所得函数仍可能恒为零。'],
    ['输出分布', 'M = 2^{m} ,   h(y) = # { x ∣ F(x) = y }', 'M 是可能的输出值总数，h(y) 是输出 y 的原像大小。'],
    ['向量 Walsh 谱', 'W_{F}(a,b) = ∑_{x} (−1)^{a·x ⊕ b·F(x)}', 'a 为 n 位输入掩码，b 为 m 位输出掩码。D(a,y) 的定义见完整表格。']
  ]
}

function Formula({text}) {
  return <div className="metric-equation">{text.split(/([_^]\{[^}]*\})/).map((part,i) => {
    if (part.startsWith('^{')) return <sup key={i}>{part.slice(2,-1)}</sup>
    if (part.startsWith('_{')) return <sub key={i}>{part.slice(2,-1)}</sub>
    return part
  })}</div>
}
function scope(group,multi) {
  if (!multi) return limits.scalar
  if (group.table) return limits.table
  if (group.spectral) return limits.spectrum
  return group.extended ? limits.vector : limits.summary
}

export default function MetricGuide({origin, onBack, scalarGroups, vectorGroups}) {
  const [topic,setTopic] = useState(origin==='multi'?'multi':'single')
  const [query,setQuery] = useState('')
  const [category,setCategory] = useState('')
  const multi = topic === 'multi'
  const groups = multi ? [...vectorGroups, {title:'完整表格',table:true,items:[['ddt','差分分布表 DDT'],['lat','线性近似表 LAT']]}]
    : [...scalarGroups,{title:'双函数互相关',items:[['crosscorr_dist','互相关值分布']]}]
  const needle = query.trim().toLowerCase()
  const visible = groups.filter(g=>!category || g.title===category).map(g=>({...g,
    items:g.items.filter(([id,name])=>[name,id,g.title,g.subtitle,...reference[topic][id],scope(g,multi)].join(' ').toLowerCase().includes(needle))
  })).filter(g=>g.items.length)
  function select(key) { setTopic(key); setCategory(''); setQuery('') }
  return <main className="main-content format-guide metric-guide">
    <div className="topbar">
      <div className="breadcrumb">使用帮助 <span>/</span> 指标说明</div>
      <button type="button" className="guide-back" onClick={onBack}>← 返回{({single:'单输出分析',multi:'多输出分析',mspace:'M 子空间计数'})[origin]}</button>
    </div>
    <div className="content-wrap">
      <header className="page-header"><div>
        <div className="page-kicker">METRIC REFERENCE</div>
        <h1>指标说明</h1>
        <p>下列范围是当前版本允许的规模。单次引擎调用限时 300 秒，实际可完成的规模还取决于输入、所选指标和可用内存。</p>
      </div></header>
      <div className="guide-topics" role="group" aria-label="指标类型">
        <button type="button" aria-pressed={!multi} onClick={()=>select('single')}>单输出 · {scalarGroups.flatMap(g=>g.items).length+1} 项</button>
        <button type="button" aria-pressed={multi} onClick={()=>select('multi')}>多输出 · {vectorGroups.flatMap(g=>g.items).length} 项与 2 张表</button>
      </div>
      <section className="reference-scope">
        <strong>{multi?'多输出范围':'单输出范围'}</strong>
        <span>{multi?'1 ≤ m ≤ n ≤ 26。全分量频谱最高支持 17 → 17 等宽输入。n ≤ 16 导出二进制真值表和坐标 ANF，更大规模导出定宽十六进制真值表。':'1 ≤ n ≤ 26。一般函数 AI 到 12 元，FAI 到 6 元。n ≤ 20 导出真值表和 ANF，21–26 元导出真值表。'}</span>
      </section>
      <details className="reference-symbols surface">
        <summary>符号约定与基础公式 <span>N = 2ⁿ　⊕ 异或　· 模 2 内积　wt 汉明重量　# 计数</span></summary>
        <p>n 是输入位数，x 遍历全部 N 个二进制向量。Σ 按整数求和，⊕ 表示模 2 相加。函数乘积按点计算。d<sub>H</sub> 表示汉明距离。</p>
        {notation[topic].map(([name,formula,note])=><div className="symbol-row" key={name}><b>{name}</b><Formula text={formula}/><span>{note}</span></div>)}
      </details>
      <div className="reference-tools">
        <input type="search" aria-label="搜索指标" placeholder={multi?'搜索名称、缩写或定义，如 DDT、分量':'搜索名称、缩写或定义，如 AI、非线性度'} value={query} onChange={e=>setQuery(e.target.value)}/>
        <select aria-label="选择指标分类" value={category} onChange={e=>setCategory(e.target.value)}>
          <option value="">全部分类</option>{groups.map(g=><option key={g.title}>{g.title}</option>)}
        </select>
        <span role="status">共 {visible.reduce((n,g)=>n+g.items.length,0)} 条</span>
      </div>
      {!visible.length && <p className="reference-empty">没有匹配的条目。<button onClick={()=>select(topic)}>清除筛选</button></p>}
      {visible.map(group=><section key={group.title}>
        <h2>{group.title}</h2>
        <div className="reference-list">{group.items.map(([id,name])=>{
          const [definition,formula,note,range] = reference[topic][id]
          return <article key={id} className="surface reference-item">
            <header><h3>{name}</h3><span>{range || scope(group,multi)}</span></header>
            <p>{definition}</p>
            <Formula text={formula}/>
            <p className="reference-note">{note}</p>
          </article>
        })}</div>
      </section>)}
      <button type="button" className="reference-top" onClick={()=>window.scrollTo(0,0)}>↑ 回到顶部</button>
    </div>
  </main>
}
