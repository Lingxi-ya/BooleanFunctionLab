const fs=require('node:fs')
const path=require('node:path')
const {createRequire}=require('node:module')
const esbuild=createRequire(require.resolve('vite'))('esbuild')
const dest=path.resolve(process.argv[2])
const app=path.resolve(__dirname,'..')
fs.mkdirSync(dest,{recursive:true})
const shim={
  'node:fs':'{promises:t.io}',
  'node:fs/promises':'t.io',
  'node:path':'t.win',
  'node:os':'{tmpdir:()=>"temp"}',
  'node:child_process':'{execFile:t.execFile}',
  'node:stream/promises':'{}',
  exceljs:'window.ExcelJS',
}
async function bundle(){
  await esbuild.build({
    entryPoints:[path.join(__dirname,'bridge.cjs')],outfile:path.join(dest,'desktop.js'),
    bundle:true,format:'iife',platform:'browser',target:'chrome115',minify:true,
    plugins:[{name:'webview-platform',setup(build){
      build.onResolve({filter:/^(node:|exceljs$)/},args=>{
        if(!Object.hasOwn(shim,args.path)) throw Error('Unsupported host API '+args.path)
        return {path:args.path,namespace:'platform'}
      })
      build.onLoad({filter:/.*/,namespace:'platform'},args=>({
        contents:"const t=require('./transport.cjs');module.exports="+shim[args.path],resolveDir:__dirname
      }))
    }}]
  })
  // Build the same React pages, with no server or external script dependency.
  const assets=path.join(app,'dist/assets')
  const index=fs.readFileSync(path.join(app,'dist/index.html'),'utf8')
  fs.mkdirSync(path.join(dest,'assets'),{recursive:true})
  for(const [,file] of index.matchAll(/\.\/assets\/([\w.-]+)/g)){
    fs.copyFileSync(path.join(assets,file),path.join(dest,'assets',file))
  }
  const policy="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-src 'none'"
  fs.writeFileSync(path.join(dest,'index.html'),index.replace('<head>','<head><meta http-equiv="Content-Security-Policy" content="'+policy+'"><script src="./desktop.js"></script>'))
  fs.copyFileSync(require.resolve('exceljs/dist/exceljs.min.js'),path.join(dest,'exceljs.min.js'))
  const legal=path.join(dest,'..','licenses')
  fs.mkdirSync(legal,{recursive:true})
  for(const dep of ['exceljs','react','react-dom','scheduler']){
    const resolve=dep==='scheduler'?createRequire(require.resolve('react-dom')).resolve:require.resolve
    const dir=path.dirname(resolve(dep+'/package.json'))
    const license=fs.readdirSync(dir).find(f=>/^licen[sc]e(\.txt|\.md)?$/i.test(f))
    fs.copyFileSync(path.join(dir,license),path.join(legal,dep+'.txt'))
  }
}
bundle().catch(e=>{console.error(e.message);process.exitCode=1})
