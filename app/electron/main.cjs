const { extensions, inspect, describe, withImport } = require('./import.cjs')
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { execFile } = require('node:child_process')
const { createCounter } = require('./mspace.cjs')
const { finishResult, saveReportAs } = require('./reports.cjs')
const { createOutputFolders } = require('./output-folders.cjs')

let windowRef
const allowedMetrics = new Set([
  'anf_terms', 'essential', 'symmetric', 'self_dual',
  'balance', 'degree', 'nonlinearity', 'walsh_dist', 'correlation_immunity',
  'resiliency', 'bent', 'plateaued', 'ai', 'fai', 'sac', 'pc', 'gac',
  'autocorr_dist', 'crosscorr_dist', 'ea'
])
const allowedVectorMetrics = new Set([
  'image_size', 'fibers', 'coordinate_weights', 'coordinate_degrees', 'fixed_points',
  'balance', 'max_degree', 'min_degree', 'ai', 'nonlinearity', 'resiliency',
  'bent', 'almost_optimal', 'diff_uniformity', 'diff_probability',
  'diff_deviation', 'diff_stddev', 'pn', 'apn', 'linearity',
  'linear_bias', 'linear_probability', 'ab'
])

function corePath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'bin', 'bf-core.exe')
    : path.resolve(__dirname, '../../cpp/build/bf-core.exe')
}

function vectorCorePath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'bin', 'vbf-core.exe')
    : path.resolve(__dirname, '../../multi-output/cpp/build/vbf-core.exe')
}

