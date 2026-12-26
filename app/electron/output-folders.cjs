const fs = require('node:fs/promises')
const path = require('node:path')
const modes = ['scalar','vector','mspace']

function checkMode(mode) {
  if (!modes.includes(mode)) throw new Error('保存位置所属模块无效。')
}

async function checkFolder(folder) {
  if (!folder) return ''
  try {
    if (!path.isAbsolute(folder) || !(await fs.stat(folder)).isDirectory()) throw new Error()
    await fs.access(folder, fs.constants.W_OK)
    return ''
  } catch {
    return '上次选择的文件夹不可用或无法写入。请重新连接磁盘后重试、更换文件夹或恢复默认。'
  }
}

function createOutputFolders(userData) {
  const file = path.join(userData,'output-folders.json')
  let queue = Promise.resolve()
  async function read() {
    try {
      const settings = JSON.parse(await fs.readFile(file,'utf8'))
      if (!settings || typeof settings!=='object' || Array.isArray(settings)) return {}
      return Object.fromEntries(modes.filter(k=>typeof settings[k]==='string' && path.isAbsolute(settings[k]))
        .map(k=>[k, settings[k]]))
    } catch (e) {
      if (e.code==='ENOENT' || e instanceof SyntaxError) return {}
      throw new Error('无法读取保存位置设置。'+e.message)
    }
  }

  async function get(mode) {
    checkMode(mode)
    await queue
    const folder = (await read())[mode] || ''
    return {folder, problem:await checkFolder(folder)}
  }

  function set(mode, folder) {
    const job = queue.then(async () => {
      checkMode(mode)
      const problem = await checkFolder(folder)
      if (problem) throw new Error(problem)
      const settings = await read()
      if (folder) settings[mode] = folder
      else delete settings[mode]
      await fs.mkdir(userData,{recursive:true})
      const temp = file+'.'+process.pid+'.tmp'
      try {
        await fs.writeFile(temp, JSON.stringify(settings,null,2)+'\n','utf8')
        await fs.rename(temp,file)
      } catch (error) {
        await fs.unlink(temp).catch(()=>{})
        throw new Error('无法保存文件夹设置。'+error.message)
      }
      return {folder,problem:''}
    })
    queue = job.catch(()=>{})
    return job
  }

  async function pick(mode, choose) {
    const current = await get(mode)
    const result = await choose({
      title:'选择结果保存文件夹',
      defaultPath:current.problem ? undefined : current.folder || undefined,
      properties:['openDirectory','createDirectory']
    })
    if (result.canceled || !result.filePaths?.[0]) return current
    return set(mode,result.filePaths[0])
  }
  return {get, set, pick}
}
module.exports = { createOutputFolders, checkFolder }
