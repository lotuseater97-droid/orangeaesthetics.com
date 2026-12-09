/* Opt-in dedicated fictional local SQLite workspace. Never open an arbitrary application database. */
import {DatabaseSync} from "node:sqlite";
import {existsSync,lstatSync,mkdirSync,readdirSync,openSync,closeSync,realpathSync} from "node:fs";
import {resolve,join} from "node:path";
import {DemoStore} from "./store.mjs";
import {ApprovedCatalog,demoSnapshot,demoCatalog} from "./approved-catalog.mjs";
const APP_ID=0x4f415258,FILE="synthetic-receptionist.sqlite";
export function openSyntheticStore({synthetic,stateDir=null,now=Date.now()}={}){
 if(synthetic!==true||!Number.isSafeInteger(now)||now<0)throw Error("Explicit synthetic local storage required");
 if(stateDir===null){const catalog=demoCatalog(now);return {store:new DemoStore(":memory:",catalog),catalog,persistent:false}}
 if(typeof stateDir!=="string"||!stateDir.trim())throw Error("Dedicated local state directory required");
 const requested=resolve(stateDir);
 if(!existsSync(requested))mkdirSync(requested,{mode:0o700});
 if(!lstatSync(requested).isDirectory()||lstatSync(requested).isSymbolicLink())throw Error("State path must be a dedicated directory");
 const root=realpathSync(requested),path=join(root,FILE);
 let snapshot;
 if(!existsSync(path)){
  if(readdirSync(root).length)throw Error("New synthetic state directory must be empty");
  const fd=openSync(path,"wx",0o600);closeSync(fd);
  const db=new DatabaseSync(path);
  try{
   snapshot=demoSnapshot(now);
   db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE; PRAGMA application_id="+APP_ID+"; CREATE TABLE oa_fixture_meta(id INTEGER PRIMARY KEY CHECK(id=1), schema_version INTEGER NOT NULL, catalog TEXT NOT NULL);");
   db.prepare("INSERT INTO oa_fixture_meta VALUES (1,1,?)").run(JSON.stringify(snapshot));db.exec("COMMIT");
  }finally{db.close()}
 }else{
  const st=lstatSync(path);if(!st.isFile()||st.isSymbolicLink())throw Error("Invalid synthetic state file");
  const db=new DatabaseSync(path,{readOnly:true});
  try{
   if(db.prepare("PRAGMA application_id").get().application_id!==APP_ID)throw Error("Not an Orange Aesthetics synthetic state database");
   const row=db.prepare("SELECT schema_version,catalog FROM oa_fixture_meta WHERE id=1").get();
   if(!row||row.schema_version!==1||typeof row.catalog!=="string"||row.catalog.length>20000)throw Error("Invalid synthetic state metadata");
   snapshot=JSON.parse(row.catalog);
  }finally{db.close()}
 }
 const catalog=new ApprovedCatalog({synthetic:true,snapshot});
 const store=new DemoStore(path,catalog);store.db.exec("PRAGMA synchronous=FULL;");
 return {store,catalog,persistent:true}
}