function createWindow() {
  windowRef = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#f3f5f9',
    title: '布尔函数实验室',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  windowRef.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (!app.isPackaged && (process.env.BF_DEV_URL || !fs.existsSync(path.join(__dirname, '../dist/index.html')))) {
    windowRef.loadURL(process.env.BF_DEV_URL || 'http://127.0.0.1:5173')
  } else {
    windowRef.loadFile(path.join(__dirname, '../dist/index.html'))
  }
  if (process.env.BF_SMOKE_PATH) {
    windowRef.webContents.once('did-finish-load', () => setTimeout(async () => {
      try {
        const state = await windowRef.webContents.executeJavaScript(`(async () => {
          const initial = { title: document.title, heading: document.querySelector('h1')?.textContent,
            metricCount: document.querySelectorAll('.metric-tile').length,
            desktopApi: typeof window.bfDesktop?.run === 'function' }
          const first = document.querySelector('.metric-tile')
          const before = first?.getAttribute('aria-pressed')
          first?.click()
          await new Promise(resolve => setTimeout(resolve, 50))
          initial.checkboxToggled = before !== first?.getAttribute('aria-pressed')
          const variableField = document.querySelector('input[placeholder="自动推断"]')
          if (variableField) {
            initial.variableLimit = Number(variableField.max)
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(variableField, variableField.max)
            variableField.dispatchEvent(new Event('input', { bubbles: true }))
            await new Promise(resolve => setTimeout(resolve, 80))
            initial.largeMetricCount = document.querySelectorAll('.metric-tile').length
          }
          ${process.env.BF_SMOKE_LARGE ? `initial.largeResult = await window.bfDesktop.run({
            input:${JSON.stringify(process.env.BF_SMOKE_LARGE)},outputDir:${JSON.stringify(process.env.BF_SMOKE_OUT || '')},
            n:initial.variableLimit,metrics:['nonlinearity','sac','pc','gac','walsh_dist','autocorr_dist','ea'],pcK:initial.variableLimit
          })` : ''}
          ${process.env.BF_SMOKE_INPUT ? `initial.backend = await window.bfDesktop.run({input:${JSON.stringify(process.env.BF_SMOKE_INPUT)},outputDir:${JSON.stringify(process.env.BF_SMOKE_OUT || '')},metrics:['balance','degree','anf_terms','essential','self_dual','symmetric']})` : ''}
          document.querySelector('.sidebar-nav .nav-item:nth-child(2)')?.click()
          await new Promise(resolve => setTimeout(resolve, 80))
          initial.vectorHeading = document.querySelector('h1')?.textContent
          initial.vectorMetricCount = document.querySelectorAll('.metric-tile').length
          initial.vectorApi = typeof window.vbfDesktop?.analyze === 'function'
          initial.vectorNavActive = document.querySelector('.sidebar-nav .nav-item:nth-child(2)')?.getAttribute('aria-current') === 'page'
          initial.vectorContentWidth = Math.round(document.querySelector('.multi-page .content')?.getBoundingClientRect().width || 0)
          ${process.env.BF_SMOKE_VECTOR_INPUT ? `initial.vectorBackend = await window.vbfDesktop.analyze({input:${JSON.stringify(process.env.BF_SMOKE_VECTOR_INPUT)},outputDir:${JSON.stringify(process.env.BF_SMOKE_VECTOR_OUT || '')},n:4,m:4,radix:'hex',metrics:['balance','diff_uniformity','linearity','image_size','fibers','coordinate_weights','coordinate_degrees','fixed_points']})` : ''}
          const pasteButton = document.querySelector('.multi-page .paste-switch button')
          if (pasteButton) {
            pasteButton.click()
            await new Promise(resolve => setTimeout(resolve, 100))
            const field = document.querySelector('.multi-page textarea.function-text')
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'[0,2,3,1]')
            field.dispatchEvent(new Event('input',{bubbles:true}))
            for (let i=0; i<30; i++) {
              await new Promise(resolve => setTimeout(resolve, 100))
              initial.pastePreview = document.querySelector('.multi-page .format-note')?.textContent
              if (initial.pastePreview?.includes('2 → 2')) break
            }
            initial.pasteReady = !document.querySelector('.multi-page .action button')?.disabled
            pasteButton.click()
            await new Promise(resolve => setTimeout(resolve, 80))
          }
          const dims = document.querySelectorAll('.multi-page .settings input[type=number]')
          initial.vectorRanges = []
          for (const [n,m] of [[16,16],[17,17],[26,26],[26,4]]) {
            for (const [i, value] of [n,m].entries()) {
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(dims[i], String(value))
              dims[i].dispatchEvent(new Event('input', {bubbles:true}))
            }
            await new Promise(resolve => setTimeout(resolve, 80))
            initial.vectorRanges.push(document.querySelectorAll('.multi-page .metric-tile').length)
          }
          ${process.env.BF_SMOKE_VECTOR_LARGE ? `initial.vectorLarge = await window.vbfDesktop.analyze({
            input:${JSON.stringify(process.env.BF_SMOKE_VECTOR_LARGE)},outputDir:${JSON.stringify(process.env.BF_SMOKE_VECTOR_OUT || '')},
            n:16,m:16,kind:'auto',radix:'hex',metrics:['balance','min_degree','max_degree','nonlinearity','resiliency','bent','almost_optimal','ai']
          })` : ''}
          if (window.mspaceDesktop) {
            document.querySelector('.sidebar-nav .nav-item:nth-child(3)')?.click()
            await new Promise(resolve => setTimeout(resolve, 120))
            initial.mspaceHeading = document.querySelector('h1')?.textContent
            initial.mspaceBackend = await window.mspaceDesktop.run({text:'0000000000000000',radix:'bin'})
            document.querySelector('.ms-inputs .selection-actions button')?.click()
            await new Promise(resolve => setTimeout(resolve, 60))
            const box = document.querySelector('.ms-inputs textarea')
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, '0000000000000000')
            box.dispatchEvent(new Event('input', { bubbles: true }))
            await new Promise(resolve => setTimeout(resolve, 60))
            document.querySelector('.ms-page .run-button')?.click()
            for (let i = 0; i < 60 && !document.querySelector('.ms-results'); i++)
              await new Promise(resolve => setTimeout(resolve, 50))
            initial.mspaceCounts = Array.from(document.querySelectorAll('.ms-results tbody tr'), tr => tr.lastChild.textContent)
            document.querySelector('.ms-results')?.scrollIntoView({block:'end'})
          }
          if (${!!process.env.BF_SMOKE_GUIDE}) {
            const click = async selector => {
              document.querySelector(selector).click()
              await new Promise(resolve => setTimeout(resolve, 120))
            }
            const guide = '.format-guide'
            const topic = () => document.querySelector(guide + ' [aria-pressed=true]')?.textContent
            const nav = i => '.sidebar-nav button:nth-child(' + i + ')'
            initial.guide = { topics: [], samples: [] }
            initial.folderPaths = {}
            for (const [i, parent] of [[3,'.ms-page'], [1,'.main-content'], [2,'.multi-page']]) {
              await click(nav(i))
              const mode = ['','scalar','vector','mspace'][i]
              initial.folderPaths[mode] = document.querySelector(parent+' .save-location .save-path')?.textContent
              if (i !== 3) await click(parent + ' .paste-switch button:first-child')
              const input = parent + ' textarea'
              const field = document.querySelector(input)
              const value = i === 2 ? '[0, 2, 1, 3]' : '0110'
              Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,value)
              field.dispatchEvent(new Event('input',{bubbles:true}))
              await click(parent + ' .guide-link')
              initial.guide.topics.push(topic())
              if (document.querySelector(parent + ' textarea')?.getClientRects().length) throw Error('Analysis still visible')
              await click(guide + ' .guide-back')
              if (document.querySelector(input).value !== value) throw Error('Input lost on return')
            }
            await click(nav(4))
            for (const index of [1,2,3,4]) {
              await click(guide + ' .guide-topics button:nth-child(' + index + ')')
              initial.guide.samples.push(document.querySelectorAll(guide + ' pre').length)
              if (document.documentElement.scrollWidth > window.innerWidth) throw Error('Guide overflow')
            }
            initial.guide.notes = document.querySelectorAll(guide + ' dt').length
            await click(guide + ' .guide-topics button:nth-child(2)')
            // Exercise copy buttons without writing to the user's clipboard.
            const clipboard = navigator.clipboard
            let copied
            const write = clipboard.writeText
            try {
              clipboard.writeText = async text => { copied = text }
              await click(guide + ' article button')
              if (copied !== document.querySelector(guide + ' pre').textContent) throw Error('Wrong sample copied')
              initial.guide.copy = true
            } finally { clipboard.writeText = write }
            await click(nav(5))
            const count = () => document.querySelectorAll('.metric-guide .reference-item').length
            initial.reference = [count()]
            await click('.metric-guide .guide-topics button:first-child')
            initial.reference.push(count())
            const search = document.querySelector('.reference-tools input')
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search,'互相关')
            search.dispatchEvent(new Event('input', { bubbles:true }))
            await new Promise(resolve => setTimeout(resolve,100))
            initial.reference.push(count())
            await click('.metric-guide .guide-back')
            if (document.querySelector('.multi-page textarea').value !== '[0, 2, 1, 3]') throw Error('Reference lost input')
            if (!document.querySelector('.multi-page .save-location button')) throw Error('Missing output folder picker')
            await click('.multi-page .selection button:first-child')
            if (count() !== 25) throw Error('Missing vector reference')
            await click('.metric-guide .guide-topics button:first-child')
            if (document.documentElement.scrollWidth > window.innerWidth) throw Error('Reference overflow')
            const outputDir = ${JSON.stringify(process.env.BF_SMOKE_PATH + '.reports')}
            const requests = [
              window.bfDesktop.run({text:'0110', metrics:['balance'],outputDir}),
              window.vbfDesktop.analyze({text:'[0,2,1,3]', metrics:['balance'],outputDir:outputDir+'-multi'}),
              window.mspaceDesktop.run({text:'0110',radix:'bin',outputDir:outputDir+'-counts'})
            ]
            initial.reportData = await Promise.all(requests)
            initial.reports = initial.reportData.map(x=>x.reportFile || x.error)
          }
          return initial
        })()`)
        if (state.reportData) {
          // Isolated smoke profile, never read or update the user's preferences.
          const base = process.env.BF_SMOKE_PATH
          const store = createOutputFolders(base+'.settings')
          state.excel = []
          state.restored = []
          for (const [i,mode] of ['scalar','vector','mspace'].entries()) {
            const dir = base+'.reports'+['','-multi','-counts'][i]
            state.restored.push(state.folderPaths[mode]===dir)
            await store.pick(mode,async()=>({filePaths:[dir]}))
            const output = await fs.promises.mkdtemp(path.join(dir,'Excel-'))
            const choose = async options=>({filePath:path.join(output,path.basename(options.defaultPath))})
            state.excel.push(await saveReportAs(choose,mode,state.reportData[i],'xlsx'))
          }
          delete state.reportData
        }
        fs.writeFileSync(process.env.BF_SMOKE_PATH + '.json', JSON.stringify(state, null, 2))
        const image = await windowRef.capturePage()
        fs.writeFileSync(process.env.BF_SMOKE_PATH, image.toPNG())
      } catch (error) {
        fs.writeFileSync(process.env.BF_SMOKE_PATH + '.error.txt', String(error.stack || error))
      } finally { app.quit() }
    }, 1000))
  }
}

