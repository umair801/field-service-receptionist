const test=require("node:test")
const assert=require("node:assert/strict")
const twilio=require("twilio")
const {service}=require("./server")
const env={PUBLIC_URL:"https://example.org",TWILIO_AUTH_TOKEN:"test",AIR_TRANSFER:"+12025550110"}
function setup(t){
 const {respond,db}=service(env,":memory:")
 t.after(()=>db.close())
 function send(CallSid,n,SpeechResult="",DialCallStatus=""){
   const path="/voice/air/"+n,p={CallSid,From:"+12025550100",SpeechResult,DialCallStatus}
   return respond(path,p,twilio.getExpectedTwilioSignature("test",env.PUBLIC_URL+path,p))
 }
 return {send,db,respond}
}
test("signed calls compete for one slot, retries replay",t=>{
 const {send,db}=setup(t)
 for(const id of ["A","B"]){
   assert.match(send(id,0),/Summit Air/)
   assert.match(send(id,1,"It is blowing warm air"),/address/)
   assert.match(send(id,2,"My address is 42 Oak Lane"),/2 PM/)
   assert.match(send(id,3,"two p.m."),/Should I book/)
 }
 const receipt=send("A",4,"yes")
 assert.match(receipt,/booked/)
 assert.equal(send("A",4,"yes"),receipt)
 assert.doesNotMatch(send("B",4,"yes"),/booked|2 PM/)
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM jobs").get().n,1)
})
test("failed transfer requires callback consent",t=>{
 const {send,db}=setup(t)
 send("C",0)
 assert.match(send("C",1,"no heat"),/<Dial/)
 assert.match(send("C",2,"","no-answer"),/caller ID/)
 assert.equal(db.prepare("SELECT * FROM jobs").get(),undefined)
 assert.match(send("C",3,"yes"),/saved/)
 assert.equal(db.prepare("SELECT phone FROM jobs").get().phone,"+12025550100")
})
test("reject unsigned calls and stop emergency bookings",t=>{
 const {send,respond}=setup(t)
 assert.equal(respond("/voice/air/0",{CallSid:"bad"}),null)
 send("D",0)
 assert.match(send("D",1,"It smells like gas"),/emergency services/)
})


test("staff access is isolated and completion applies only to callbacks",async t=>{
 const air="a".repeat(40),bay="b".repeat(40)
 const {server,db}=service({...env,AIR_STAFF_TOKEN:air,BAY_STAFF_TOKEN:bay},":memory:")
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve))
 t.after(()=>{server.close();db.close()})
 const url="http://127.0.0.1:"+server.address().port+"/dispatch/"
 function request(path,key){
   return fetch(url+path,{method:path.includes("/")?"POST":"GET",headers:{Authorization:"Bearer "+key}})
 }
 const insert=db.prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?)")
 insert.run("air-C","air","2027-01-01",null,"+12025550101",'{"kind":"Callback","urgent":true}')
 insert.run("air-B","air","2027-01-01","2 PM","+12025550102",'{"kind":"Booked"}')
 assert.equal((await request("air","")).status,401)
 assert.equal((await request("air",bay)).status,401)
 assert.deepEqual(await (await request("bay",bay)).json(),[])
 assert.equal((await request("bay/air-C/complete",bay)).status,409)
 assert.equal((await request("air/air-B/complete",air)).status,409)
 assert.equal((await request("air/air-C/complete",air)).status,204)
 assert.equal((await request("air/air-C/complete",air)).status,409)
 const res=await request("air",air)
 assert.equal(res.headers.get("cache-control"),"no-store")
 const [visit,callback]=await res.json()
 assert.equal(visit.slot,"2 PM")
 assert.ok(callback.finished)
})
test("spoken address has a single separator in the booking prompt",t=>{
 const {send}=setup(t)
 send("E",0);send("E",1,"AC repair");send("E",2,"42 Oak Lane.")
 assert.match(send("E",3,"two PM"),/42 Oak Lane, tomorrow/)
})

async function modelPilot(t,answer){
 const requests=[]
 const mock=require("node:http").createServer(async(req,res)=>{
   let body=""
   for await(const part of req)body+=part
   requests.push(JSON.parse(body))
   if(answer==="offline")res.writeHead(503)
   if(answer==="timeout")return
   res.end(JSON.stringify({choices:[{message:{content:answer}}]}))
 })
 await new Promise(resolve=>mock.listen(0,"127.0.0.1",resolve))
 const {server,db}=service({...env,INTAKE_URL:"http://127.0.0.1:"+mock.address().port+"/chat/completions",INTAKE_MODEL:"test"},":memory:")
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve))
 t.after(()=>{server.close();mock.closeAllConnections();mock.close();db.close()})
 async function send(n,input="",id="test",invalid=false){
   const path="/voice/air/"+n,p={CallSid:id,From:"+12025550100",SpeechResult:input}
   const signature=twilio.getExpectedTwilioSignature("test",env.PUBLIC_URL+path,p)
   const result=await fetch("http://127.0.0.1:"+server.address().port+path,{
     method:"POST",headers:{"x-twilio-signature":invalid?"bad":signature},body:new URLSearchParams(p)})
   assert.equal(result.status,invalid?403:200)
   return result.text()
 }
 await send(0)
 return {send,requests,db}
}
test("signed phone AI fallback is replayable and leaves booking to caller",async t=>{
 const {send,requests,db}=await modelPilot(t,"air")
 const phrase="My condenser keeps tripping the breaker"
 const [a,b]=await Promise.all([send(1,phrase),send(1,phrase)])
 assert.equal(a,b)
 assert.match(a,/service address/)
 await send(2,"42 Oak Lane")
 await send(3,"two PM")
 assert.equal(db.prepare("SELECT * FROM jobs").get(),undefined)
 assert.match(await send(4,"yes"),/booked/)
 assert.equal(requests.length,1)
 assert.deepEqual(requests[0].messages[1],{role:"user",content:phrase})
 assert.doesNotMatch(JSON.stringify(requests),/12025550100|Oak Lane/)
 assert.equal(JSON.parse(db.prepare("SELECT details FROM jobs").get().details).issue,phrase)
})
test("known, sensitive, unsigned and emergency turns bypass inference",async t=>{
 const {send,requests}=await modelPilot(t,"air")
 await send(1,"unrecognized request","test",true)
 await send(1,"My number is 123456")
 assert.match(await send(2,"AC maintenance"),/service address/)
 assert.match(await send(3,"I smell gas"),/emergency services/)
 assert.equal(requests.length,0)
})
test("ambiguous intake receives a trade-specific follow-up with a two-request cap",async t=>{
 const {send,requests}=await modelPilot(t,"temperature")
 for(let n=1;n<=3;n++){
   const reply=await send(n,"It feels stuffy inside")
   assert.match(reply,n<3?/heating, your air conditioning/:/describe the issue/)
 }
 assert.equal(requests.length,2)
})
for(const answer of ["offline","timeout","bay","Booked! <Dial>","nonsense"]){
 test("safe local fallback on "+answer,async t=>{
   const {send,requests}=await modelPilot(t,answer)
   assert.match(await send(1,"It feels stuffy inside"),/describe the issue/)
   assert.equal(requests.length,1)
 })
}
