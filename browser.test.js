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

test("staff can review and close a callback in Edge",{skip:!process.env.TEST_EDGE},async t=>{
 const token="demo".repeat(10)
 const {server,db}=service({BAY_STAFF_TOKEN:token},":memory:")
 db.prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?)").run("bay-X","bay","2027-01-01",null,"+12025550100",'{"kind":"Callback","issue":"Burst pipe","urgent":true}')
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve))
 t.after(()=>{server.close();db.close()})
 const browser=await chromium.launch({channel:"msedge",headless:true})
 t.after(()=>browser.close())
 const page=await browser.newPage()
 page.setDefaultTimeout(5000)
 await page.goto("http://127.0.0.1:"+server.address().port+"/dispatch")
 await page.fill("#token",token)
 await page.click("form button")
 await page.click("article.urgent button")
 await page.waitForSelector("article",{state:"detached"})
 await page.selectOption("#filter","history")
 assert.match(await page.innerText("article"),/Burst pipe/)
 await page.click("#logout")
 assert.equal(await page.innerText("#list"),"")
})