app.whenReady().then(() => {
  const counter = createCounter(app.isPackaged
    ? path.join(process.resourcesPath, 'bin', 'mspace.exe')
    : path.resolve(__dirname, '../../mspace/build/mspace.exe'))
  ipcMain.handle('input:inspect', async (_event, request) => {
    try { return { ok:true, ...describe(await inspect(request)) } }
    catch (error) { return { ok:false, error:error.message } }
  })
  ipcMain.handle('mspace:cancel', () => counter.cancel())
  app.on('before-quit', () => counter.cancel())
  app.on('render-process-gone', () => counter.cancel())
  ipcMain.handle('vector:input:pick', async () => {
    const result = await dialog.showOpenDialog(windowRef, {
      title: '选择 S 盒或向量函数文件',
      filters: [{ name: '函数数据', extensions }],
      properties: ['openFile']
    })
    return result.canceled ? '' : result.filePaths[0]
  })
  ipcMain.handle('files:pick', async (_event, count) => {
    const result = await dialog.showOpenDialog(windowRef, {
      title: count === 2 ? '选择两份函数文件' : '选择函数文件',
      buttonLabel: '选择文件',
      filters: [{ name: '函数数据', extensions }],
      properties: count === 2 ? ['openFile', 'multiSelections'] : ['openFile']
    })
    return result.canceled ? [] : result.filePaths.slice(0, count === 2 ? 2 : 1)
  })
  const folders = createOutputFolders(process.env.BF_SMOKE_PATH
    ? process.env.BF_SMOKE_PATH + '.settings' : app.getPath('userData'))
  ipcMain.handle('output:report', (_event, mode, result, format) =>
    saveReportAs(options => dialog.showSaveDialog(windowRef,options), mode, result, format))
  ipcMain.handle('output:folder', (_event,mode,action) => {
    if (action === 'read') return folders.get(mode)
    if (action === 'reset') return folders.set(mode,'')
    if (action === 'pick') return folders.pick(mode,options => dialog.showOpenDialog(windowRef,options))
    throw new Error('保存位置操作无效。')
  })
  ipcMain.handle('output:open', async (_event, filePath) => {
    if (typeof filePath !== 'string' || !fs.existsSync(filePath)) return false
    await shell.openPath(filePath)
    return true
  })
  async function runScalar(request) {
    try {
      const input = request?.input
      const input2 = request?.input2
      if (typeof input !== 'string' || !input.toLowerCase().endsWith('.txt') || !fs.existsSync(input)) {
        throw new Error('请先选择有效的 TXT 文件。')
      }
      if (input2 && (typeof input2 !== 'string' || !input2.toLowerCase().endsWith('.txt') || !fs.existsSync(input2))) {
        throw new Error('第二份文件必须是有效的 TXT 文件。')
      }
      const metrics = Array.isArray(request.metrics) ? request.metrics.filter(x => allowedMetrics.has(x)) : []
      if (metrics.includes('crosscorr_dist') && !input2) throw new Error('互相关需要两份真值表 TXT。')
      if (input2 && !metrics.includes('crosscorr_dist')) throw new Error('双文件模式请选择互相关指标。')
      const kind = ['auto', 'truth', 'anf'].includes(request.kind) ? request.kind : 'auto'
      const radix = ['auto', 'bin', 'hex'].includes(request.radix) ? request.radix : 'auto'
      const args = ['--input', input, '--kind', kind, '--radix', radix, '--metrics', metrics.join(',')]
      if (input2) args.push('--input2', input2)
      if (request.n != null) {
        if (!Number.isInteger(request.n) || request.n < 1) throw new Error('变量数 n 须为正整数。')
        args.push('--n', String(request.n))
      }
      if (metrics.includes('pc') && request.pcK != null) {
        if (!Number.isInteger(request.pcK) || request.pcK < 1) throw new Error('扩散阶数 k 须为正整数。')
        args.push('--pc-k', String(request.pcK))
      }
      if (request.outputDir) args.push('--out', String(request.outputDir))
      if (metrics.includes('ea')) {
        if (request.eaRows) args.push('--ea-rows', String(request.eaRows).replace(/\s+/g, ''))
        if (request.eaAlpha) args.push('--ea-alpha', String(request.eaAlpha).replace(/\s+/g, ''))
        if (request.eaBeta) args.push('--ea-beta', String(request.eaBeta).replace(/\s+/g, ''))
        args.push('--ea-epsilon', String(request.eaEpsilon === '1' ? 1 : 0))
      }
      const executable = corePath()
      if (!fs.existsSync(executable)) throw new Error(`C++ 计算程序不存在：${executable}`)
      return await new Promise((resolve, reject) => {
        execFile(executable, args, { windowsHide: true, maxBuffer: 256 * 1024 * 1024, timeout: 300000 }, (err, stdout, stderr) => {
          try {
            const data = JSON.parse(stdout)
            resolve(data)
          } catch {
            reject(new Error((stderr || err?.message || stdout || '计算失败').trim()))
          }
        })
      })
    } catch (error) {
      return { ok: false, error: error.message }
    }
  }
  async function runVector(request) {
    try {
      if (typeof request?.input !== 'string' || !request.input.toLowerCase().endsWith('.txt') || !fs.existsSync(request.input)) throw new Error('请选择有效的 TXT 输入文件。')
      const n = Number(request.n), m = Number(request.m)
      if (!Number.isInteger(n) || n < 1 || n > 26 || !Number.isInteger(m) || m < 1 || m > n) throw new Error('输入位数 n 须为 1–26，输出位数 m 须为 1–n。')
      const kind = ['auto', 'truth', 'anf'].includes(request.kind) ? request.kind : 'auto'
      if (!['bin', 'hex'].includes(request.radix)) throw new Error('请选择输入进制。')
      const metrics = Array.isArray(request.metrics) ? request.metrics.filter(id => allowedVectorMetrics.has(id)) : []
      const args = ['--input', request.input, '--n', String(n), '--m', String(m), '--kind', kind, '--radix', request.radix, '--metrics', metrics.join(',')]
      if (request.transpose) args.push('--transpose')
      if (request.ddt) args.push('--ddt')
      if (request.lat) args.push('--lat')
      if (request.outputDir) args.push('--out', String(request.outputDir))
      const executable = vectorCorePath()
      if (!fs.existsSync(executable)) throw new Error(`C++ 计算程序不存在：${executable}`)
      return await new Promise((resolve, reject) => {
        execFile(executable, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 300000 }, (error, stdout, stderr) => {
          if (error?.killed) { reject(new Error('任务超过 300 秒或已中止，未返回完整结果。')); return }
          try { resolve(JSON.parse(stdout)) }
          catch { reject(new Error((stderr || error?.message || stdout || '计算失败').trim())) }
        })
      })
    } catch (error) { return { ok: false, error: error.message } }
  }
  const handle = (channel, mode, run) => ipcMain.handle(channel, async (_event, req) => {
    if (req?.outputDir) {
      const saved = await folders.get(mode)
      if (saved.folder === req.outputDir && saved.problem) return {ok:false,error:saved.problem}
    }
    const result = await withImport(req, mode, app.getPath('documents'), runScalar, run)
    return finishResult(mode, req?.outputDir, result)
  })
  handle('analysis:run', 'scalar', runScalar)
  handle('vector:analysis:run', 'vector', runVector)
  handle('mspace:run', 'mspace', r => counter.run(r))
  createWindow()
})

app.on('window-all-closed', () => app.quit())
