/* Only exact retained training rows; all held sets excluded from preparation. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {orderVector,BASE} from "./oa_context_order_model.mjs";
import {load} from "./oa_language_model.mjs";
const [flag,root,prior,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const m=read(root,"manifest.json"),rows=read(root,"train.json"),pairs=read(root,"train-pairs.json"),w=read(prior,"model.json");load(w);
if(m.trainSha256!=="543fb760edd2feb19609eb2fa3579a7182e8dfc4009d2e2a592129d91133086d"||hash(rows)!==m.trainSha256||m.pairSha256!=="8f2c307d680619b5ddeec202b1456511db96a61654d5010d4027425575df81c2"||hash(pairs)!==m.pairSha256||rows.length!==22296||pairs.length!==192||w.weightsSha256!==BASE)throw Error("Changed retained context train lineage");
const ordered=rows.map(r=>({...r,orderIds:orderVector(r.lang,r.text).map(x=>x[0])}));
if(ordered.some(r=>!r.orderIds.length))throw Error("Missing ordered feature");
mkdirSync(out,{recursive:false});writeFileSync(join(out,"train.json"),JSON.stringify(ordered));writeFileSync(join(out,"pairs.json"),JSON.stringify(pairs));
const manifest={synthetic:true,schema:"oa-context-order-train-v1",canExecute:false,baseWeightsSha256:BASE,sourceTrainSha256:m.trainSha256,sourcePairsSha256:m.pairSha256,trainSha256:hash(ordered),pairsSha256:hash(pairs),trainRows:ordered.length,labels:m.labels,distinctTextRows:new Set(rows.map(r=>r.lang+":"+r.text)).size};
writeFileSync(join(out,"manifest.json"),JSON.stringify(manifest));console.log("OA_CONTEXT_ORDER_DATA "+JSON.stringify(manifest));
