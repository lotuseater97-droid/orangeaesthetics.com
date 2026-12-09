/* One-time interactive local synthetic setup; no downloads or service installation. */
import {createInterface} from "node:readline/promises";
import {existsSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import {configFromArgs,launch} from "./launch.mjs";
const clean=s=>s.trim().replace(/^"(.*)"$/,"$1").trim();
export async function configure({ask,show=console.log,file=fileURLToPath(new URL("./receptionist.local.json",import.meta.url)),start=launch}={}){
 if(typeof ask!=="function"||typeof show!=="function")throw Error("Interactive setup required");
 if(existsSync(file))throw Error("Saved settings already exist. Stop the workspace and move the settings file aside before reconfiguring.");
 show("Orange Aesthetics — local synthetic receptionist setup");
 show("No actual phone calls, SMS, patient data, installs or paid services.");
 const mode=clean(await ask("Mode: 1 = typed preview, 2 = offline voice [1]: "))||"1";
 if(!["1","2"].includes(mode))throw Error("Choose 1 or 2");
 const args=[];
 if(mode==="2"){
  const root=clean(await ask("Folder containing both Vosk model directories: "));if(!root)throw Error("Vosk folder required");
  args.push("--voice","--model-root",root);
  for(const [label,flag] of [["Python 3.11 executable (blank = default)","--python"],["Optional Piper voice folder (blank = eSpeak)","--piper-root"],["Optional verified fixed WAV pack folder","--voice-pack"]]){
   const value=clean(await ask(label+": "));if(value)args.push(flag,value)
  }
  const small=clean(await ask("Optional pinned Whisper Small folder (blank = Vosk only; experimental): "));
  if(small){args.push("--whisper-small",small);const variant=clean(await ask("Experimental decoder: 1 = greedy (preferred), 2 = contextual (diagnostic only; no v8 gain) [1]: "))||"1";if(!["1","2"].includes(variant))throw Error("Choose 1 or 2");if(variant==="2")args.push("--whisper-contextual")}
 }
 const state=clean(await ask("Dedicated fictional workspace folder (blank = memory only): "));if(state)args.push("--state-dir",state);
 const port=clean(await ask("Local port [8765]: "))||"8765";args.push("--port",port);
 const check=await start(configFromArgs([...args,"--check"]));for(const row of check.check.checks)show((row.ok?"OK: ":"FIX: ")+row.name+" — "+row.detail);
 if(!check.check.ready)throw Error("Fix the checks above and run setup again. Settings were not saved.");
 const answer=clean(await ask("Save these synthetic settings for the next launch? [y/N]: ")).toLowerCase();
 if(answer!=="y"&&answer!=="yes"){show("Canceled; no settings saved.");return {saved:false}}
 const result=await start(configFromArgs([...args,"--save-config",file]));
 show("Saved. Start with start-receptionist.cmd or start-receptionist.sh. Ctrl+C stops it. For recovery without saved settings use --preview.");
 return result.saved
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{await configure({ask:q=>rl.question(q)})}catch(e){console.error(e.message);process.exitCode=1}finally{rl.close()}
}
