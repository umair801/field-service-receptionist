"use strict";
const firms = {
  bay: {name:"Bayline Plumbing", trade:"Plumbing", desk:"Maya", tech:"Luis", slots:["9 AM","1 PM","4 PM"]},
  air: {name:"Summit Air", trade:"HVAC", desk:"Ari", tech:"Nina", slots:["10 AM","2 PM","5 PM"]}
};
function desk(key, ledger=[], mode="day", id="1",live=false) {
  if(!Object.hasOwn(firms,key)) throw Error("Unknown business");
  const f=firms[key], ref=key+"-"+id;
  let stage="Intake", issue="", slot="", address="", urgent=false, end=false;
  const log=[], transcript=[];
  const available=()=>f.slots.filter(s=>!ledger.some(j=>j.key===key && j.slot===s));
  function say(text, next, event, done=false){
    stage=next; end=done; if(event)log.push(event);
    transcript.push(["Agent",text]);
    return {text,stage,log:[...log],ref,done};
  }
  const greeting=say("Thanks for calling "+f.name+". I’m "+f.desk+", the automated receptionist. How can I help?",stage,"Call received");
  function save(kind){
    const record={key,ref,issue,address,kind,urgent,slot:kind==="Booked"?slot:""};
    if(!ledger.some(j=>j.ref===ref)) ledger.push(record);
  }
  function handoff(){
    const target=mode==="day"?"front desk":"on-call team";
    if(mode==="missed")return say("The on-call team didn’t answer. May I save a callback request using the number you called from?","Callback","No answer");
    save("Transfer requested");
    return say("I’ll connect you to our "+target+" now.","Transfer requested","Route to "+target,true);
  }
  function offer(){
    const choices=available();
    if(!choices.length)return handoff();
    return say("Tomorrow I have "+choices.join(", ")+". Which time works for you?","Select time","Availability checked");
  }
  function turn(input,intent){
    if(end)return {text:transcript.at(-1)[1],stage,log:[...log],ref,done:true};
    let t=String(input).trim().slice(0,200); transcript.push(["Caller",t]);
    const yes=/^(yes|sure|correct|please do|confirm|ok|okay|go ahead)\b/i.test(t);
    const no=/^(no|cancel|stop|never mind)\b/i.test(t);
    if(/gas leak|gas odor|smell(?:s)? (?:of |like |natural )?gas|gas smell|co alarm|carbon monoxide|on fire/i.test(t)){
      return say("I cannot dispatch emergency help. Please contact local emergency services immediately.","Emergency referral","Booking blocked",true);
    }
    if(/\b(burst|flood\w*|urgent|emergency|no heat|overflow\w*|gushing)\b/i.test(t)){
      urgent=true;issue=t;log.push("Urgent request");return handoff();
    }
    if(/\b(human|person|manager|representative|operator|someone|dispatcher|real agent)\b/i.test(t))return handoff();
    if(stage==="Callback"){
      if(yes){save("Callback");return say("Your callback request is saved. No visit has been booked.","Callback saved","Callback queued",true)}
      if(no)return say("Understood. No callback requested.","Closed","Callback declined",true);
      return say("Should I use your caller ID for a callback? Please say yes or no.",stage);
    }
    if(no && stage!=="Intake")return say("I’ve stopped the booking. Nothing was scheduled.","Closed","No write",true);
    if(stage==="Intake"){
      if(intent!==key && classify(t)!==key && !(key==="air"?/\b(ac|a\/c|hvac|air condition\w*|furnace|heat\w*|cool\w*|thermostat)\b/i:/plumb|drain|sink|pipe|tap|toilet|faucet|water heater|leak/i).test(t))
        return say("We handle "+f.trade+" service. Please describe the issue or ask for a person.",stage);
      issue=t;return say("What’s the service address?"+(live?"":" Please use a fictional address for this demo."),"Address","Service matched");
    }
    if(stage==="Address"){
      t=t.replace(/^(?:(?:my |the )?address is |it.s |at |i live at )/i,"");if(!/^\d+\s+.{3,}/.test(t))return say("Please give the street number and street name.",stage);
      address=t.replace(/[.,!? ]+$/,"");return offer();
    }
    if(stage==="Select time"){
      t=spokenTime(t);slot=available().find(s=>new RegExp("\\b"+s.replace(" ","\\s*")+"\\b","i").test(t));
      if(!slot)return offer();
      return say(f.trade+" service at "+address+", tomorrow at "+slot+". Should I book that?","Confirm","Awaiting approval");
    }
    if(!/^(yes|sure|correct|please do|confirm|ok|okay|go ahead|yes please|yes book it|yes that.s correct)[.! ,?]*$/i.test(t) || !yes || /\b(but|except|instead|change|wait|not)\b/i.test(t))return say("Please say yes to confirm this visit or cancel to stop.",stage);
    if(!available().includes(slot)){log.push("Slot taken");return offer()}
    if(mode==="offline")return say("I can’t verify the calendar. May I queue a callback using your caller ID?","Callback","Calendar unavailable");
    save("Booked");
    return say("You’re booked for tomorrow at "+slot+". Your technician is "+f.tech+".","Booked","Booking verified",true);
  }
  return {greeting,turn,transcript,available};
}
if(typeof module!=="undefined")module.exports={desk,firms};


// Character trigram nearest-neighbor model. Abstain on weak or ambiguous matches.
function features(s){
  return new Set(s.toLowerCase().match(/[a-z]+/g)?.filter(w=>w.length>2 && !/^(the|and|for|with|can|you|have|need|please|not|working|isn|our|there|this|that|from)$/.test(w))
    .flatMap(w=>Array.from(w,(_,i)=>(" "+w+" ").slice(i,i+3)))||[])
}
const examples=Object.entries({
  air:["blowing warm air","house too hot","vent blowing hot","outside unit frozen","compressor rattling","ductwork cleaning","boiler repair","mini split broken","house freezing","aircon maintenance"],
  bay:["clogged bathtub","shower dripping","sewer backed up","garbage disposal jammed","low water pressure","sewage backup","water under cabinet","blocked bathroom","sump pump broken","hot water tank"]
}).flatMap(([key,rows])=>rows.map(row=>[key,features(row)]))
function classify(text){
  const x=features(text),scores={air:0,bay:0}
  for(const [key,y] of examples){
    const score=[...y].filter(g=>x.has(g)).length/Math.sqrt(x.size*y.size||1)
    scores[key]=Math.max(scores[key],score)
  }
  if(Math.max(scores.air,scores.bay)>.54 && Math.abs(scores.air-scores.bay)>.15)
    return scores.air>scores.bay?"air":"bay"
}
function spokenTime(t){
  const words="zero one two three four five six seven eight nine ten".split(" ")
  t=t.toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g,w=>words.indexOf(w)).replace(/([ap])\.?\s*m\.?/g,"$1m").replace(/:00/g,"")
  if(/^(?:at |around )?\d{1,2}(?: please)?[.!]?$/.test(t))t=t.replace(/\d+/,n=>n+(+n>=9?"am":"pm"))
  return t
}
