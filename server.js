"use strict"
const {DatabaseSync}=require("node:sqlite")
const http=require("node:http")
const fs=require("node:fs")
const twilio=require("twilio")
const {desk}=require("./desk")

function service(env=process.env,file="desk.sqlite",request=fetch){
 const db=new DatabaseSync(file)
 db.exec("PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY,state TEXT); CREATE TABLE IF NOT EXISTS jobs(ref TEXT PRIMARY KEY, business TEXT, day TEXT, slot TEXT, phone TEXT, details TEXT, UNIQUE(business,day,slot))")
 const alerts=require("./notifications").notifications(db,env,request)
 const zone=env.TIME_ZONE||"UTC"
 function tomorrow(){
   const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"numeric",day:"numeric"}).formatToParts().map(p=>[p.type,p.value]))
   return new Date(Date.UTC(+parts.year,parts.month-1,+parts.day+1)).toISOString().slice(0,10)
 }
 const {eligible,infer,clarify}=require("./intake")
 const pending=new Map()
 function respond(path,p,signature,intent){
   const match=/^\/voice\/(air|bay)\/(\d+)$/.exec(path)
   if(!match||!env.TWILIO_AUTH_TOKEN||!env.PUBLIC_URL||!signature||
      !twilio.validateRequest(env.TWILIO_AUTH_TOKEN,signature,env.PUBLIC_URL+path,p)||!p.CallSid)return null
   const [,key,num]=match,n=Number(num),id=key+"-"+p.CallSid
   db.exec("BEGIN IMMEDIATE")
   try{
     const row=db.prepare("SELECT state FROM calls WHERE id=?").get(id)
     const s=row?JSON.parse(row.state):{day:tomorrow(),phone:p.From||"",turns:[],responses:[]}
     if(s.responses[n]){db.exec("COMMIT");return s.responses[n]}
     if(n!==s.responses.length||s.done)throw Error("Unexpected turn")
     const xml=new twilio.twiml.VoiceResponse(),action="/voice/"+key+"/"+(n+1)
     const ledger=[],call=desk(key,ledger,"day",p.CallSid,true)
     function step({input,taken,intent}){
       ledger.splice(0,ledger.length,...taken)
       return clarify(call.turn(input,intent),key,intent)
     }
     let r=call.greeting
     for(const turn of s.turns)r=step(turn)
     let job
     const input=(p.SpeechResult||"").trim().slice(0,200)
     if(n>=20||s.day!==tomorrow()){
       r={text:"This session has expired. Please call again.",done:true}
     }else if(s.dial&&p.DialCallStatus==="completed"){
       r={text:"Thank you for calling.",done:true}
     }else if(s.dial){
       s.dial=false;s.callback=true
     }else if(n&&!input){
       s.quiet=(s.quiet||0)+1
       if(s.quiet>=3)r={text:"Please call back when ready.",done:true}
     }else if(s.callback){
       if(/^(yes|yes please|okay|sure)[.! ,]*$/i.test(input)){
         job={kind:"Callback",issue:s.issue,urgent:s.urgent}
         r={text:"Your callback request is saved. No visit has been booked.",done:true}
       }else if(/^(no|cancel|stop)\b/i.test(input))r={text:"No callback requested.",done:true}
     }else if(n){
       s.quiet=0
       const taken=db.prepare("SELECT business AS key,slot FROM jobs WHERE business=? AND day=? AND slot IS NOT NULL").all(key,s.day)
       const turn={input,taken,intent}
       const intake=r.stage==="Intake"
       r=step(turn)
       if(intake && r.stage==="Intake" && !intent && env.INTAKE_URL && env.INTAKE_MODEL &&
          eligible(input) && s.turns.filter(t=>t.intent).length<2){
         // Release the write lock before inference and recheck state on return.
         db.exec("ROLLBACK")
         const request=id+":"+n
         if(!pending.has(request)){
           pending.set(request,infer(env,input)
             .then(label=>respond(path,p,signature,label))
             .finally(()=>pending.delete(request)))
         }
         return pending.get(request)
       }
       s.turns.push(turn)
       job=ledger.find(j=>j.ref===id)
       if(job?.kind==="Transfer requested"){
         s.issue=job.issue;s.urgent=job.urgent;job=null
         const number=env[key.toUpperCase()+"_TRANSFER"]
         if(/^\+[1-9]\d{7,14}$/.test(number)&&number!==p.To){
           xml.say(r.text);xml.dial({action,timeout:18},number);s.dial=true
         }else s.callback=true
       }
     }
     if(s.callback && (!r.done || r.stage==="Transfer requested")){
       r=/^\+[1-9]\d{7,14}$/.test(s.phone)?
         {text:"A team member is unavailable. May I save your caller ID for a callback? Say yes or no."}:
         {text:"I cannot receive your caller ID. Please call back during business hours.",done:true}
     }
     if(job)db.prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?)").run(id,key,s.day,job.slot||null,s.phone,JSON.stringify(job))
     if(job)alerts.queue(id,key)
     if(!s.dial){
       if(r.done){xml.say(r.text);xml.hangup();s.done=true}
       else xml.gather({action,input:"speech",speechTimeout:"auto",actionOnEmptyResult:true,timeout:6}).say(r.text)
     }
     if(s.done){s.phone="";s.turns=[];delete s.issue}
     s.responses.push(xml.toString())
     db.prepare("INSERT OR REPLACE INTO calls VALUES(?,?)").run(id,JSON.stringify(s))
     db.exec("COMMIT")
     return s.responses[n]
   }catch(e){db.exec("ROLLBACK");throw e}
 }
 const staff=require('./dispatch').dispatch(db,env)
 const server=http.createServer(async(req,res)=>{
   try{
     if(req.url.startsWith('/dispatch'))return staff(req,res)
     if(req.method==="GET"&&["/","/index.html","/desk.js"].includes(req.url)){
       const js=req.url==="/desk.js"
       res.setHeader("Content-Type",(js?"text/javascript":"text/html")+"; charset=utf-8")
       return res.end(fs.readFileSync(__dirname+(js?"/desk.js":"/index.html")))
     }
     if(req.method!=="POST"){res.writeHead(404);return res.end()}
     let body=""
     req.setEncoding("utf8")
     for await(const chunk of req){body+=chunk;if(body.length>32768)throw Error("Size")}
     const xml=await respond(req.url,Object.fromEntries(new URLSearchParams(body)),req.headers["x-twilio-signature"])
     res.writeHead(xml?200:403,{"Content-Type":"text/xml","Cache-Control":"no-store"});res.end(xml||"")
   }catch{res.writeHead(400);res.end()}
 })
 if(require.main===module)alerts.start(server)
 return {server,db,respond,alerts}
}
module.exports={service}
if(require.main===module)service().server.listen(Number(process.env.PORT||3000),process.env.HOST||"127.0.0.1")
