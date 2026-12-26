const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const run = require('node:util').promisify(require('node:child_process').execFile)
const { withImport } = require('../app/electron/import.cjs')
const examples = require('../app/src/format-examples.json')

const expected = {
  single: '0110',
  multi: 'n=2; m=2\n00\n10\n01\n11',
  mspace: '01001011'
}

for (const [topic, {samples}] of Object.entries(examples)) {
  test(topic + ' 说明页示例逐位核对', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(),'bf-guide-'))
    t.after(()=>fs.rm(root,{recursive:true,force:true}))
    const vector = topic==='multi'
    const exe = path.resolve(__dirname, '..', vector ? 'multi-output/cpp/build/vbf-core.exe' : 'cpp/build/bf-core.exe')
    async function exportTable(r) {
      const args = ['--input',r.input,'--kind',r.kind,'--radix',r.radix,'--n',String(r.n),'--out',r.outputDir,'--metrics','']
      if (vector) args.push('--m',String(r.m))
      if (r.transpose) args.push('--transpose')
      return JSON.parse((await run(exe,args,{windowsHide:true})).stdout)
    }
    for (const [name,text] of samples) {
      const data = await withImport({text},vector?'vector':'scalar',root,exportTable,exportTable)
      assert.equal(data.ok,true,name + ' ' + data.error)
      let bits = (await fs.readFile(data.files[0],'utf8')).replace(/\r/g,'').trim()
      if (topic==='mspace' && name.includes('v3.3')) bits=bits.split('').reverse().join('')
      assert.equal(bits,expected[topic],name)
    }
  })
}
