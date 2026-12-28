"use strict"
const {createHash,timingSafeEqual}=require("node:crypto")
const {firms}=require("./desk")

function startTime(day,slot,zone){
  const [,hour,period]=/^(\d{1,2}) (AM|PM)$/.exec(slot)
  const target=Date.parse(day+"T00:00:00Z")+(Number(hour)%12+(period==="PM"?12:0))*3600000
  const formatter=new Intl.DateTimeFormat("en-CA",{
    timeZone:zone,hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"
  })
  let instant=target
  for(let i=0;i<4;i++){
    const p=Object.fromEntries(formatter.formatToParts(instant).map(part=>[part.type,part.value]))
    const delta=target-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute)
    if(!delta)return instant
    instant+=delta
  }
  throw Error("Invalid local visit time")
}
const stamp=ms=>new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g,"")
function calendar(db,env){
  const zone=env.TIME_ZONE||"UTC"
  const minutes=Number(env.VISIT_MINUTES||60)
  if(!Number.isInteger(minutes)||minutes<1||minutes>180)throw Error("VISIT_MINUTES must be 1–180")
  const bookings=db.prepare("SELECT ref,day,slot FROM jobs WHERE business=? AND slot IS NOT NULL AND json_extract(details,'$.kind')='Booked' ORDER BY day,slot")
  function token(key){
    const value=env[key.toUpperCase()+"_CALENDAR_TOKEN"]
    if(!value||!/^[A-Za-z0-9_-]{32,128}$/.test(value))return null
    if([env.AIR_STAFF_TOKEN,env.BAY_STAFF_TOKEN,env.TWILIO_AUTH_TOKEN,env.INTAKE_KEY].includes(value)||
       env.AIR_CALENDAR_TOKEN===env.BAY_CALENDAR_TOKEN)return null
    return value
  }
  function feed(key,res){
    const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Fieldline//Visits//EN","CALSCALE:GREGORIAN"]
    const now=stamp(Date.now())
    for(const {day,slot,ref} of bookings.all(key)){
      const start=startTime(day,slot,zone)
      const uid=createHash("sha256").update(key+"/"+ref).digest("hex").slice(0,40)
      lines.push("BEGIN:VEVENT","UID:"+uid+"@fieldline.invalid","DTSTAMP:"+now,
        "DTSTART:"+stamp(start),"DTEND:"+stamp(start+minutes*60000),
        "SUMMARY:"+firms[key].name+" service visit","STATUS:CONFIRMED","CLASS:PRIVATE","END:VEVENT")
    }
    res.setHeader("Content-Type","text/calendar; charset=utf-8")
    res.setHeader("Content-Disposition",'attachment; filename="'+key+'-visits.ics"')
    res.end(lines.concat("END:VCALENDAR","").join("\r\n"))
  }
  function subscribe(req,res){
    const path=/^\/dispatch\/feed\/(air|bay)\/([A-Za-z0-9_-]{32,128})\.ics$/.exec(req.url)
    const secret=path&&token(path[1])
    if(req.method!=="GET"||!secret||secret.length!==path[2].length||
       !timingSafeEqual(Buffer.from(secret),Buffer.from(path[2]))){
      res.writeHead(404);return res.end()
    }
    feed(path[1],res)
  }
  return {feed,subscribe,token}
}
module.exports={calendar,startTime}
