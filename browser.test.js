const test=require("node:test")
const assert=require("node:assert/strict")
const {chromium}=require("playwright-core")
const {service}=require("./server")
test("hands-free booking with mocked browser speech",{skip:!process.env.TEST_EDGE},async t=>{
 const {server,db}=service({},":memory:")
 server.listen(0,"127.0.0.1")
 t.after(()=>{server.close();db.close()})
 const browser=await chromium.launch({channel:"msedge",headless:true})
 t.after(()=>browser.close())
 const page=await browser.newPage()
 page.on("pageerror",e=>console.error(e.message))
 await page.addInitScript(()=>{
   const replies=["my shower is dripping","42 Oak Lane","one PM","yes"]
   window.SpeechRecognition=class{
     start(){setTimeout(()=>this.onresult({results:[[{transcript:replies.shift()}]]}),15)}
     abort(){}
   }
   speechSynthesis.speak=u=>setTimeout(()=>u.onend(),15)
 })
 await page.goto("http://127.0.0.1:"+server.address().port)
 page.setDefaultTimeout(4000)
 await page.click("#talk")
 await page.waitForFunction(()=>document.querySelector("#status").textContent==="Booked")
 assert.match(await page.innerText("#jobs"),/42 Oak Lane/)
})
