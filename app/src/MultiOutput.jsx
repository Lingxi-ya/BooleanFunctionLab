import React, { useState } from 'react'
import { droppedPaths, useRecognition, FormatNote, PasteSwitch } from './InputPreview'
import { SaveLocation, ReportActions, useSaveLocation } from './SaveLocation.jsx'
import './multi-output.css'

export const groups = [
  { extended: true, title: '输出分布', subtitle: '统计全部输出值及其原像', items: [
    ['balance', '平衡性', '各输出出现次数是否相同'],
    ['image_size', '像集大小', '实际出现和缺失的输出值个数'],
    ['fibers', '原像大小分布', '按原像个数统计输出，包含未出现的值'],
    ['fixed_points', '不动点数', '当 n = m 时统计满足 F(x) = x 的输入']
  ] },
  { extended: true, title: '坐标性质', subtitle: 'f1 为输出最高位', items: [
    ['coordinate_weights', '坐标汉明重量', '每个坐标输出 1 的次数'],
    ['coordinate_degrees', '坐标代数次数', '依次列出每个坐标的 ANF 次数'],
    ['max_degree', '最大代数次数', '坐标函数中最高的 ANF 次数']
  ] },
  { extended: true, title: '分量代数性质', subtitle: '检查所有非零输出分量', items: [
    ['min_degree', '最小代数次数', '全部非零分量中的最低次数'],
    ['ai', '代数免疫阶 AI', '一般情形 n≤8、m≤6，常数或仿射分量可直接判定']
  ] },
  { spectral: true, title: '频谱与非线性', subtitle: '统计全部非零输出分量', items: [
    ['nonlinearity', '向量非线性度', '所有非零输出分量中的最小值'],
    ['resiliency', '弹性阶', '低重量 Walsh 系数判据'],
    ['bent', '多输出 Bent', '全部非零分量满足 Bent 条件'],
    ['almost_optimal', '几乎最优', '比较书中相应维数门槛']
  ] },
  { title: 'S 盒差分分析', subtitle: '差分分布表 DDT 与相关指标', items: [
    ['diff_uniformity', '差分均匀度', 'DDT 非零输入差分行的最大值'],
    ['diff_probability', '最大差分概率', '差分均匀度除以 2ⁿ'],
    ['diff_deviation', '差分最大偏差', 'DDT 单元偏离理想均值的最大值'],
    ['diff_stddev', '差分标准差', '全体非零差分单元的均方根'],
    ['pn', 'PN 判定', '完全非线性'],
    ['apn', 'APN 判定', '方阵且差分均匀度为 2']
  ] },
  { title: 'S 盒线性分析', subtitle: '线性近似表 LAT 与相关指标', items: [
    ['linearity', '最大线性相关幅度', '非零输入和输出掩码的最大 |LAT|'],
    ['linear_bias', '最大绝对线性偏差', '相关幅度换算为概率偏差'],
    ['linear_probability', '最佳线性近似概率', '等式或互补式的最大命中概率'],
    ['ab', 'AB 判定', '结合 APN 与非线性度']
  ] }
]
const metricTitles = new Map(groups.flatMap(group => group.items.map(([id, title]) => [id, title])))
const defaults = new Set(['balance', 'nonlinearity', 'diff_uniformity', 'linearity'])
function baseName(path) { return path?.split(/[\\/]/).pop() || '' }

function MetricTile({ item, active, onClick }) {
  const [id, title, detail] = item
  return <button className={`metric-tile ${active ? 'selected' : ''}`} type="button" onClick={() => onClick(id)} aria-pressed={active}>
    <span className="tick">{active ? '✓' : ''}</span><span><strong>{title}</strong><small>{detail}</small></span>
  </button>
}

