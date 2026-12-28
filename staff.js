"use strict"
const $=selector=>document.querySelector(selector)
let token="",base="",rows=[],generation=0
function logout(message="Signed out."){
  generation++;token="";base="";rows=[]
  $("#list").replaceChildren()
  $("#token").value=""
  $("#login").hidden=false
  $("nav").hidden=true
  $("#message").textContent=message
}
function draw(){
  const list=$("#list"),view=$("#filter").value
  list.replaceChildren()
  for(const job of rows){
    const d=job.details
    if(view!==(job.slot?"visits":job.finished?"history":"open"))continue
    const card=document.createElement("article")
    function add(tag,text){
      const item=document.createElement(tag)
      item.textContent=text;card.append(item);return item
    }
    if(d.urgent&&!job.finished)card.className="urgent"
    add("h2",(d.urgent?"Urgent · ":"")+(job.slot?job.day+" · "+job.slot:"Callback")+" · "+(job.phone||"No caller ID"))
    add("p",[d.issue,d.address].filter(Boolean).join(" · ")||"Caller requested staff assistance")
    if(job.finished)add("small","Completed "+job.finished+" UTC")
    else if(!job.slot)add("button","Mark callback complete").onclick=e=>{
      e.target.disabled=true
      load("/"+encodeURIComponent(job.ref)+"/complete")
    }
    list.append(card)
  }
  $("#message").textContent=list.children.length?list.children.length+" shown · Updated "+new Date().toLocaleTimeString():"No records in this view."
}
async function load(path=""){
  const id=++generation
  $("#message").textContent="Updating…"
  try{
    const response=await fetch(base+path,{method:path?"POST":"GET",headers:{Authorization:"Bearer "+token},redirect:"error"})
    if(id!==generation)return
    if(response.status===401)return logout("Access denied. Check your business and token.")
    if(response.status===409||response.status===204)return load()
    if(!response.ok)throw Error()
    const data=await response.json()
    if(id!==generation)return
    rows=data
    $("#login").hidden=true
    $("nav").hidden=false
    draw()
  }catch{
    if(id===generation)logout("Connection failed. Sign in again to verify the queue.")
  }
}
$("#login").onsubmit=e=>{
  e.preventDefault()
  token=$("#token").value.trim();$("#token").value=""
  base="/dispatch/"+$("#business").value
  $("#name").textContent=$("#business").selectedOptions[0].textContent
  $("#filter").value="open"
  load()
}
$("#refresh").onclick=()=>load()
$("#filter").onchange=draw
$("#logout").onclick=()=>logout()
window.addEventListener("pagehide",()=>logout())
