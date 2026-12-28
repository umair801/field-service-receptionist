const {timingSafeEqual}=require("node:crypto")
const fs=require("node:fs")

function dispatch(db,env){
  db.exec("CREATE TABLE IF NOT EXISTS resolved(ref TEXT PRIMARY KEY REFERENCES jobs(ref), finished TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
  const calendar=require("./calendar").calendar(db,env)
  const statuses=db.prepare("SELECT channel,status FROM alerts WHERE ref=?")
  const queue=db.prepare("SELECT j.*,r.finished FROM jobs j LEFT JOIN resolved r ON j.ref=r.ref WHERE j.business=? ORDER BY r.finished IS NOT NULL, json_extract(j.details,'$.urgent') DESC,j.rowid DESC")
  const finish=db.prepare("INSERT OR IGNORE INTO resolved(ref) SELECT ref FROM jobs WHERE business=? AND ref=? AND json_extract(details,'$.kind')='Callback'")
  return (req,res)=>{
    res.setHeader("Cache-Control","no-store")
    res.setHeader("X-Content-Type-Options","nosniff")
    res.setHeader("Content-Security-Policy","default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    if(req.method==="GET"&&["/dispatch","/dispatch/ui.js"].includes(req.url)){
      const script=req.url.endsWith(".js")
      res.setHeader("Content-Type",(script?"text/javascript":"text/html")+"; charset=utf-8")
      return res.end(fs.readFileSync(__dirname+(script?"/staff.js":"/staff.html")))
    }
    if(req.url.startsWith("/dispatch/feed/"))return calendar.subscribe(req,res)
    const path=/^\/dispatch\/(air|bay)(?:\/([A-Za-z0-9-]+)\/complete|\/(visits\.ics|subscription))?$/.exec(req.url)
    if(!path){res.writeHead(404);return res.end()}
    const [,business,ref,action]=path
    const key=env[business.toUpperCase()+"_STAFF_TOKEN"]
    const provided=Buffer.from(req.headers.authorization||"")
    const expected=Buffer.from("Bearer "+key)
    if(!key||key.length<32||env.AIR_STAFF_TOKEN===env.BAY_STAFF_TOKEN||
       provided.length!==expected.length||!timingSafeEqual(provided,expected)){
      res.writeHead(401);return res.end()
    }
    if(req.method==="GET"&&!ref){
      if(action==="visits.ics")return calendar.feed(business,res)
      res.setHeader("Content-Type","application/json")
      if(action==="subscription"){
        const token=calendar.token(business)
        return res.end(JSON.stringify({path:token?"/dispatch/feed/"+business+"/"+token+".ics":null}))
      }
      return res.end(JSON.stringify(queue.all(business).map(j=>({...j,alerts:statuses.all(j.ref),details:JSON.parse(j.details)}))))
    }
    if(req.method==="POST"&&ref){
      res.writeHead(finish.run(business,ref).changes?204:409)
      return res.end()
    }
    res.writeHead(405);res.end()
  }
}
module.exports={dispatch}
