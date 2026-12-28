// Deterministically render the authored SVG to app icon sizes; no external requests.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs');const path=require('node:path');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--disable-background-networking']});
try {const svg=fs.readFileSync(path.join(__dirname,'../public/brand-mark.svg'),'utf8');
 for(const [name,size,mask] of [['favicon.png',64,false],['apple-touch-icon.png',180,false],['icon-192.png',192,false],['icon-512.png',512,false],['icon-maskable-512.png',512,true]]){
  const p=await b.newPage({viewport:{width:size,height:size},deviceScaleFactor:1});
  await p.setContent('<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:'+(mask?'#64529e':'transparent')+'}svg{display:block;width:100%;height:100%}</style>'+svg);
  await p.screenshot({path:path.join(__dirname,'../public',name),omitBackground:!mask});
  await p.close();console.log(name,size);
 }
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
