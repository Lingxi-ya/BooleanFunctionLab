import React, { useEffect, useState } from 'react'
import { droppedPaths, useRecognition, FormatNote } from './InputPreview'
import { SaveLocation, ReportActions, useSaveLocation } from './SaveLocation.jsx'
import './mspace.css'

export default function MSpace({ visible, onGuide, FileDrop, transfer, busy, setBusy }) {
  const location = useSaveLocation('mspace')
  const outputDir = location.folder
  const [input, setInput] = useState('')
  const [text, setText] = useState('')
  const [paste, setPaste] = useState(false)
  const [radix, setRadix] = useState('auto')
  const [legacyHex, setLegacyHex] = useState(false)
  const [lo, setLo] = useState('')
  const [hi, setHi] = useState('')
  const [threads, setThreads] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const clear = () => { setResult(null); setError(''); setCopied(false) }
  const info = useRecognition({ input:paste ? undefined : input, text:paste ? text : undefined, radix })
  function selectFile(path) {
    clear()
    if (!path) return
    setRadix('auto')
    setInput(path); setPaste(false)
  }
  useEffect(() => {
    if (transfer) {
      selectFile(transfer.input)
      setRadix('bin'); setLo(''); setHi('')
    }
  }, [transfer])
  useEffect(() => {
    if (!busy) return
    const start = Date.now()
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [busy])
  async function importFile(dropped) {
    if (busy) return
    try {
      const files = dropped ? await droppedPaths(dropped) : await window.bfDesktop.pickFiles(1)
      if (files?.[0]) selectFile(files[0])
    } catch (e) {
      clear(); setInput(''); setError(e.message || '无法导入文件。')
    }
  }
  async function run() {
    clear(); setElapsed(0); setBusy(true)
    try {
      const data = await window.mspaceDesktop.run({ input, outputDir, text: paste ? text : undefined, radix, legacyHex, lo, hi, threads })
      if (data.ok) setResult(data)
      else setError(data.error)
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  async function copy() {
    const rows = result.rows.map(row => row.m + '\t' + row.count)
    try {
      await navigator.clipboard.writeText(['维数 m\tM 子空间个数', ...rows].join('\r\n'))
      setCopied(true)
    } catch { setError('无法写入剪贴板，请在结果表中手动复制。') }
  }
  if (!visible) return null
  return <main className="main-content ms-page">
    <div className="topbar"><div className="breadcrumb">工作空间 <span>/</span> M 子空间计数</div><div className="topbar-status"><span className="online-dot"/> 本地计数引擎 v3.3</div></div>
    <div className="content-wrap">
      <header className="page-header"><div><div className="page-kicker">M-SUBSPACE COUNTER</div><h1>M 子空间计数</h1><p>逐维统计使二阶导数恒为零的线性子空间。支持 1–26 元单输出布尔函数。</p></div><div className="header-decoration">U<span>⊆ 𝔽₂ⁿ</span></div></header>
      <fieldset disabled={busy} onChange={clear} className="ms-inputs">
        <div className="step-line"><span className="step-number">01</span><div><h2>导入函数</h2><p>按 f(0) 到 f(2ⁿ−1) 排列，保留前导零。也可直接导入 ANF。</p></div>
          <div className="selection-actions"><button onClick={() => { clear(); setPaste(!paste) }}>{paste ? '选择文件' : '粘贴输入'}</button>
            <button type="button" className="guide-link" onClick={onGuide}>输入格式说明</button></div>
        </div>
        <section className="surface ms-panel">
          {paste ? <textarea aria-label="粘贴真值表" placeholder="例如 01001011" value={text} onChange={e => setText(e.target.value)} /> :
            <FileDrop index="函数文件" title="拖入真值表或 ANF" subtitle="支持 TXT、CSV、TSV、ANF、HEX、JSON、BIN" filePath={input}
              onBrowse={() => importFile()} onFiles={importFile} />}
          <FormatNote info={info} />
          <div className="ms-grid">
            <label>输入进制<select value={radix} onChange={e => setRadix(e.target.value)}><option value="auto">自动识别</option><option value="bin">二进制</option><option value="hex">十六进制</option></select></label>
            <label>十六进制位序<select disabled={radix === 'bin'} value={legacyHex ? 'old' : 'lab'} onChange={e => setLegacyHex(e.target.value === 'old')}><option value="lab">实验室 · 左端最高位为 f(0)</option><option value="old">原 v3.3 · 右端最低位为 f(0)</option></select></label>
          </div>
        </section>
        <div className="step-line"><span className="step-number">02</span><div><h2>设置维数范围</h2><p>留空默认 1 至 ⌊n/2⌋，至少计算一维。只求某一维时，两栏填相同数值。</p></div></div>
        <section className="surface ms-panel ms-grid ms-range">
          <label>最小维数 m<input type="number" min="1" max="26" placeholder="1" value={lo} onChange={e => setLo(e.target.value)} /></label>
          <label>最大维数 m<input type="number" min="1" max="26" placeholder="⌊n/2⌋" value={hi} onChange={e => setHi(e.target.value)} /></label>
          <label>线程数<input type="number" min="0" max="1024" placeholder="自动分配" value={threads} onChange={e => setThreads(e.target.value)} /></label>
        </section>
        <SaveLocation counter location={location} disabled={busy}/>
      </fieldset>
      <div className="action-bar"><div><strong>{busy ? '正在计数 · ' + elapsed + ' 秒' : result ? '计数完成' : '准备计数'}</strong>
        <p>{busy ? '可切换到其他模块。中止后不显示部分结果。' : '耗时与函数结构有关，结果按十进制整数显示。'}</p></div>
        {busy ? <button className="run-button" onClick={() => window.mspaceDesktop.cancel()}>中止计数</button> :
          <button className="run-button" disabled={!location.ready || !info?.ok} onClick={run}>开始计数 →</button>}
      </div>
      {error && <p role="alert" className="ms-error">{error}</p>}
      {result && <section className="surface ms-panel ms-results">
        <div className="step-line"><div><h2>{result.n} 元 · 逐维计数</h2><p>{result.format} · 耗时 {result.seconds} 秒</p></div>
          <div className="selection-actions"><button onClick={copy}>{copied ? '已复制' : '复制结果'}</button></div></div>
        <table><thead><tr><th>维数 m</th><th>M 子空间个数</th></tr></thead><tbody>
          {result.rows.map(row => <tr key={row.m}><td>{row.m}</td><td>{row.count}</td></tr>)}
        </tbody></table>
        <ReportActions mode="mspace" result={result}/>
        <details><summary>查看计算详情</summary><pre>{result.log}</pre></details>
      </section>}
    </div>
  </main>
}
