const { execFile } = require('node:child_process')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')

function integer(value, max, name, min = 1) {
  if (value == null || value === '') return 0
  if (!/^\d+$/.test(String(value)) || +value < min || +value > max) {
    throw new Error(name + '须为 ' + min + '–' + max + ' 的整数，也可留空。')
  }
  return +value
}

function parseReport(log) {
  const n = Number(log.match(/变元数\s*:\s*n = (\d+)/)?.[1])
  const range = log.match(/目标维度\s*:\s*m = (\d+) \.\. (\d+)/)
  const rows = Array.from(log.matchAll(/^>> m =\s*(\d+) : (\d+)\s*$/gm),
    match => ({ m: Number(match[1]), count: match[2] }))
  const seconds = log.match(/总耗时\s*:\s*([\d.]+) 秒/)?.[1]
  if (!n || !range || !seconds || !rows.length || +range[1] < 1 || +range[2] > n ||
      rows.length !== +range[2] - +range[1] + 1 ||
      rows.some((row, i) => row.m !== +range[1] + i)) {
    throw new Error('引擎未返回完整的逐维结果。')
  }
  return { n, rows, seconds, format: log.match(/格式识别\s*:\s*([^，]+)/)?.[1], log }
}

function createCounter(exe) {
  let active
  function cancel() {
    if (!active) return false
    active.cancelled = true
    active.child?.kill()
    return true
  }
  async function run(req) {
    if (active) return { ok: false, error: '已有计数任务正在运行。' }
    const job = { cancelled: false }
    active = job
    let dir
    try {
      const lo = integer(req.lo, 26, '最小维数')
      const hi = integer(req.hi, 26, '最大维数')
      const threads = integer(req.threads, 1024, '线程数', 0)
      if (hi && lo > hi) throw new Error('最小维数不能大于最大维数。')
      if (!['auto', 'bin', 'hex'].includes(req.radix)) throw new Error('请选择真值表进制。')
      let source = req.input
      if (typeof req.text === 'string') {
        if (!req.text.trim()) throw new Error('请粘贴真值表。')
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bf-mspace-'))
        source = path.join(dir, 'truth.txt')
        await fs.writeFile(source, req.text, 'utf8')
      }
      if (typeof source !== 'string' || !path.isAbsolute(source) ||
          path.extname(source).toLowerCase() !== '.txt' || !(await fs.stat(source)).isFile()) {
        throw new Error('请选择本机 TXT 真值表文件。')
      }
      const args = ['--file=' + source, '--format=' + req.radix, '--min-m=' + lo,
        '--max-m=' + hi, '--threads=' + threads]
      if (!req.legacyHex) args.push('--hex-msb')
      if (job.cancelled) throw new Error('已中止。')
      const log = await new Promise((resolve, reject) => {
        job.child = execFile(exe, args, { windowsHide: true, encoding: 'utf8' }, (error, stdout, stderr) => {
          if (error) reject(new Error((stdout || stderr || error.message).trim()))
          else resolve(stdout)
        })
      })
      if (job.cancelled) throw new Error('已中止。')
      return { ok: true, ...parseReport(log) }
    } catch (error) {
      return { ok: false, error: job.cancelled ? '已中止，未保留部分计数。' : error.message }
    } finally {
      active = null
      if (dir) await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    }
  }
  return { run, cancel }
}

module.exports = { createCounter, parseReport }
