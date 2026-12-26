import React, { useState, useEffect } from 'react'
import './save-location.css'

export function useSaveLocation(mode) {
  const [state, setState] = useState({folder:'', pending:true})
  async function update(action) {
    setState(prev=>({...prev, pending:true, error:''}))
    try {
      const next = await window.bfDesktop.outputFolder(mode, action)
      setState({...next, pending:false})
    } catch (e) {
      setState(prev=>({...prev, pending:false, error:e.message}))
    }
  }
  useEffect(()=>{ update('read') },[mode])
  return {...state, ready:!state.pending && !state.problem && !state.error, update}
}

export function SaveLocation({location, paste, counter = false, disabled}) {
  const {folder, pending, error, problem, update} = location
  const fallback = counter ? '默认只显示计数，可在完成后另存为' : paste ? '默认保存到文档 / BooleanFunctionLab' : '默认保存到源文件旁'
  return <div className="save-location">
    <div className="save-line">
      <strong>保存位置</strong>
      <span className="save-path" title={folder || fallback}>{pending ? '正在检查保存位置…' : folder || fallback}</span>
      <button type="button" onClick={()=>update('pick')} disabled={disabled || pending}>{folder ? '更换文件夹' : '选择文件夹'}</button>
      {(problem || error) && <button type="button" disabled={disabled || pending} onClick={()=>update('read')}>重试</button>}
      {(folder || error) && <button type="button" className="save-reset" disabled={disabled || pending} onClick={()=>update('reset')}>恢复默认</button>}
    </div>
    {folder && !problem && !error && <small>{counter ? '计数完成后自动保存 TXT 报告。' : '自动保存报告和导出文件。若目录非空，将新建 run-* 子目录。'}下次启动自动使用此文件夹。</small>}
    {(error || problem) && <small role="alert">{error || problem}</small>}
  </div>
}

export function ReportActions({mode, result}) {
  const [stored, setStored] = useState(null)
  const [saving, setSaving] = useState(false)
  const status = stored?.result === result ? stored : null
  async function save(format) {
    setSaving(true)
    try {
      const path = await window.bfDesktop.saveReport(mode,result,format)
      if (path) setStored({result,path})
    } catch (e) { setStored({result,error:e.message}) }
    finally { setSaving(false) }
  }
  const report = status?.path || result.reportFile
  const error = status?.error || (!report && result.reportError)
  return <div className="save-location report-actions">
    <div className="save-line">
      <strong>{report ? '已保存报告' : result.outputDir ? '输出目录' : '分析报告'}</strong>
      <span className="save-path" role="status">{report || result.outputDir || '可保存为 Excel、TXT 或 JSON'}</span>
      {result.outputDir && <button type="button" onClick={()=>window.bfDesktop.openOutput(result.outputDir)}>打开输出目录</button>}
      {report && <button type="button" onClick={()=>window.bfDesktop.openOutput(report)}>打开报告</button>}
      <button type="button" disabled={saving} onClick={()=>save('xlsx')}>导出 Excel</button>
      <button type="button" disabled={saving} onClick={()=>save('txt')}>{saving?'保存中…':'报告另存为…'}</button>
    </div>
    {error && <small role="alert">{error}</small>}
  </div>
}
