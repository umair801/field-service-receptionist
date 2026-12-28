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

test("calendar uses local daylight offsets and supports half-hour zones",()=>{
 const {startTime}=require("./calendar")
 assert.equal(startTime("2027-01-02","2 PM","America/New_York"),Date.parse("2027-01-02T19:00Z"))
 assert.equal(startTime("2027-07-02","2 PM","America/New_York"),Date.parse("2027-07-02T18:00Z"))
 assert.equal(startTime("2027-07-02","9 AM","Asia/Kolkata"),Date.parse("2027-07-02T03:30Z"))
})
test("subscription and staff exports isolate business visits and omit caller data",async t=>{
 const key="a".repeat(40),secret="s".repeat(40)
 const config={AIR_STAFF_TOKEN:key,AIR_CALENDAR_TOKEN:secret,TIME_ZONE:"America/New_York",VISIT_MINUTES:"90"}
 const {server,db}=service(config,":memory:")
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve))
 t.after(()=>{server.close();db.close()})
 const insert=db.prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?)")
 for(const [id,business,slot] of [["air-one","air","2 PM"],["bay-two","bay","1 PM"],["air-three","air",null]]){
   insert.run(id,business,"2027-07-02",slot,"+12025550123",JSON.stringify({kind:slot?"Booked":"Callback",address:"42 Oak Lane",issue:"leak"}))
 }
 const url="http://127.0.0.1:"+server.address().port
 const auth={headers:{Authorization:"Bearer "+key}}
 assert.equal((await fetch(url+"/dispatch/air/visits.ics")).status,401)
 assert.equal((await fetch(url+"/dispatch/bay/subscription",auth)).status,401)
 const {path}=await (await fetch(url+"/dispatch/air/subscription",auth)).json()
 assert.equal((await fetch(url+path.replace("/air/","/bay/"))).status,404)
 assert.equal((await fetch(url+path.replace(secret,key))).status,404)
 const result=await fetch(url+path)
 assert.match(result.headers.get("content-type"),/text\/calendar/)
 assert.equal(result.headers.get("cache-control"),"no-store")
 const text=await result.text()
 assert.equal(text.match(/BEGIN:VEVENT/g).length,1)
 assert.match(text,/DTSTART:20270702T180000Z\r\nDTEND:20270702T193000Z/)
 assert.doesNotMatch(text,/Bayline|Oak Lane|1202555|leak|air-one/)
 const download=await (await fetch(url+"/dispatch/air/visits.ics",auth)).text()
 assert.equal(text.match(/UID:.+/)[0],download.match(/UID:.+/)[0])
 delete config.AIR_CALENDAR_TOKEN
 assert.equal((await fetch(url+path)).status,404)
 assert.equal((await fetch(url+"/dispatch/air/visits.ics",auth)).status,200)
})

function notificationPilot(t,overrides={}){
 const calls=[]
 const config={...env,STAFF_ALERTS:"enabled",AIR_ALERT_EMAIL:"air@example.org",BAY_ALERT_EMAIL:"bay@example.org",
   AIR_ALERT_SMS:"+12025550188",TWILIO_SMS_FROM:"+12025550199",TWILIO_ACCOUNT_SID:"AC"+"1".repeat(32),
   RESEND_API_KEY:"mock",ALERT_FROM:"dispatch@example.org",...overrides}
 const {respond,db,alerts}=service(config,":memory:",async(url,options)=>{
   calls.push({url,body:String(options.body)})
   if(url.includes("twilio"))throw Error("simulated timeout")
   return Response.json({id:"mock-email"})
 })
 t.after(()=>db.close())
 function say(key,n,SpeechResult=""){
   const path="/voice/"+key+"/"+n,p={CallSid:"CA"+key,From:"+12025550100",SpeechResult}
   return respond(path,p,twilio.getExpectedTwilioSignature("test",env.PUBLIC_URL+path,p))
 }
 return {say,db,alerts,calls}
}
test("booking queues once, omits caller details and survives provider timeout",async t=>{
 const {say,db,alerts,calls}=notificationPilot(t)
 ;["","AC tune-up","42 Oak Lane","2 PM"].forEach((v,n)=>say("air",n,v))
 assert.equal(await alerts.next(),false)
 assert.match(say("air",4,"yes"),/booked/)
 say("air",4,"yes")
 await alerts.next();await alerts.next()
 assert.equal(await alerts.next(),false)
 assert.equal(calls.length,2)
 assert.deepEqual(JSON.parse(calls[0].body).to,["air@example.org"])
 assert.equal(new URLSearchParams(calls[1].body).get("To"),"+12025550188")
 assert.doesNotMatch(JSON.stringify(calls),/12025550100|Oak|tune-up/)
 assert.deepEqual(db.prepare("SELECT status FROM alerts ORDER BY channel").all().map(a=>a.status),["accepted","review"])
 assert.equal(db.prepare("SELECT slot FROM jobs").get().slot,"2 PM")
})
test("urgent callback alerts only the configured plumbing recipient",async t=>{
 const {say,alerts,calls}=notificationPilot(t)
 say("bay",0);say("bay",1,"pipe burst")
 assert.equal(await alerts.next(),false)
 say("bay",2,"yes")
 await alerts.next()
 assert.equal(await alerts.next(),false)
 assert.deepEqual(JSON.parse(calls[0].body).to,["bay@example.org"])
 assert.match(calls[0].body,/Urgent callback/)
})
test("disabled alerts never send or queue",async t=>{
 const {say,alerts,db}=notificationPilot(t,{STAFF_ALERTS:"off"})
 say("bay",0);say("bay",1,"pipe burst");say("bay",2,"yes")
 assert.equal(await alerts.next(),false)
 assert.equal(db.prepare("SELECT * FROM alerts").get(),undefined)
})
