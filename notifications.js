"use strict"
const {firms}=require("./desk")
const {createHash}=require("node:crypto")

function notifications(db,env,request=fetch){
  db.exec("CREATE TABLE IF NOT EXISTS alerts(ref TEXT REFERENCES jobs(ref),channel TEXT,recipient TEXT,status TEXT DEFAULT 'queued',created TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(ref,channel))")
  const enabled=env.STAFF_ALERTS==="enabled"
  const phone=/^\+[1-9]\d{7,14}$/
  const email=/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
  function destination(business,channel){
    const to=env[business.toUpperCase()+"_ALERT_"+channel.toUpperCase()]
    if(channel==="sms" && phone.test(to) && phone.test(env.TWILIO_SMS_FROM) &&
       /^AC[a-f0-9]{32}$/i.test(env.TWILIO_ACCOUNT_SID) && env.TWILIO_AUTH_TOKEN)return to
    if(channel==="email" && email.test(to) && email.test(env.ALERT_FROM) && env.RESEND_API_KEY)return to
  }
  function queue(ref,business){
    if(!enabled)return
    for(const channel of ["email","sms"]){
      const to=destination(business,channel)
      if(to)db.prepare("INSERT OR IGNORE INTO alerts(ref,channel,recipient) VALUES(?,?,?)").run(ref,channel,to)
    }
  }
  async function deliver(row,job){
    if(row.recipient!==destination(job.business,row.channel))return "review"
    const details=JSON.parse(job.details)
    const event=job.slot?"Booked "+job.day+" "+job.slot:(details.urgent?"Urgent callback requested":"Callback requested")
    const text=firms[job.business].name+" - "+event+". Open Fieldline dispatch for details."
    const options={method:"POST",redirect:"error",signal:AbortSignal.timeout(8000)}
    let response
    if(row.channel==="sms"){
      const sid=env.TWILIO_ACCOUNT_SID
      const auth=Buffer.from(sid+":"+env.TWILIO_AUTH_TOKEN).toString("base64")
      response=await request("https://api.twilio.com/2010-04-01/Accounts/"+sid+"/Messages.json",{
        ...options,headers:{Authorization:"Basic "+auth},
        body:new URLSearchParams({From:env.TWILIO_SMS_FROM,To:row.recipient,Body:text})
      })
    }else{
      response=await request("https://api.resend.com/emails",{
        ...options,headers:{Authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json",
          "Idempotency-Key":createHash("sha256").update(row.ref).digest("hex")},
        body:JSON.stringify({from:env.ALERT_FROM,to:[row.recipient],subject:"Fieldline dispatch update",text})
      })
    }
    if(!response.ok)return "review"
    const payload=await response.json()
    return (row.channel==="sms"?payload.sid:payload.id)?"accepted":"review"
  }
  async function next(){
    if(!enabled)return false
    const row=db.prepare("UPDATE alerts SET status='sending' WHERE rowid=(SELECT rowid FROM alerts WHERE status='queued' ORDER BY rowid LIMIT 1) RETURNING *").get()
    if(!row)return false
    let status="review"
    try{
      const job=db.prepare("SELECT business,day,slot,details FROM jobs WHERE ref=?").get(row.ref)
      if(db.prepare("SELECT 1 FROM resolved WHERE ref=?").get(row.ref))status="skipped"
      else status=await deliver(row,job)
    }catch{ /* A timeout may follow provider acceptance. Avoid duplicate sends. */ }
    db.prepare("UPDATE alerts SET status=? WHERE ref=? AND channel=?").run(status,row.ref,row.channel)
    if(status==="review")console.warn("Check dispatch alert status for "+row.channel)
    return true
  }
  function start(server){
    if(!enabled)return
    let busy=false
    const timer=setInterval(async()=>{
      if(busy)return
      busy=true
      try{await next()}catch{console.error("Dispatch alert queue unavailable")}
      finally{busy=false}
    },1500)
    timer.unref()
    server.once("close",()=>clearInterval(timer))
  }
  return {queue,next,start}
}
module.exports={notifications}
