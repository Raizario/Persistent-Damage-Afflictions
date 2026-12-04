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
async function report(actor,type,before,after,reason=""){
 const text=before===after?(after?"remains at d"+after:"remains cleared"):!after?"cleared":!before?"applied at d"+after:"d"+before+" → d"+after;
 await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:"<p><strong>"+esc(TYPES[type].name)+"</strong>: "+esc(text)+(reason?" — "+esc(reason):"")+"</p>"});
}
const effectData=(type,die)=>({name:TYPES[type].name+" (d"+die+")",img:iconFor(type),statuses:["pa-"+type],disabled:false,transfer:false,changes:[],flags:{[ID]:{type,die,overflow:0,revision:foundry.utils.randomID()}}});
async function changeDie(e,type,die){await e.update({name:TYPES[type].name+" (d"+die+")",img:iconFor(type),statuses:["pa-"+type],disabled:false,[`flags.${ID}.die`]:die,[`flags.${ID}.revision`]:foundry.utils.randomID()});}
async function apply(actor,type,die=4,forceEscalate=false){
 if(!owned()||!actor||!TYPES[type])return;
 const e=current(actor,type),old=e&&!e.disabled?Number(f(e,"die",4)):0;
 const size=DICE.includes(Number(die))?Number(die):4;
 if(old===12){await overflow(actor,type,e);await report(actor,type,12,12,"Overflow");return;}
 const next=!old?size:(!forceEscalate&&game.settings.get(ID,"resetOnReapply")&&size>old?size:DICE[DICE.indexOf(old)+1]);
 if(e)await changeDie(e,type,next);else await actor.createEmbeddedDocuments("ActiveEffect",[effectData(type,next)]);
 await report(actor,type,old,next);
}
async function step(actor,type,delta){
 if(!owned())return;
 const e=current(actor,type);if(delta>0)return apply(actor,type,4,true);
 if(!e)return;
 const old=Number(f(e,"die",4)),next=DICE[DICE.indexOf(old)-1]??0;
 if(next)await changeDie(e,type,next);else await e.delete();
 await report(actor,type,old,next);
}
async function damage(actor,formula,type,flavor,e=null,auto=false,announcement=null){
 const roll=await new CONFIG.Dice.DamageRoll(formula,{}, {type,types:[type],configured:true}).evaluate();
 const pending={actor:actor.uuid,type,value:roll.total,effect:e?.id??null,affliction:e?f(e,"type",null):null,die:e?Number(f(e,"die",4)):null,revision:e?f(e,"revision",null):null,resolved:false};
 const token=actor.token??actor.getActiveTokens?.(true,true)?.[0];
 const tokenDoc=token?.document??token;
 const targets=tokenDoc?.uuid?[{token:tokenDoc.uuid,actor:actor.uuid}]:[];
 let message;
 try{message=await roll.toMessage({type:"damage",system:{targets},speaker:ChatMessage.getSpeaker({actor}),flavor,flags:{[ID]:{pending,announcement}}});}
 catch(err){console.warn(ID,"Native damage card rejected; using compatible roll card",err);message=await roll.toMessage({speaker:ChatMessage.getSpeaker({actor}),flavor:flavor+" — "+type+" damage",flags:{[ID]:{pending,announcement}}});}
 if(auto&&message)await resolveDamage(message,1);
 return roll;
}
async function resolveDamage(message,multiplier){
 if(!primary())return;
 const p=f(message,"pending",null);if(!p||p.resolved)return;
 const actor=await fromUuid(p.actor);if(!actor?.applyDamage)throw Error("Afflicted actor is unavailable");
 await actor.applyDamage([{type:p.type,value:p.value,properties:new Set()}],{multiplier,origin:message,isDelta:true});
 await completion.get(message.uuid);
}
function damageOrigin(options){return options?.origin??options?.originatingMessage;}
const applying=new Set(), completion=new Map();
Hooks.on("dnd5e.preApplyDamage",(actor,amount,updates,options)=>{
 const m=damageOrigin(options),p=m?.getFlag?.(ID,"pending");
 if(!p)return;
 if(!primary()||actor.uuid!==p.actor||p.resolved||applying.has(m.uuid)){
  ui.notifications.warn("Persistent damage must be applied once by the active GM to its original target.");return false;
 }
 applying.add(m.uuid);
 // Release the lock if another hook cancels the HP update.
 setTimeout(()=>applying.delete(m.uuid),10000);
});
Hooks.on("dnd5e.applyDamage",(actor,amount,options)=>{
 const m=damageOrigin(options),p=m?.getFlag?.(ID,"pending");
 if(!primary()||!p||p.resolved||actor.uuid!==p.actor)return;
 const task=(async()=>{try{
  const e=p.effect?actor.effects.get(p.effect):null;
  const type=p.affliction??(e&&f(e,"type",null));
  const live=type?current(actor,type):e;
  const old=live&&!live.disabled?Number(f(live,"die",4)):0;
  const matches=e&&!e.disabled&&old===p.die&&f(e,"revision",null)===(p.revision??null);
  let after=old,afterRevision=null;
  if(matches){
   after=DICE[DICE.indexOf(old)-1]??0;
   if(after){await changeDie(e,type,after);afterRevision=f(e,"revision",null);}else await e.delete();
  }
  await m.setFlag(ID,"pending",{...p,affliction:type,resolved:true,stepped:!!matches,after,afterRevision});
  if(type)await report(actor,type,old,after,matches?"persistent damage resolved":"damage applied; affliction unchanged (older roll)");
 }catch(err){console.error(ID,err);ui.notifications.error(err.message);}finally{applying.delete(m.uuid);}})();
 completion.set(m.uuid,task);task.finally(()=>completion.delete(m.uuid));
});
async function reverseResolution(message){
 if(!primary()||busy.has(message.uuid))return;
 busy.add(message.uuid);
 try{
  const p=f(message,"pending",null);if(!p?.resolved||!p.stepped||p.reversed)return;
  const actor=await fromUuid(p.actor),type=p.affliction;
  if(!actor||!TYPES[type])return;
  const e=current(actor,type);
  if(p.after?(e?.id!==p.effect||f(e,"revision",null)!==p.afterRevision):!!e){
   return ui.notifications.warn("Affliction has changed since this resolution; use the token panel to adjust it manually.");
  }
  if(e)await changeDie(e,type,p.die);else await actor.createEmbeddedDocuments("ActiveEffect",[effectData(type,p.die)]);
  await message.setFlag(ID,"pending",{...p,reversed:true});
  await report(actor,type,p.after,p.die,"affliction resolution reversed; HP unchanged");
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
  try{await damage(actor,`1d${die}`,def.damage,`${def.name} persistent damage`,e,auto,announce?type:null);}catch(err){console.error(ID,err);ui.notifications.error(def.name+": "+err.message);}
 }
}
const panels=new Map();
async function setManualDie(actor,type,die){
 if(!owned()||!TYPES[type]||![0,...DICE].includes(die))return;
 const e=current(actor,type);
 if(!die){if(e)await e.delete();return;}
 if(e){if(e.disabled||Number(f(e,"die",4))!==die)await changeDie(e,type,die);}
 else await actor.createEmbeddedDocuments("ActiveEffect",[effectData(type,die)]);
}
function controls(actor){
 const items=Object.entries(TYPES).map(([key,def])=>{
  const e=current(actor,key),die=e&&!e.disabled?Number(f(e,"die",4)):0;
  return `<div class="pa-line"><strong>${esc(def.name)}</strong><button type="button" data-pa="down" data-type="${key}" title="Decrease severity" ${die?"":"disabled"}>−</button><select data-pa-die-select data-type="${key}" aria-label="${esc(def.name)} severity">${[0,...DICE].map(d=>`<option value="${d}" ${d===die?"selected":""}>${d?"d"+d:"Off"}</option>`).join("")}</select><button type="button" data-pa="add" data-type="${key}" title="${die===12?"Trigger Overflow":"Increase severity"}">+</button></div>`;
 }).join("");
 return `<div class="pa-panel"><p>Select a die directly, or use − and +. At d12, + triggers Overflow.</p>${items}<hr><button type="button" data-pa="tick">Roll persistent damage</button><button type="button" data-pa="clear-scar">Clear corrosion AC scars (${Number(f(actor,"corrosionScar",0))})</button></div>`;
}
function refreshPanel(actor){
 const w=panels.get(actor.uuid),root=dom(w?.element)?.querySelector(".pa-panel");
 if(root){const temp=document.createElement("div");temp.innerHTML=controls(actor);root.replaceWith(temp.firstElementChild);}
}
async function showActor(actor){
 if(!actor)return ui.notifications.warn("Select a token or open an actor first.");
 const existing=panels.get(actor.uuid);if(existing?.rendered){refreshPanel(actor);existing.bringToFront?.();return;}
 const w=new foundry.applications.api.DialogV2({window:{title:"Afflictions — "+actor.name},content:controls(actor),buttons:[{action:"close",label:"Close",default:true}]});
 panels.set(actor.uuid,w);
 await w.render({force:true});
 const root=dom(w.element);
 if(!root)throw Error("Affliction dialog element unavailable");
 root.addEventListener("change",async ev=>{
  const select=ev.target.closest("[data-pa-die-select]");if(!select)return;ev.stopPropagation();
  const key=actor.uuid+":panel";if(busy.has(key))return;busy.add(key);
  try{await setManualDie(actor,select.dataset.type,Number(select.value));}catch(err){console.error(ID,err);ui.notifications.error(err.message);}finally{busy.delete(key);refreshPanel(actor);}
 });
 root.addEventListener("click",async ev=>{
  const button=ev.target.closest("[data-pa]");if(!button||button.disabled)return;
  ev.preventDefault();ev.stopPropagation();
  const key=actor.uuid+":panel";if(busy.has(key))return;busy.add(key);
  try{
   const action=button.dataset.pa,type=button.dataset.type,e=current(actor,type);
   if(action==="toggle"){if(e&&!e.disabled){const die=Number(f(e,"die",4));await e.delete();await report(actor,type,die,0);}else await apply(actor,type,4);}
   if(action==="add"||action==="down"){
    const die=e&&!e.disabled?Number(f(e,"die",4)):0;
    if(action==="add"&&die===12){await overflow(actor,type,e);await report(actor,type,12,12,"Overflow");}
    else if(action==="add")await setManualDie(actor,type,die?DICE[DICE.indexOf(die)+1]:4);
    else if(die)await setManualDie(actor,type,DICE[DICE.indexOf(die)-1]??0);
   }
   if(action==="tick")await tick(actor,false,true);
   if(action==="clear-scar")await actor.unsetFlag(ID,"corrosionScar");
  }catch(err){console.error(ID,err);ui.notifications.error(err.message);}finally{busy.delete(key);refreshPanel(actor);}
 });
}
for(const hook of ["createActiveEffect","updateActiveEffect","deleteActiveEffect"])Hooks.on(hook,e=>{if(e.parent?.uuid)refreshPanel(e.parent);});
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
// Initiative reroll modules can reorder the tracker during round transitions.
const turnTimers=new Map(),turnHistory=new Map();
function scheduleTurn(combat){
 if(!primary()||!combat?.started||!game.settings.get(ID,"combatTick"))return;
 clearTimeout(turnTimers.get(combat.id));
 turnTimers.set(combat.id,setTimeout(async()=>{
  turnTimers.delete(combat.id);
  if(!primary()||!combat.started)return;
  const c=combat.combatant;if(!c?.actor)return;
  let h=turnHistory.get(combat.id);
  if(!h||h.round!==combat.round){h={round:combat.round,seen:new Set()};turnHistory.set(combat.id,h);}
  if(h.seen.has(c.id))return;
  h.seen.add(c.id);
  try{await tick(c.actor,game.settings.get(ID,"autoDamage"),true);}catch(err){h.seen.delete(c.id);console.error(ID,err);ui.notifications.error(err.message);}
 },750));
}
Hooks.on("updateCombat",(combat,changed)=>{if("turn" in changed||"round" in changed)scheduleTurn(combat);});
Hooks.on("updateCombatant",(c,changed)=>{if("initiative" in changed&&turnTimers.has(c.parent?.id))scheduleTurn(c.parent);});
Hooks.on("combatTurnChange",(combat)=>scheduleTurn(combat));
Hooks.on("deleteCombat",c=>{clearTimeout(turnTimers.get(c.id));turnTimers.delete(c.id);turnHistory.delete(c.id);});
Hooks.on("getSceneControlButtons",controls=>{if(!owned())return;const tokens=Array.isArray(controls)?controls.find(x=>x.name==="tokens"):controls.tokens;if(!tokens)return;const tool={name:"persistent-afflictions",title:"Persistent Afflictions",icon:"fas fa-droplet",button:true,onClick:openPanel};if(Array.isArray(tokens.tools))tokens.tools.push(tool);else tokens.tools[tool.name]=tool;});

