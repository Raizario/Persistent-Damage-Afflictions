import { importSpellCatalog } from "./spell-catalog.mjs";
const ID="persistent-afflictions";
const DICE=[4,6,8,10,12];
const TYPES={laceration:{name:"Laceration",damage:"slashing"},burning:{name:"Burning",damage:"fire"},poison:{name:"Poison",damage:"poison"},rot:{name:"Rot",damage:"necrotic"},corrosion:{name:"Corrosion",damage:"acid"},frostbite:{name:"Frostbite",damage:"cold"},"psychic-strain":{name:"Psychic Strain",damage:"psychic"},shock:{name:"Shock",damage:"lightning"}};
const f=(doc,key,def)=>doc.getFlag(ID,key)??def;
const esc=s=>foundry.utils.escapeHTML(String(s));
const owned=()=>game.user.isGM;
const primary=()=>game.user.isGM && game.users.activeGM?.id===game.user.id;
const icons={laceration:"blood",burning:"fire",poison:"poison",rot:"skull",corrosion:"acid",frostbite:"frozen","psychic-strain":"daze",shock:"lightning"};
const iconFor=type=>`icons/svg/${icons[type]}.svg`;
const busy=new Set();
function current(actor,type){return (actor.effects?.contents??[]).find(e=>e.getFlag(ID,"type")===type);}
function actorFromToken(token){return token?.actor??null;}
async function safeUpdate(effect,data){if(!owned())return;await effect.update(data);}
async function apply(actor,type,die=4,forceEscalate=false){
 if(!owned())return ui.notifications.warn("Only the GM can change persistent afflictions in this version.");
 if(!actor||!TYPES[type])return;
 const existing=current(actor,type);let old=existing?Number(f(existing,"die",4)):0;
 if(existing){if(!forceEscalate&&game.settings.get(ID,"resetOnReapply")&&DICE.includes(Number(die))&&Number(die)>old){await existing.update({name:`${TYPES[type].name} (d${DICE.includes(Number(die))?Number(die):4})`,[`flags.${ID}.die`]:DICE.includes(Number(die))?Number(die):4,disabled:false});return;}const index=DICE.indexOf(old);if(index===4){await overflow(actor,type,existing);return;}
  await safeUpdate(existing,{name:`${TYPES[type].name} (d${DICE[index+1]})`,[`flags.${ID}.die`]:DICE[index+1]});return;
 }
 const size=DICE.includes(Number(die))?Number(die):4;
 await actor.createEmbeddedDocuments("ActiveEffect",[{name:`${TYPES[type].name} (d${size})`,img:iconFor(type),statuses:[`pa-${type}`],disabled:false,transfer:false,changes:[],flags:{[ID]:{type,die:size,overflow:0}}}]);
}
async function step(actor,type,delta){if(!owned())return;const e=current(actor,type);if(!e){if(delta>0)await apply(actor,type,4);return;}let i=DICE.indexOf(Number(f(e,"die",4)));if(delta>0){await apply(actor,type,4,true);return;}if(i<=0)await e.delete();else await e.update({name:`${TYPES[type].name} (d${DICE[i-1]})`,[`flags.${ID}.die`]:DICE[i-1]});}
async function damage(actor,formula,type,flavor,e=null,auto=false,announcement=null){
 const roll=await new CONFIG.Dice.DamageRoll(formula,{}, {type,configured:true}).evaluate();
 const pending={actor:actor.uuid,type,value:roll.total,effect:e?.id??null,die:e?Number(f(e,"die",4)):null,resolved:false};
 const message=await roll.toMessage({speaker:ChatMessage.getSpeaker({actor}),flavor:`${flavor} — ${type} damage`,flags:{[ID]:{pending,announcement}}});
 if(auto&&message)await resolveDamage(message,1);
 return roll;
}
async function resolveDamage(message,multiplier){
 if(!primary()||busy.has(message.uuid))return;
 busy.add(message.uuid);
 try{
  const p=f(message,"pending",null);if(!p||p.resolved)return;
  const actor=await fromUuid(p.actor);if(!actor?.applyDamage)throw Error("Afflicted actor is unavailable");
  const e=p.effect?actor.effects.get(p.effect):null;
  if(p.effect&&(!e||e.disabled||Number(f(e,"die",4))!==p.die))throw Error("Affliction changed since this roll; dismiss the outdated card and roll again.");
  let applied=false;
  const watch=(a,amount,opts)=>{if(a.uuid===actor.uuid&&opts.origin===message)applied=true;};
  Hooks.on("dnd5e.applyDamage",watch);
  try{await actor.applyDamage([{type:p.type,value:p.value,properties:new Set()}],{multiplier,origin:message});}
  finally{Hooks.off("dnd5e.applyDamage",watch);}
  if(!applied)return;
  await message.setFlag(ID,"pending",{...p,resolved:true,multiplier});
  if(e)await step(actor,f(e,"type",""),-1);
 }finally{busy.delete(message.uuid);}
}
async function overflow(actor,type,e){const count=Number(f(e,"overflow",0))+1;await e.setFlag(ID,"overflow",count);
 const msg={laceration:"Immediate 1d4 slashing damage",burning:"Immediate 1d8 fire damage",poison:`Next attack or save: -${2*count} (consumed after roll)`,rot:`Strength and Dexterity saves: -${count} until end of next turn`,corrosion:`Persistent AC penalty: -${count}; remains after active corrosion is removed`,frostbite:`No reactions until end of next turn; speed -${5*count} ft`,"psychic-strain":`Intelligence, Wisdom, Charisma saves: -${count} until end of next turn`,shock:`No reactions; attacks and saves -${count} until start of next turn`}[type];
 if(type==="laceration")await damage(actor,"1d4","slashing","Laceration overflow",null,game.settings.get(ID,"autoDamage"));
 if(type==="burning")await damage(actor,"1d8","fire","Burning overflow",null,game.settings.get(ID,"autoDamage"));
 if(type==="corrosion")await actor.setFlag(ID,"corrosionScar",Number(f(actor,"corrosionScar",0))+1);
 await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:`<div class="pa-overflow"><h3>${esc(TYPES[type].name)} — Overflow Stage ${count}</h3><p>${esc(msg)}</p><p>Persistent die remains at <strong>d12</strong>. Apply any non-damage effects manually.</p></div>`});
}
function orderAfflictions(entries){
 // Shuffle first, then stable-sort by severity to make every tied order equally likely.
 for(let i=entries.length-1;i>0;i--){
  const j=Math.floor(Math.random()*(i+1));[entries[i],entries[j]]=[entries[j],entries[i]];
 }
 return entries.sort((a,b)=>b.die-a.die);
}
async function tick(actor,auto=false,announce=false){
 if(!owned())return;
 const entries=orderAfflictions(Object.entries(TYPES).map(([type,def])=>{
  const e=current(actor,type);return {type,def,e,die:e?Number(f(e,"die",4)):0};
 }).filter(({e,die})=>e&&!e.disabled&&DICE.includes(die)));
 for(const {type,def,e,die} of entries){
  if(!actor.effects.get(e.id)||e.disabled||Number(f(e,"die",4))!==die)continue;
  if(!e.statuses.has(`pa-${type}`))await e.update({img:iconFor(type),statuses:[`pa-${type}`]});
  if(game.messages.contents.some(m=>{const p=f(m,"pending",null);return p&&!p.resolved&&p.actor===actor.uuid&&p.effect===e.id&&p.die===die;}))continue;
  await damage(actor,`1d${die}`,def.damage,`${def.name} persistent damage`,e,auto,announce?type:null);
 }
}
function controls(actor){const items=Object.entries(TYPES).map(([key,def])=>{const e=current(actor,key);const die=e?`d${f(e,"die",4)}`:"—";return `<div class="pa-line"><strong>${esc(def.name)}</strong><span>${die}</span><button type="button" data-pa="toggle" data-type="${key}">${e?"On":"Off"}</button><button type="button" data-pa="add" data-type="${key}">+</button><button type="button" data-pa="down" data-type="${key}">−</button></div>`;}).join("");return `<div class="pa-panel"><p>GM condition controls. + reapplies or overflows at d12; − steps down.</p>${items}<hr/><button type="button" data-pa="tick">Resolve start-of-turn damage</button><button type="button" data-pa="clear-scar">Clear corrosion AC scars (${Number(f(actor,"corrosionScar",0))})</button></div>`;}
async function showActor(actor){if(!actor)return ui.notifications.warn("Select a token or open an actor first.");const w=new foundry.applications.api.DialogV2({window:{title:`Afflictions — ${actor.name}`},content:controls(actor),buttons:[{action:"close",label:"Close",default:true}],render:(_ev,el)=>{el.querySelectorAll("[data-pa]").forEach(b=>b.addEventListener("click",async()=>{let action=b.dataset.pa,type=b.dataset.type;try{if(action==="toggle"){const e=current(actor,type);if(e)await e.delete();else await apply(actor,type,4);}if(action==="add")await step(actor,type,1);if(action==="down")await step(actor,type,-1);if(action==="tick")await tick(actor);if(action==="clear-scar")await actor.unsetFlag(ID,"corrosionScar");w.close();await showActor(actor);}catch(err){console.error(ID,err);ui.notifications.error(err.message);}}));}});await w.render(true);}
function selectedActor(){return canvas?.tokens?.controlled?.[0]?.actor??null;}
function openPanel(){showActor(selectedActor());}
function itemAffliction(item){return f(item,"weaponAffliction",null);}
async function configureItem(item){if(!owned())return;const value=itemAffliction(item)||{};const choices=Object.entries(TYPES).map(([k,v])=>`<option value="${k}" ${value.type===k?"selected":""}>${v.name}</option>`).join("");
 const result=await foundry.applications.api.DialogV2.wait({window:{title:`Affliction configuration — ${item.name}`},content:`<div class="pa-config"><label><input id="pa-enabled" type="checkbox" ${value.enabled?"checked":""}/> Apply on a confirmed hit (GM-triggered)</label><label>Condition <select id="pa-type">${choices}</select></label><label>Initial die <select id="pa-die">${DICE.map(d=>`<option value="${d}" ${Number(value.die||4)===d?"selected":""}>d${d}</option>`).join("")}</select></label><p>Weapon application is a GM action, not an automatic hit detector in this release.</p></div>`,buttons:[{action:"save",label:"Save",default:true,callback:(_ev,b)=>({enabled:b.form.elements["pa-enabled"]?.checked??b.form.querySelector("#pa-enabled")?.checked,type:b.form.querySelector("#pa-type")?.value,die:Number(b.form.querySelector("#pa-die")?.value)})},{action:"cancel",label:"Cancel"}]});if(result?.type){
 const next={...result,mode:result.enabled?"on":"off"};
 if(value.type===next.type&&Number(value.die)===Number(next.die)){if(value.scale)next.scale=value.scale;if(value.successDie)next.successDie=value.successDie;}
 await item.setFlag(ID,"weaponAffliction",next);
 }
}
async function importCatalog(options={}){return importSpellCatalog(options);}
Hooks.once("init",()=>{game.settings.register(ID,"autoDamage",{name:"Automatically apply combat persistent damage",hint:"Off: GM resolves each chat card. On: use native damage calculation and then step down.",scope:"world",config:true,type:Boolean,default:false});game.settings.register(ID,"combatTick",{name:"Resolve persistent damage at combat turn start",hint:"Uses GM combat turn updates. Keep only one GM actively processing combat turns.",scope:"world",config:true,type:Boolean,default:true});});
Hooks.once("ready",()=>{game.persistentAfflictions={apply,step,tick,overflow,showActor,configureItem,importCatalog,types:TYPES,resolveDamage};
 if(primary()){
 importCatalog({quiet:true}).catch(err=>{console.error(ID,"Spell compendium initialization failed",err);ui.notifications.error("Persistent Afflictions spell catalog: "+err.message+". Retry with game.persistentAfflictions.importCatalog().");});
 }
});
let lastTurn="";
Hooks.on("updateCombat",async(combat,changed)=>{if(!primary()||!combat.started||!game.settings.get(ID,"combatTick"))return;if(!("turn" in changed)&&!("round" in changed))return;const key=`${combat.id}:${combat.round}:${combat.turn}`;if(lastTurn===key)return;lastTurn=key;const actor=combat.combatant?.actor;if(actor)try{await tick(actor,game.settings.get(ID,"autoDamage"),true);}catch(e){console.error(ID,e);ui.notifications.error(`Persistent Afflictions: ${e.message}`);}});
Hooks.on("renderItemSheet",(app,html)=>{if(!owned()||!app.item||!(["weapon","spell"].includes(app.item.type)))return;const root=html instanceof HTMLElement?html:html?.[0];if(!root)return;const b=document.createElement("button");b.type="button";b.className="pa-item-button";b.textContent="Persistent Affliction Settings";b.addEventListener("click",()=>configureItem(app.item));root.querySelector(".window-content")?.prepend(b);});
Hooks.on("getSceneControlButtons",controls=>{if(!owned())return;const tokens=Array.isArray(controls)?controls.find(x=>x.name==="tokens"):controls.tokens;if(!tokens)return;const tool={name:"persistent-afflictions",title:"Persistent Afflictions",icon:"fas fa-droplet",button:true,onClick:openPanel};if(Array.isArray(tokens.tools))tokens.tools.push(tool);else tokens.tools[tool.name]=tool;});