export default function MultiOutput({onGuide,onMetrics}) {
  const [input, setInput] = useState('')
  const location = useSaveLocation('vector')
  const outputDir = location.folder
  const [manualN, setN] = useState('')
  const [manualM, setM] = useState('')
  const [kind, setKind] = useState('auto')
  const [radix, setRadix] = useState('auto')
  const [layout, setLayout] = useState('auto')
  const [paste, setPaste] = useState(false)
  const [text, setText] = useState('')
  const source = paste ? {text} : {input}
  const preview = useRecognition({...source, vector:true, kind, radix, layout, n:manualN, m:manualM})
  const n = manualN || preview?.n || 4
  const m = manualM || preview?.m || 4
  const transpose = layout === 'rows' || (layout === 'auto' && preview?.transpose)
  const [metrics, setMetrics] = useState(defaults)
  const [ddt, setDdt] = useState(false)
  const [lat, setLat] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const extended = Number(n) > 12 || Number(m) > 8
  const valid = Number.isInteger(+n) && Number.isInteger(+m) && +n <= 26 && +m >= 1 && +m <= +n
  const spectrumLimit = +n <= 22 ? 34 : 30
  const spectrumAllowed = +n + +m <= spectrumLimit
  const exportHint = +n > 16 ? '只导出定宽十六进制真值表，约 ' +
    ((Math.ceil(+m / 4)+1) * 2 ** (+n - 20)).toFixed(1) + ' MiB' : '导出二进制真值表与坐标 ANF'
  const unavailable = result?.results?.filter(item => item.value === '超出范围').map(item => metricTitles.get(item.id) || item.title) || []
  const tableAllowed = !extended && Number(n) + Number(m) <= 17
  const visibleGroups = extended ? groups.filter(group => group.extended || (group.spectral && spectrumAllowed)) : groups
  const ids = visibleGroups.flatMap(group => group.items.map(item => item[0]))
  const activeIds = ids.filter(id => metrics.has(id))
  const count = activeIds.length
  const toggle = id => setMetrics(current => { const next = new Set(current); next.has(id) ? next.delete(id) : next.add(id); return next })
  const resetFormat = () => {
    setN(''); setM(''); setKind('auto'); setRadix('auto'); setLayout('auto')
    setResult(null); setError('')
  }
  async function importFile(dropped) {
    if (busy) return
    try {
      const path = dropped ? (await droppedPaths(dropped))[0] : await window.vbfDesktop.pickInput()
      if (path) { setInput(path); resetFormat() }
    } catch (e) {
      setInput(''); setResult(null); setError(e.message || '无法导入文件。')
    }
  }
  const chooseInput = () => importFile()
  const dropInput = event => {
    event.preventDefault()
    if (event.dataTransfer.files.length) importFile(Array.from(event.dataTransfer.files))
  }
  const run = async () => {
    if (!valid) { setError('请输入满足 1 ≤ m ≤ n ≤ 26 的整数。'); return }
    setBusy(true); setError(''); setResult(null)
    try {
      const data = await window.vbfDesktop.analyze({ ...source, layout, outputDir, n: Number(n), m: Number(m), kind, radix, transpose, metrics: activeIds, ddt: tableAllowed && ddt, lat: tableAllowed && lat })
      if (!data.ok) setError(data.error || '计算失败。')
      else setResult(data)
    } catch (e) { setError(e.message || String(e)) }
    finally { setBusy(false) }
  }
  return <div className="multi-page">
    <main className="main">
      <header className="topbar"><span>工作台 <b>/</b> 多输出布尔函数</span><span className="local-dot">● 本地模式</span></header>
      <div className="content">
        <div className="heading"><div><div className="eyebrow">CRYPTOGRAPHIC FUNCTION ANALYSIS</div><h1>多输出布尔函数安全性分析</h1><p>从真值表或坐标 ANF 导入向量函数，按维数选择可用指标。</p></div><div className="heading-symbol">F<span>₂ⁿ → F₂ᵐ</span></div></div>
        <div className="step"><span>01</span><div><h2>导入函数</h2><p>{kind === 'anf' ? '按 f1 至 fm 导入坐标 ANF' : transpose ? '每行一个坐标函数，行内按输入 0 到 2ⁿ−1 排列' : '输出词按输入 0 到 2ⁿ−1 的顺序排列，或导入坐标 ANF'}</p></div></div>
        <section className="surface input-surface">
          <PasteSwitch onGuide={onGuide} paste={paste} toggle={() => { setPaste(!paste); resetFormat() }} />
          {paste ? <textarea className="function-text" aria-label="多输出函数" value={text}
            placeholder="例如 [0, 2, 3, 1] 或逐行粘贴 f1、f2 的表达式"
            onChange={e => { setText(e.target.value); setResult(null); setError('') }} /> :
          <div className={`dropzone ${input ? 'filled' : ''}`} onDragOver={e => e.preventDefault()} onDrop={dropInput}>
            <div className="drop-icon">⇧</div><div className="drop-copy"><strong>{input ? baseName(input) : '拖入函数文件或点击浏览'}</strong><small>{input || (kind === 'anf' ? '首行声明 n、m，后续为 f1 至 fm 的 ANF' : transpose ? '每行一个坐标函数，按 f1 至 fm 排列' : '支持真值表及坐标 ANF')}</small></div><button type="button" onClick={chooseInput}>{input ? '更换文件' : '浏览文件'}</button>
          </div>}
          <FormatNote info={preview} vector />
          <label className="input-type">输入类型 <select value={kind} onChange={e => { setKind(e.target.value); if (e.target.value === 'anf') setLayout('auto'); setResult(null); setError('') }}><option value="auto">自动识别</option><option value="truth">真值表</option><option value="anf">代数正规型 ANF</option></select></label>
          <div className="settings">
            <label>输入位数 n<input type="number" min="1" max="26" value={manualN} placeholder={preview?.n || '自动'} onChange={e => { setN(e.target.value); setResult(null); setError('') }} /></label>
            <label>输出位数 m<input type="number" min="1" max={Math.min(Number(n) || 26, 26)} value={manualM} placeholder={preview?.m || '自动'} onChange={e => { setM(e.target.value); setResult(null); setError('') }} /></label>
            <label>真值表进制<select value={radix} disabled={kind === 'anf'} onChange={e => { setRadix(e.target.value); setError(''); setResult(null) }}><option value="auto">自动识别</option><option value="dec">十进制</option><option value="hex">十六进制</option><option value="bin">二进制</option></select></label>
          </div>
          <label className="input-type layout-field">数据排列 <select value={layout} disabled={kind === 'anf'} onChange={e => { setLayout(e.target.value); setResult(null); setError('') }}>
            <option value="auto">自动识别</option><option value="words">逐词排列</option><option value="rows">转置 · 每行一个坐标</option>
          </select></label>
          <SaveLocation location={location} paste={paste} disabled={busy}/>
          <p className="hint">{kind === 'anf' ? <>ANF 首行写 <code>n=4; m=4</code>，后续写 <code>f1 = 1 + x4 + ...</code> 至 <code>f4 = ...</code>。留空位数可自动推断，<code>+</code> 表示异或。</> : transpose ? <>转置示例（4×4 PRESENT，十六进制）：四行分别为 <code>9B70</code>、<code>E16C</code>、<code>32E5</code>、<code>59A6</code>。保留行首 0；转置后仍导出标准逐词真值表。</> : <>例如 4×4 PRESENT S 盒：<code>C 5 6 B 9 0 A D 3 E F 8 4 7 1 2</code>。也可导入 <code>n=4; m=4</code> 开头的坐标 ANF。</>}</p>
        </section>
        <div className="step step-two"><span>02</span><div><h2>选择指标</h2><p>{!valid ? '请先核对输入输出位数' : !extended ? '基础与代数统计最高支持 26→26' : spectrumAllowed ? '已显示可选指标，全分量频谱统计可能耗时较长' : '当前仅显示基础与代数项，频谱统计要求 n+m≤' + spectrumLimit}</p></div><div className="selection"><button type="button" onClick={onMetrics}>指标说明</button> 已选 {count} 项 <button onClick={() => setMetrics(new Set(ids))}>全选</button><button onClick={() => setMetrics(new Set())}>清空</button></div></div>
        <div className="groups">{visibleGroups.map(group => <section className="surface metric-group" key={group.title}><div className="group-head"><div><h3>{group.title}</h3><p>{group.subtitle}</p></div><span>{group.items.length} 项</span></div><div className="tiles">{group.items.map(item => <MetricTile key={item[0]} item={item} active={metrics.has(item[0])} onClick={toggle} />)}</div></section>)}</div>
        <section className="surface tables"><div><strong>完整表格导出</strong><p>{tableAllowed ? '按需导出完整表格' : '完整表格要求 n≤12、m≤8 且 n+m≤17'}</p></div><label><input type="checkbox" disabled={!tableAllowed} checked={tableAllowed && ddt} onChange={e => setDdt(e.target.checked)} /> 差分分布表 DDT.csv</label><label><input type="checkbox" disabled={!tableAllowed} checked={tableAllowed && lat} onChange={e => setLat(e.target.checked)} /> 线性近似表 LAT.csv</label></section>
        <div className="action"><div><strong>{busy ? '本机计算中' : '准备开始'}</strong><p>{valid ? exportHint : '请输入满足 1 ≤ m ≤ n ≤ 26 的整数。'}</p></div><button disabled={!location.ready || !preview?.ok || busy || !valid} onClick={run}>{busy ? '正在计算…' : '开始分析 →'}</button></div>
        {error && <div className="error">{error}</div>}
        {result && <section className="results"><div className="step"><span>✓</span><div><h2>分析结果</h2><p>{result.input?.name} · {result.input?.n} 输入位 / {result.input?.m} 输出位 · {result.input?.transposed ? '已转置输入 · ' : ''}{result.input?.permutation ? '置换 S 盒' : '向量函数'}</p></div></div><div className="success">{unavailable.length ? '部分指标超出范围，未计算 ' + unavailable.join('、') : '计算完成 · 指标由本地 C++ 引擎生成'}</div><div className="cards">{result.results?.length ? result.results.map(item => <article className="result-card" key={item.id}><small>{item.title === item.id ? metricTitles.get(item.id) || item.title : item.title}</small><strong>{item.value}</strong><p>{item.detail}</p></article>) : <div className="empty">未选择指标，已导出规范化文件。</div>}</div><ReportActions mode="vector" result={result}/><div className="surface files"><strong>生成的文件</strong><div>{result.files?.map(file => <button key={file} onClick={() => window.vbfDesktop.openFile(file)}>{baseName(file)} ↗</button>)}</div></div></section>}
        <footer>多输出布尔函数安全性分析 · 本机离线运行</footer>
      </div>
    </main>
  </div>
}