Hooks.once("init",()=>{
 game.settings.register(ID,"resetOnReapply",{name:"Minimum starting die on reapplication",hint:"If the incoming starting die exceeds the current die, use the incoming die. Otherwise escalate normally, including Overflow at d12.",scope:"world",config:true,type:Boolean,default:false});
 game.settings.register(ID,"outsideCombat",{name:"Automatic persistent damage outside combat",hint:"Every six unpaused real-time seconds, process active afflictions on the GM's viewed scene, excluding combatants.",scope:"world",config:true,type:Boolean,default:false});
});
const dom=h=>h instanceof HTMLElement?h:h?.[0];
function makeButton(label,fn){const b=document.createElement("button");b.type="button";b.textContent=label;b.addEventListener("click",async ev=>{ev.preventDefault();ev.stopPropagation();try{await fn();}catch(err){console.error(ID,err);ui.notifications.error(err.message);}});return b;}
Hooks.on("renderChatMessageHTML",(message,html)=>{
 const root=dom(html),p=f(message,"pending",null);if(!root||!p||root.querySelector(".pa-damage-actions"))return;
 const row=document.createElement("div");row.className="pa-damage-actions";
 if(p.resolved){
  root.querySelectorAll("damage-application").forEach(el=>el.remove());
  const status=document.createElement("p");status.textContent=p.reversed?"Affliction resolution reversed (HP unchanged)":p.dismissed?"Roll dismissed":p.stepped?"Persistent damage resolved; die stepped down":"Persistent damage resolved; die unchanged";row.append(status);
  if(primary()&&p.stepped&&!p.reversed)row.append(makeButton("Reverse affliction resolution",()=>reverseResolution(message)));
 }else if(primary()){
 if(message.type!=="damage")for(const [label,m] of [["Apply",1],["¼",.25],["½",.5],["×2",2],["×4",4],["×0",0]])row.append(makeButton(label,()=>resolveDamage(message,m)));
 row.append(makeButton("Dismiss roll",()=>message.setFlag(ID,"pending",{...p,resolved:true,dismissed:true})));
 }
 (root.querySelector(".message-content")??root).append(row);
});
Hooks.on("renderTokenHUD",(app,html)=>{
 const root=dom(html),actor=app.object?.actor;if(!root||!actor||!owned()||root.querySelector(".pa-hud"))return;
 const b=makeButton("Afflictions",()=>showActor(actor));b.className="pa-hud";b.innerHTML='<i class="fa-solid fa-droplet" inert></i>';b.title="Persistent Afflictions";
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
 for(const el of [mode,type,die]){el.disabled=false;el.addEventListener("change",ev=>ev.stopPropagation());}
 box.addEventListener("click",ev=>ev.stopPropagation());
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
 if(!activity&&item.isEmbedded&&app.isEditMode===false)return;
 if(activity){
  if(!["attack","damage","save","utility"].includes(activity.type))return;
  const fields=[...root.querySelectorAll("fieldset")];
  const section=root.querySelector('section.tab[data-tab="effect"]');
  const target=section?.querySelector('button[data-action="addDamagePart"]')?.closest("fieldset")??section;
  if(target)target.append(afflictionFields(item,activity));
 }else if(["weapon","spell"].includes(item.type)){
  const target=root.querySelector('section.details.tab[data-tab="details"]');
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
  const level=Number(item.actor?.system?.details?.level??item.actor?.system?.details?.cr??0);
  steps=Number.isFinite(level)&&level>0?[5,11,17].filter(n=>level>=n).length:Math.min(3,Math.max(0,Number(item.system.scalingIncrease??0)||0));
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
