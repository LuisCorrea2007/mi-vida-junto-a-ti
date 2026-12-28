const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const fs=require('node:fs')
;(async()=>{
 const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--disable-background-networking']})
 try {
  for(const width of [320,390,768,1366,1920]){
   const p=await b.newPage({viewport:{width,height:844}})
   await p.setContent('<main><button id="app-button">Función propia</button><a id="ordinary-link" href="https://lovable.dev/docs">Documento legítimo</a></main><aside id="lovable-badge" style="display:flex;position:fixed;right:0;bottom:0"><a href="https://lovable.dev/">Edit with Lovable</a><button>Dismiss</button></aside>')
   await p.addStyleTag({content:fs.readFileSync(__dirname+'/../src/prisma.css','utf8')})
   const a=await p.locator('#lovable-badge').isVisible(),own=await p.locator('#app-button').isVisible(),link=await p.locator('#ordinary-link').isVisible()
   if(a||!own||!link)throw Error('Badge not isolated at '+width)
   console.log('PASS '+width+' px, badge hidden, app button and unrelated link remain visible')
   await p.close()
  }
 } finally{await b.close()}
})().catch(e=>{console.error(e.message);process.exit(1)})
