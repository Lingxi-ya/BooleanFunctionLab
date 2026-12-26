import React, { useState, useEffect, useMemo } from 'react'
import './input-preview.css'

export async function droppedPaths(files, limit = 1) {
  if (files.length > limit) throw new Error(limit === 2 ? '最多拖入两份函数文件。' : '请一次只拖入一份函数文件。')
  const paths = await Promise.all(files.map(file => window.bfDesktop.pathForFile(file)))
  if (!paths.length || paths.some(p => !p)) throw new Error('请拖入本地文件，或点击浏览选择文件。')
  return paths
}
export function useRecognition({input, text, n, m, vector, kind, radix, layout}) {
  const request = useMemo(() => ({input, text, n, m, vector, kind, radix, layout}),
    [input, text, n, m, vector, kind, radix, layout])
  const [state, setState] = useState(null)
  const active = text != null ? Boolean(text.trim()) : Boolean(input)
  useEffect(() => {
    if (!active) { setState(null); return }
    let stale = false
    const timer = setTimeout(async () => {
      let result
      try { result = await window.bfDesktop.inspect(request) }
      catch (e) { result = {ok:false, error:e.message} }
      if (!stale) setState({request, result})
    }, text != null ? 240 : 40)
    return () => { stale = true; clearTimeout(timer) }
  }, [request,active])
  return !active ? null : state?.request === request ? state.result : {pending:true}
}

export function FormatNote({info, vector, title}) {
  if (!info) return null
  const size = info.n ? (vector ? info.n + ' → ' + info.m : info.n + ' 元') : ''
  return <div className={'format-note' + (info.error ? ' invalid' : '')} role="status">
    {title && <b>{title}　</b>}
    {info.pending ? '正在识别…' : info.error || [info.label, size, info.note].filter(Boolean).join(' · ')}
  </div>
}

export function PasteSwitch({paste, toggle, onGuide}) {
  return <div className="paste-switch"><button type="button" onClick={toggle}>{paste ? '选择文件' : '粘贴输入'}</button>
    <span>{paste ? '直接粘贴真值表、数组或 ANF' : 'TXT / CSV / TSV / ANF / HEX / JSON / BIN'}</span>
    <button className="guide-link" type="button" onClick={onGuide}>输入格式说明</button></div>
}
