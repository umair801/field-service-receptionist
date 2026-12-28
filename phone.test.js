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

