const test=require("node:test"),a=require("node:assert/strict");
const {desk}=require("./desk"),{sandbox}=require("./adapter");
const book=["sink leak","42 Oak Lane","9 AM","yes"];
function run(inputs,mode="day",firm="bay"){
 const rows=[],d=desk(firm,rows,mode);
 return {r:inputs.map(d.turn).at(-1),rows,d}
}
for(const [label,inputs,mode,expected,writes,firm] of [
 ["Book once",book,"day","Booked",1],
 ["HVAC at night",["AC tune up","42 Oak Lane","2 pm","Yes"],"night","Booked",1,"air"],
 ["No duplicate on retry",[...book,"yes"],"day","Booked",1],
 ["Require approval",book.slice(0,3),"day","Confirm",0],
 ["Ambiguous consent",[...book.slice(0,3),"yes but wait"],"day","Confirm",0],
 ["Cancellation",[...book.slice(0,3),"cancel"],"day","Closed",0],
 ["Reject invalid address",["sink","Oak"],"day","Address",0],
 ["Unavailable time",["sink","42 Oak Lane","7 PM"],"day","Select time",0],
 ["Urgent pipe",["burst pipe"],"night","Transfer requested",1],
 ["Agent on demand",["person"],"day","Transfer requested",1],
 ["Interrupt booking",["sink","human"],"night","Transfer requested",1],
 ["Callback consent",["human"],"missed","Callback",0],
 ["Unanswered call",["human","yes"],"missed","Callback saved",1],
 ["Declined callback",["human","no"],"missed","Closed",0],
 ["Calendar failure",book,"offline","Callback",0],
 ["No false booking",[...book,"yes"],"offline","Callback saved",1],
 ["Wrong trade",["AC check"],"day","Intake",0],
 ["Hazard overrides scheduling",["gas leak"],"day","Emergency referral",0]
])test(label,()=>{const {r,rows}=run(inputs,mode,firm);a.equal(r.stage,expected);a.equal(rows.length,writes);if(expected!=="Booked")a.ok(!rows.some(j=>j.slot))});
test("Concurrent confirmation",()=>{const rows=[],x=desk("bay",rows,"day",1),y=desk("bay",rows,"day",2);for(const t of book){x.turn(t);y.turn(t)}a.equal(rows.length,1);a.equal(y.available().includes("9 AM"),false)});
test("Isolated calendars",()=>{const {rows}=run(book);a.equal(desk("air",rows).available().length,3);a.equal(desk("bay",rows).available().length,2)});
test("Unknown tenant",()=>a.throws(()=>desk("no")));
for(const provider of ["vapi","retell"])test(provider+" tool messages and replay",()=>{
 const handle=sandbox();let last;
 book.forEach((utterance,i)=>{
 const name="reception_turn",args={utterance},id=String(i);
 const body=provider==="vapi"?{message:{call:{id:"abc"},toolCallList:[{id,function:{name,arguments:JSON.stringify(args)}}]}}:{call:{call_id:"abc"},tool_call_id:id,name,args};
 const out=handle("bay",provider,body);a.deepEqual(handle("bay",provider,body),out);
 last=provider==="vapi"?JSON.parse(out.results[0].result):out
 });a.equal(last.stage,"Booked")
});
