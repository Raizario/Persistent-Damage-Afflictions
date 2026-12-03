// Source catalog: Persistent Damage & Afflictions, pages 4–17.
// Item and activity structures follow the supplied dnd5e 6.2.x data models.
const ID = "persistent-afflictions";
const PACK = "persistent-afflictions-spells";
const LABEL = "Persistent Afflictions — Spells";
const REV = 1;
const DICE = [4, 6, 8, 10, 12];
const TYPES = {
  burning:"fire", corrosion:"acid", frostbite:"cold", shock:"lightning",
  laceration:"slashing", poison:"poison", rot:"necrotic", "psychic-strain":"psychic"
};
const label = s => s.split("-").map(x=>x[0].toUpperCase()+x.slice(1)).join(" ");
const escapeHTML = s => String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const idFor = i => "paSpell"+String(i+1).padStart(9,"0");
const actId = i => "paActivity"+String(i+1).padStart(6,"0");
const slug = s => s.toLowerCase().normalize("NFKD").replace(/[’']/g,"").replace(/[^a-z0-9]+/g,"-").replace(/-$/,"");
const folderId = level => "paSpellLevel"+String(level).padStart(4,"0");
const folderName = level => level === 0 ? "Cantrips" : "Level "+level;
const componentMap = {V:"vocal",S:"somatic",M:"material"};
const activationMap = {a:"action",b:"bonus",r:"reaction"};
const recurrent = new Set(["Caustic Pools","Cloud of Daggers Alt.","Cloud of Frost","Electrified Ground","Gust of Wind Alt.","Mental Fog","Rending Tornado","Cloudkill Alt.","Blade Barrier Alt."]);
const specialScaling = {
  "Burning Hands Alt.":["half",2],
  "Flaming Sphere Alt.":["half",1],
  "Chromatic Infliction":["whole",1],
  "Icicle Javelin":["whole",1],
  "Ray of Sickness Alt.":["whole",1],
  "Witch Bolt Alt.":["whole",1],
  "Cloud of Daggers Alt.":["whole",2],
  "Esoteric Infliction":["whole",1],
  "Melf’s Acid Arrow Alt.":["whole",1],
  "Flash Freeze":["whole",1],
  "Blight Alt.":["whole",1],
  "Vitriolic Sphere Alt.":["whole",2],
  "Cloudkill Alt.":["whole",1],
  "Cone of Cold Alt.":["whole",1],
  "Synaptic Static Alt.":["whole",1]
};
function targetData(target){
  const [shape,size,dimension] = String(target).split(":");
  if (/^\d+$/.test(shape)) return {
    affects:{type:"creature",count:shape==="0"?"":shape,choice:false,special:""},
    template:{type:"",units:"ft"}
  };
  if (shape === "wall" && !size) return {
    affects:{type:"creature",count:"",choice:false,special:"Wall or ring; use the spell's normal dimensions."},
    template:{type:"",units:"ft"}
  };
  return {
    affects:{type:"creature",count:"",choice:false,special:""},
    template:{type:shape,size:size??"",units:"ft",contiguous:false,
      ...(shape==="line"&&dimension?{width:dimension}:{}),
      ...(shape==="cylinder"&&dimension?{height:dimension}:{})}
  };
}
function castDuration(s){
  if(s.duration==="i") return {units:"inst",value:""};
  const [,amount,unit]=s.duration.match(/^c?(\d+)([mh])$/)??[];
  return {units:unit==="h"?"hour":"minute",value:amount??""};
}
function afflictionConfig(s, spec, mode){
  if(!spec) return null;
  const [type,die,successDie]=spec.split(":");
  const scale=s.level===0&&s.scaling.includes("becomes")?"cantrip":
    s.name==="Immolation Alt."?"immolation":
    s.name==="Blade Barrier Alt."?"blade-barrier":
    (s.name==="Rending Tornado"||/two slot levels/.test(s.scaling))?"half":"none";
  return {enabled:true,mode,type,die:Number(die),successDie:successDie?Number(successDie):null,scale};
}
function damageParts(s,formula,damageType){
  const m=/^(\d+)d(\d+)$/.exec(formula??"");
  if(!m)return [];
  const [mode,number]=specialScaling[s.name]??["",0];
  // Cantrip damage is intentionally fixed in the supplement; only the persistent die scales.
  return [{
    number:Number(m[1]),denomination:Number(m[2]),bonus:"",
    types:[damageType],custom:{enabled:false,formula:""},
    scaling:{mode,number,formula:""}
  }];
}
function makeActivity(s, index, spec, name, {repeat=false,activation,affliction,target,formulaOverride}={}){
  const [kind,formula,damageType,onSave]=spec.split(":");
  const type=kind==="r"||kind==="m"?"attack":kind==="d"?"damage":
    ["str","dex","con","int","wis","cha"].includes(kind)?"save":"utility";
  const _id=actId(index);
  const base={
    _id,type,name,sort:index*1000,img:"",
    activation:repeat?{override:true,type:activation??"special",value:null,condition:"Resolve only when the spell's ongoing trigger occurs."}:{override:false},
    consumption:{spellSlot:!repeat&&s.level>0,scaling:{allowed:false,max:""},targets:[]},
    description:{chatFlavor:affliction?label(affliction.split(":")[0])+" (see spell for persistent die and trigger)":"",value:""},
    duration:repeat?{override:true,units:"inst",value:"",concentration:false}:{override:false},
    effects:[],range:{override:false},
    target:repeat||target?{override:true,prompt:true,...targetData(target??"1")}:{override:false,prompt:true},
    uses:{max:"",spent:0,recovery:[]}
  };
  if(type==="attack"){
    base.attack={ability:"",bonus:"",critical:{threshold:null},flat:false,type:{value:kind==="m"?"melee":"ranged",classification:"spell"}};
    base.damage={critical:{bonus:""},includeBase:false,parts:damageParts(s,formulaOverride??formula,damageType)};
  }else if(type==="save"){
    base.save={ability:[kind],dc:{calculation:"spellcasting",formula:""},visible:true};
    base.damage={onSave:onSave??"none",parts:damageParts(s,formulaOverride??formula,damageType)};
  }else if(type==="damage"){
    base.damage={critical:{allow:false,bonus:""},parts:damageParts(s,formulaOverride??formula,damageType)};
  }else{
    base.roll={formula:"",name:"",prompt:false,visible:false};
  }
  return {activity:base,config:afflictionConfig(s,affliction,type==="attack"?"on":"manual")};
}
export function makeSpellItem(s,index,{folders=false}={}){
  const activities={},activityAfflictions={};
  let count=0;
  function add(spec,name,options={}){
    const {activity,config}=makeActivity(s,count++,spec,name,options);
    activities[activity._id]=activity;
    if(config)activityAfflictions[activity._id]=config;
    else activityAfflictions[activity._id]={mode:"off",enabled:false};
  }
  if(s.activity==="multi-chromatic"){
    for(const type of ["burning","corrosion","frostbite","shock"])add("r:1d6:"+TYPES[type],label(type),{affliction:type+":6"});
  }else if(s.activity==="multi-esoteric"){
    const saves={"laceration":"dex","poison":"con","rot":"con","psychic-strain":"int"};
    for(const [type,save] of Object.entries(saves))add(save+":2d6:"+TYPES[type]+":half",label(type),{affliction:type+":6"});
  }else if(s.name==="Witch Bolt Alt."){
    add(s.activity,"Cast — initial attack",{affliction:s.affliction});
    add("d:1d4:lightning","Pulse (bonus action)",{repeat:true,activation:"bonus",affliction:s.affliction});
  }else if(s.name==="Flaming Sphere Alt."){
    add("u","Create sphere");
    add("m:2d6:fire","Ram sphere (bonus action)",{repeat:true,activation:"bonus",affliction:"burning:4"});
  }else if(recurrent.has(s.name)){
    add("u","Cast — create area");
    add(s.activity,"Resolve area trigger",{repeat:true,target:s.name==="Rending Tornado"?"1":"0",affliction:s.affliction});
  }else if(s.name==="Create Bonfire Alt."){
    add(s.activity,"Cast — initial save",{affliction:s.affliction});
    add(s.activity,"Resolve ongoing trigger",{repeat:true,target:"0",affliction:s.affliction});
  }else{
    add(s.activity,s.activity==="u"?"Cast":"Resolve",{affliction:s.affliction});
  }
  // Use the single-activity configuration as the item-wide default, but keep the
  // individual activity records so additional activities can be configured independently.
  const list=Object.values(activityAfflictions);
  const defaultAffliction=list.length===1&&list[0].enabled?{...list[0]}:{enabled:false,mode:"off"};
  if(list.length===1&&list[0].enabled)activityAfflictions[Object.keys(activities)[0]]={mode:"inherit",enabled:false};
  const desc=[
    "<p><strong>Classes:</strong> "+escapeHTML(s.classes.join(", "))+"</p>",
    "<p>"+escapeHTML(s.text)+"</p>",
    s.scaling?"<p><strong>"+(s.level===0?"Cantrip Upgrade":"At Higher Levels")+".</strong> "+escapeHTML(s.scaling)+"</p>":"",
    "<p><em>Persistent Afflictions: resolve special triggers, conditional effects, duration changes, and additional targets according to the spell text. Apply save-based afflictions using the GM confirmation buttons. For ongoing spell activities, check the original slot level and adjust the persistent die or damage manually if needed.</em></p>"
  ].join("");
  return {
    _id:idFor(index),name:s.name,type:"spell",img:s.img,effects:[],
    ...(folders?{folder:folderId(s.level)}:{}),
    sort:(index+1)*100000,ownership:{default:0},
    system:{
      identifier:slug(s.name),description:{value:desc,chat:""},
      source:{book:"Persistent Damage & Afflictions",custom:"Persistent Damage & Afflictions",page:String(s.page??""),rules:"2024"},
      level:s.level,school:s.school,method:"spell",prepared:s.level===0?2:0,
      activation:{type:activationMap[s.activation],value:null,condition:s.activation==="r"?"When a creature you can see within 60 feet suffers Overflow.":""},
      duration:castDuration(s),
      range:{units:/^\d+$/.test(s.range)?"ft":s.range,value:/^\d+$/.test(s.range)?s.range:"",special:""},
      properties:[...s.components].map(x=>componentMap[x]).concat(s.duration.startsWith("c")?["concentration"]:[]),
      materials:{value:"",consumed:false,cost:0,supply:0},
      target:targetData(s.target),uses:{max:"",spent:0,recovery:[]},activities
    },
    flags:{[ID]:{catalogId:slug(s.name),catalogRevision:REV,classes:s.classes,weaponAffliction:defaultAffliction,activityAfflictions}}
  };
}
export function makeSpellItems(rows,opts={}){
  if(rows.length!==58||new Set(rows.map(s=>s.name)).size!==58)throw Error("Expected 58 distinct source spells");
  return rows.map((s,i)=>makeSpellItem(s,i,opts));
}
let importing=null;
export async function importSpellCatalog({quiet=false}={}){
  if(!game.user.isGM)return;
  if(importing)return importing;
  importing=(async()=>{
    const res=await fetch("modules/"+ID+"/scripts/spells.json");
    if(!res.ok)throw Error("Persistent Afflictions spell catalog unavailable ("+res.status+")");
    const rows=await res.json();
    // Prefer a packaged native compendium when one is present. Otherwise create
    // a normal world Item compendium using Foundry's own database APIs.
    const bundled=game.packs.get(ID+".spells");
    if(bundled){if(!quiet)bundled.render(true);return bundled;}
    let pack=game.packs.get("world."+PACK);
    if(!pack){
      const Collection=foundry.documents?.collections?.CompendiumCollection??globalThis.CompendiumCollection;
      if(!Collection?.createCompendium)throw Error("Compendium creation API unavailable");
      pack=await Collection.createCompendium({type:"Item",label:LABEL,name:PACK,package:"world"});
    }
    if(!pack)throw Error("Could not create spell compendium");
    const existing=await pack.getDocuments();
    const byName=new Map(existing.map(d=>[d.name,d]));
    const byCatalogId=new Map(existing.filter(d=>d.getFlag(ID,"catalogId")).map(d=>[d.getFlag(ID,"catalogId"),d]));
    let folders=false;
    const wasLocked=pack.locked;
    if(wasLocked)await pack.configure({locked:false});
    try{
      // Folder creation is optional; a folder API mismatch should not prevent item import.
      try{
        const missing=[...new Set(rows.map(s=>s.level))].filter(l=>!pack.folders?.get(folderId(l)));
        if(missing.length){
          await Folder.createDocuments(missing.map(l=>({_id:folderId(l),name:folderName(l),type:"Item",sorting:"a",sort:l*100000})),{pack:pack.collection,keepId:true});
        }
        folders=[...new Set(rows.map(s=>s.level))].every(l=>pack.folders?.get(folderId(l)));
      }catch(err){console.warn(ID,"Could not create spell-level folders; importing into root",err);}
      const docs=makeSpellItems(rows,{folders});
      const fresh=[],updates=[];
      for(const doc of docs){
        const id=doc.flags[ID].catalogId;
        const present=byCatalogId.get(id)??byName.get(doc.name);
        if(!present){fresh.push(doc);continue;}
        // Only replace the exact old placeholder entries. Never overwrite user-edited
        // catalog spells or existing items merely because they have the same name.
        const description=present.system.description?.value??"";
        if(present.getFlag(ID,"reference")&&description.includes("catalog placeholder")&&description.includes("not a verified spell transcription")){
          updates.push({...doc,_id:present.id,["flags."+ID+".-=reference"]:null});
        }
      }
      const ItemClass=pack.documentClass??Item.implementation??Item;
      if(fresh.length)await ItemClass.createDocuments(fresh,{pack:pack.collection,keepId:true});
      if(updates.length)await ItemClass.updateDocuments(updates,{pack:pack.collection});
      await pack.getIndex();
      if(!quiet||fresh.length||updates.length)ui.notifications.info("Persistent Afflictions spells: "+fresh.length+" added, "+updates.length+" placeholders upgraded.");
      if(!quiet)pack.render(true);
      return pack;
    }finally{
      if(wasLocked)await pack.configure({locked:true});
    }
  })().finally(()=>{importing=null;});
  return importing;
}
