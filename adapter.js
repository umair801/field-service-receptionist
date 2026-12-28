// Offline contract adapter for synthetic tool calls. Never expose as an unsigned webhook.
const {desk}=require("./desk");
function sandbox(){
 const calls=new Map(), ledger=[], cache=new Map();
 return function handle(key,provider,body,mode="day"){
  if(!["vapi","retell"].includes(provider))throw Error("Unknown provider");
  const v=provider==="vapi", callId=v?body.message.call.id:body.call.call_id;
  const tools=v?body.message.toolCallList:[{id:body.tool_call_id,function:{name:body.name,arguments:body.args}}];
  if(!callId||!tools.length)throw Error("Missing call");
  const session=JSON.stringify([key,provider,callId]);
  if(!calls.has(session))calls.set(session,desk(key,ledger,mode,provider+"-"+callId));
  const results=tools.map(({id,function:fn})=>{
   if(!id||fn.name!=="reception_turn")throw Error("Invalid tool");
   const args=typeof fn.arguments==="string"?JSON.parse(fn.arguments):fn.arguments;
   if(typeof args.utterance!=="string"||!args.utterance.trim())throw Error("Missing utterance");
   const token=JSON.stringify([session,id]);
   if(!cache.has(token))cache.set(token,calls.get(session).turn(args.utterance));
   return {name:fn.name,toolCallId:id,result:JSON.stringify(cache.get(token))};
  });
  return v?{results}:JSON.parse(results[0].result);
 }
}
module.exports={sandbox};