Hooks.once("init",()=>{
 game.settings.register(ID,"resetOnReapply",{name:"Minimum starting die on reapplication",hint:"If the incoming starting die exceeds the current die, use the incoming die. Otherwise escalate normally, including Overflow at d12.",scope:"world",config:true,type:Boolean,default:false});
 game.settings.register(ID,"outsideCombat",{name:"Automatic persistent damage outside combat",hint:"Every six unpaused real-time seconds, process active afflictions on the GM's viewed scene, excluding combatants.",scope:"world",config:true,type:Boolean,default:false});
});
const dom=h=>h instanceof HTMLElement?h:h?.[0];
function makeButton(label,fn){const b=document.createElement("button");b.type="button";b.textContent=label;b.addEventListener("click",async ev=>{ev.preventDefault();ev.stopPropagation();try{await fn();}catch(err){console.error(ID,err);ui.notifications.error(err.message);}});return b;}
Hooks.on("renderChatMessageHTML",(message,html)=>{
 const root=dom(html),p=f(message,"pending",null);if(!root||!p||root.querySelector(".pa-damage-actions"))return;
 const row=document.createElement("div");row.className="pa-damage-actions";row.style.cssText="display:flex;flex-wrap:wrap;gap:4px;margin:6px 0";
 if(p.resolved)row.textContent="Persistent damage resolved";
 else if(primary()){
 for(const [label,m] of [["Apply ×1",1],["¼",.25],["½",.5],["×2",2],["×4",4],["×0",0]]){const b=makeButton(label,()=>resolveDamage(message,m));b.style.flex="1";row.append(b);}
 row.append(makeButton("Dismiss roll",()=>message.setFlag(ID,"pending",{...p,resolved:true,dismissed:true})));
 }
 (root.querySelector(".message-content")??root).append(row);
});
Hooks.on("renderTokenHUD",(app,html)=>{
 const root=dom(html),actor=app.object?.actor;if(!root||!actor||!owned()||root.querySelector(".pa-hud"))return;
 const b=makeButton("Afflictions",()=>showActor(actor));b.className="pa-hud";b.title="Persistent Afflictions";
 b.style.cssText="font-size:10px;min-width:48px;pointer-events:auto";
 (root.querySelector(".col.right")??root).append(b);
});
function afflictionFields(item,activity=null){
 const key=activity?"activityAfflictions":"weaponAffliction";
 const map=f(item,key,{}),v=activity?map[activity.id]:map;
 const box=document.createElement("fieldset");box.className="pa-native-fields";
 box.innerHTML=`<legend>Persistent Affliction${activity?" (Activity)":" (Default)"}</legend><label>Application <select data-pa-mode><option value="inherit">${activity?"Inherit item default":"Disabled"}</option><option value="off">Disabled</option><option value="on">Apply on hit</option><option value="manual">Manual / save result</option></select></label><label>Condition <select data-pa-type>${Object.entries(TYPES).map(([k,t])=>`<option value="${k}">${t.name}</option>`).join("")}</select></label><label>Starting die <select data-pa-die>${DICE.map(d=>`<option value="${d}">d${d}</option>`).join("")}</select></label>`;
 const mode=box.querySelector("[data-pa-mode]"),type=box.querySelector("[data-pa-type]"),die=box.querySelector("[data-pa-die]");
 mode.value=v?.mode??(v?.enabled?"on":"inherit");type.value=v?.type??"burning";die.value=String(v?.die??4);
 box.append(makeButton("Save affliction",async()=>{
  const entry={mode:mode.value,enabled:mode.value==="on"||mode.value==="manual",type:type.value,die:Number(die.value)};
  if(v?.type===entry.type&&Number(v.die)===entry.die){if(v.scale)entry.scale=v.scale;if(v.successDie)entry.successDie=v.successDie;}
  if(activity){const next=foundry.utils.deepClone(f(item,key,{}));next[activity.id]=entry;await item.setFlag(ID,key,next);}
  else await item.setFlag(ID,key,entry);
  ui.notifications.info("Persistent affliction saved");
 }));
 return box;
}
function nativeSheet(app,html){
 const root=dom(html),activity=app.activity,item=activity?.item??app.item;
 if(!root||!item?.isOwner||root.querySelector(".pa-native-fields"))return;
 if(activity){
  if(!["attack","damage","save","utility"].includes(activity.type))return;
  const fields=[...root.querySelectorAll("fieldset")];
  const target=fields.find(x=>x.querySelector('[name^="damage."]'))??root.querySelector('[data-tab="effect"]');
  if(target)target.append(afflictionFields(item,activity));
 }else if(["weapon","spell"].includes(item.type)){
  const target=root.querySelector('[data-tab="details"]');
  if(target)target.append(afflictionFields(item));
 }
}
Hooks.on("renderApplicationV2",nativeSheet);
function configFor(message){
 const activity=message.getAssociatedActivity?.(),item=activity?.item??message.getAssociatedItem?.();
 if(!item)return null;
 const a=activity&&f(item,"activityAfflictions",{})[activity.id];
 const v=a&&a.mode!=="inherit"?a:f(item,"weaponAffliction",null);
 if(!v?.enabled||!v.scale||!DICE.includes(Number(v.die)))return v;
 let increase=0,steps=0;
 if(v.scale==="cantrip"){
  increase=Number(item.system.scalingIncrease??0);
  steps=Math.max(0,increase);
 }else{
  const origin=message.getOriginatingMessage?.();
  increase=Math.max(0,Number(origin?.system?.scaling??message.system?.scaling??0)||0);
  if(v.scale==="half")steps=Math.floor(increase/2);
  else if(v.scale==="immolation"||v.scale==="blade-barrier")steps=increase>=2?1:0;
 }
 return {...v,die:DICE[Math.min(DICE.length-1,DICE.indexOf(Number(v.die))+steps)]};
}
Hooks.on("createChatMessage",async message=>{
 if(!primary()||message.type!=="attack")return;
 const v=configFor(message);if(!v?.enabled||v.mode==="manual"||v.mode==="off")return;
 if(f(message,"hitProcessed",false))return;
 await message.setFlag(ID,"hitProcessed",true);
 for(const target of message.system.evaluatedTargets??[]){
  if(target.isMiss)continue;
  const doc=await fromUuid(target.token??target.actor);
  const actor=doc?.actor??doc;if(actor?.effects)await apply(actor,v.type,v.die);
 }
});
Hooks.once("ready",()=>{
 let elapsed=0,last=Date.now(),running=false;
 setInterval(async()=>{
  const now=Date.now(),delta=Math.min(now-last,1000);last=now;
  if(!primary()||game.paused||!canvas?.ready||!game.settings.get(ID,"outsideCombat")){elapsed=0;return;}
  elapsed+=delta;if(elapsed<6000||running)return;elapsed=0;running=true;
  try{
   const excluded=new Set(game.combats.contents.filter(c=>c.started).flatMap(c=>c.combatants.contents.map(x=>x.actor?.uuid)));
   const seen=new Set();
   for(const token of canvas.tokens.placeables){const a=token.actor;if(!a||seen.has(a.uuid)||excluded.has(a.uuid))continue;seen.add(a.uuid);await tick(a,true);}
  }catch(e){console.error(ID,e);}finally{running=false;}
 },250);
});

Hooks.on("renderChatMessageHTML",(message,html)=>{
 const root=dom(html);if(!root||!primary()||root.querySelector(".pa-manual-application"))return;
 // Use the usage card for save/utility/damage activities, rather than creating
 // redundant application buttons on every associated roll message.
 const activity=message.getAssociatedActivity?.();
 if(activity&&activity.type!=="attack"&&message.type!=="usage")return;
 if(activity?.type==="attack"&&message.type!=="attack")return;
 if(!activity&&!["attack","usage"].includes(message.type))return;
 const v=configFor(message);if(!v?.enabled||v.mode!=="manual"||!TYPES[v.type])return;
 const descriptors=message.system?.targets??[];
 if(!descriptors.length)return;
 const row=document.createElement("div");row.className="pa-manual-application";
 const applied=f(message,"manualApplied",[]);
 const isSave=activity?.type==="save";
 for(const t of descriptors){
  const id=t.token??t.actor;if(!id||applied.includes(id))continue;
  const result=isSave?message.system.outcomes?.get?.(t.token):null;
  const options=isSave?(result==="success"?(v.successDie?[["Successful save",v.successDie]]:[]):
    result==="failure"?[["Failed save",v.die]]:[["Failed save",v.die],...(v.successDie?[["Successful save",v.successDie]]:[])]):[["Apply",v.die]];
  for(const [prefix,die] of options){
   row.append(makeButton(`${prefix}: ${TYPES[v.type].name} d${die} — ${t.name}`,async()=>{
    const key=message.uuid+id;if(busy.has(key))return;busy.add(key);
    try{
     const done=f(message,"manualApplied",[]);if(done.includes(id))return;
     // Re-check native save results at click time, including legendary resistance.
     const latest=isSave?message.system.outcomes?.get?.(t.token):null;
     if(latest==="success"&&prefix==="Failed save"||latest==="failure"&&prefix==="Successful save"){
      return ui.notifications.warn("The recorded saving throw result has changed. Reopen the usage card before applying the affliction.");
     }
     const doc=await fromUuid(id);const a=doc?.actor??doc;if(!a?.effects)return;
     await apply(a,v.type,die);await message.setFlag(ID,"manualApplied",[...done,id]);
    }finally{busy.delete(key);}
   }));
  }
 }
 if(row.childElementCount)(root.querySelector(".message-content")??root).append(row);
});
const ANNOUNCEMENT_COLORS=Object.freeze({
 laceration:"#ff5364",burning:"#ff9a35",poison:"#a6ed55",rot:"#c49a65",
 corrosion:"#d4e84b",frostbite:"#76dfff","psychic-strain":"#d4a0ff",shock:"#ffe45c"
});
let announcementQueue=Promise.resolve();
const announcementSeen=new Set();
function enqueueAnnouncement(type){
 const def=TYPES[type],color=ANNOUNCEMENT_COLORS[type];
 if(!def||!color)return;
 announcementQueue=announcementQueue.catch(err=>console.error(ID,err)).then(async()=>{
  const node=document.createElement("div");
  node.className="pa-screen-announcement";
  node.textContent=def.name+" Occurs!";
  node.style.setProperty("--pa-announcement-color",color);
  node.style.left=(20+Math.random()*45)+"%";
  node.style.top=(20+Math.random()*55)+"%";
  document.body.append(node);
  try{await new Promise(resolve=>setTimeout(resolve,1150));}
  finally{node.remove();}
  await new Promise(resolve=>setTimeout(resolve,150));
 });
}
Hooks.once("init",()=>{
 game.settings.register(ID,"screenAnnouncements",{
  name:"Show persistent affliction screen announcements",
  hint:"Display colored floating text for start-of-turn afflictions. This preference is individual to each user.",
  scope:"client",config:true,type:Boolean,default:true
 });
});
Hooks.on("createChatMessage",message=>{
 const type=f(message,"announcement",null);
 if(!type||!Object.hasOwn(ANNOUNCEMENT_COLORS,type)||!message.visible||message.isContentVisible===false||!game.settings.get(ID,"screenAnnouncements")||announcementSeen.has(message.id))return;
 // The existing live damage message is only a transport; no extra chat entry is created.
 announcementSeen.add(message.id);
 if(announcementSeen.size>256)announcementSeen.delete(announcementSeen.values().next().value);
 enqueueAnnouncement(type);
});
