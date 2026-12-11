// Actual Chromium + actual restricted PostgreSQL + actual protected hosted application.
// Explicit disposable test process only. No provider, hosted database, production listener or login route.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {startDisposablePostgres,requireDisposableConfig} from '../app/db/local-postgres-fixture.mjs';
import {seedHostedOperationalFixture} from '../app/tests/fixtures/hosted-operational-fixture.mjs';
import {createHostedOperationalApplication} from '../app/server/hosted-operational-application.mjs';
import {createHostedPortalApplication} from '../app/server/hosted-portal-application.mjs';
requireDisposableConfig(process.env);
const {chromium}=await import(pathToFileURL(process.env.OA_PLAYWRIGHT_MODULE).href);
const output=process.env.OA_PORTAL_OUTPUT??'/tmp/oa-hosted-browser-review';
await mkdir(output,{recursive:true});
const temp=await mkdtemp(join(tmpdir(),'oa-hosted-browser-'));
const results=[],errors=[],external=[];
// Exact public assets, explicitly allowlisted for this disposable HTTPS review only.
const publicAssets=new Map(await Promise.all([
 ['/appointment-request.html','text/html; charset=utf-8'],['/appointment-request-client.js','text/javascript; charset=utf-8'],['/site-search.js','text/javascript; charset=utf-8'],['/styles.css','text/css; charset=utf-8']
].map(async ([path,type])=>[path,{type,body:await readFile(new URL('..'+path,import.meta.url))}])));
const publicCsp="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'";
let browser;
try{
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(temp,'key.pem'),'-out',join(temp,'cert.pem'),'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
 const tls={key:await readFile(join(temp,'key.pem')),cert:await readFile(join(temp,'cert.pem'))};
 browser=await chromium.launch({headless:true});
 for(const width of [1280,375]){
  const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'}),contexts=[];
  let portal,application,origin,clock;
  const server=createServer({...tls,requestTimeout:15000,headersTimeout:10000,maxHeaderSize:16384},async(req,res)=>{
   try{
    if(!portal||req.headers.host!==new URL(origin).host||!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(403);res.end();return;}
    const chunks=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>4096){res.writeHead(413);res.end();return;}chunks.push(chunk);}
    const body=size?Buffer.concat(chunks):undefined;
    const path=new URL(origin+req.url).pathname,asset=publicAssets.get(path);
    if(asset&&req.method==='GET'){
     res.writeHead(200,{'content-type':asset.type,'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':publicCsp});res.end(asset.body);return;
    }
    const request=new Request(origin+req.url,{method:req.method,headers:req.headers,...(body===undefined?{}:{body})});
    const result=await (path==='/api/appointment-request'?application:portal).handle(request);
    res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
   }catch{if(!res.headersSent)res.writeHead(503,{'cache-control':'no-store'});res.end();}
  });
  try{
   await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
   origin='https://127.0.0.1:'+server.address().port;
   const f=await seedHostedOperationalFixture({db,allowedOrigin:origin,browserWindows:true,publicIntake:true,businessRecords:true,businessDrafts:true,invoiceReview:true});
   await db.query("INSERT INTO public.oa_vendors(organization_id,name) VALUES($1,'Demo supplier')",[f.ids.org]);
   await db.query("INSERT INTO public.oa_tasks(organization_id,title) VALUES($1,'Demo review task')",[f.ids.org]);
   await db.query("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,'demo-draft','Demo draft service',5000,true)",[f.ids.org]);
   clock=f.at;
   application=await createHostedOperationalApplication({...f.configuration,now:()=>clock});
   const credentials={owner:await f.issue('owner'),manager:await f.issue('manager'),clinician:await f.issue('clinician'),ma:await f.issue('ma'),member:await f.issue('member','member',false,'session-a')};
   const sessions=new Map(),pages={},cookies={};
   const cookieId=req=>{const matches=(req.headers.get('cookie')??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-oa-review='));return matches.length===1?matches[0].slice('__Host-oa-review='.length):null;};
   portal=await createHostedPortalApplication({mode:'review_candidate',application,allowedOrigin:origin,resolveSession:async req=>sessions.get(cookieId(req)),endSession:async req=>sessions.delete(cookieId(req))});
   const anonymous=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:900}});contexts.push(anonymous);
   await anonymous.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().resourceType());return route.abort();});
   assert.equal((await anonymous.request.get(origin+'/portal')).status(),401);
   const wait=(page,value)=>page.waitForFunction(v=>document.getElementById('status').textContent===v,value,{timeout:15000});
   const go=async(page,view)=>{await page.locator('#workspace-nav button[data-view="'+view+'"]').click();await wait(page,'Hosted review records loaded.');assert.ok(await page.locator('#content h2').count()>0);};
   const layout=async(page)=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Page overflow');
   const snapshot=async(page,name)=>{await layout(page);await page.screenshot({path:join(output,'hosted-'+name+'-'+width+'.png'),fullPage:true});};
   const status=(page,path,options={})=>page.evaluate(async({path,options})=>(await fetch(path,{credentials:'same-origin',...options})).status,{path,options});
   const expected={owner:['callbacks','schedule','reception','pickups','staffCheckin','staffTime','membershipReview','retailStock','overview','businessContacts','businessCatalog','invoices','payments','expenses','vendors','tasks'],manager:['callbacks','schedule','reception','pickups','staffCheckin','staffTime','tasks'],clinician:['staffCheckin','staffTime'],ma:['staffCheckin','staffTime'],member:['membership','benefits','memberVisits','receipts','memberCheckin']};
   for(const [role,jwt] of Object.entries(credentials)){
    const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:900}});contexts.push(context);
    const value=randomBytes(32).toString('base64url');sessions.set(value,jwt);cookies[role]=value;
    await context.addCookies([{name:'__Host-oa-review',value,url:origin+'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
    await context.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().resourceType());return route.abort();});
    const page=pages[role]=await context.newPage();
    page.on('pageerror',e=>errors.push(role+': '+e.message));
    page.on('request',req=>{if(req.headers().authorization)errors.push('Browser sent authorization header');});
    assert.equal((await page.goto(origin+'/portal')).status(),200);await wait(page,'Hosted review records loaded.');
    assert.equal(await page.locator('#login-panel').isVisible(),false);
    assert.deepEqual(await page.locator('#workspace-nav button').evaluateAll(nodes=>nodes.map(n=>n.dataset.view)),expected[role]);
    assert.deepEqual(await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length,cookieVisible:document.cookie.includes('__Host-oa-review')})),{local:0,session:0,cookieVisible:false});
    for(const view of expected[role]){await go(page,view);await layout(page);}
    // Screenshot only data workspaces, never raw QR, cookies or session credentials.
    await snapshot(page,role);
   }
   const {owner,manager,clinician,ma,member}=pages;
   await go(owner,'businessContacts');assert.match(await owner.locator('#content').innerText(),/Synthetic member/);
   await go(owner,'vendors');assert.match(await owner.locator('#content').innerText(),/Demo supplier/);
   await go(manager,'tasks');assert.match(await manager.locator('#content').innerText(),/Demo review task/);
   await owner.getByLabel('Invented supplier name').fill('Demo: Browser supplier');
   await owner.getByLabel('Invented accounting review note').fill('Invented supplier evidence');
   await owner.getByLabel('I reviewed the supporting synthetic accounting evidence.').check();
   await owner.getByRole('button',{name:'Save reviewed supplier',exact:true}).click();await wait(owner,'Synthetic action saved.');
   assert.match(await owner.locator('#content').innerText(),/Demo: Browser supplier/);
   await manager.getByLabel('Invented task title').fill('Demo: Browser task');
   await manager.getByLabel('New task assignee',{exact:true}).selectOption(f.ids.clinician);
   await manager.getByLabel('I reviewed this invented task.').check();
   await manager.getByRole('button',{name:'Save reviewed task',exact:true}).click();await wait(manager,'Synthetic action saved.');
   const taskRow=manager.locator('tbody tr').filter({hasText:'Demo: Browser task'});
   await taskRow.getByLabel('I reviewed this task status.').check();
   await taskRow.getByRole('button',{name:'Start task',exact:true}).click();await wait(manager,'Synthetic action saved.');
   await taskRow.getByText('Review task handoff',{exact:true}).click();
   assert.equal(await taskRow.getByLabel('Handoff task assignee').inputValue(),f.ids.clinician);
   await taskRow.getByLabel('Handoff task assignee').selectOption(f.ids.medicalAssistant);
   await taskRow.getByLabel('Invented accounting review note').fill('Invented handoff evidence');
   await taskRow.getByLabel('I reviewed the supporting synthetic accounting evidence.').check();
   await taskRow.getByRole('button',{name:'Save reviewed task handoff',exact:true}).click();await wait(manager,'Synthetic action saved.');
   await taskRow.getByText('Review task handoff',{exact:true}).click();
   assert.equal(await taskRow.getByLabel('Handoff task assignee').inputValue(),f.ids.medicalAssistant);
   await taskRow.getByLabel('I reviewed this task status.').check();
   await taskRow.getByRole('button',{name:'Complete task',exact:true}).click();await wait(manager,'Synthetic action saved.');
   assert.match(await taskRow.innerText(),/done/);
   await manager.reload();await wait(manager,'Hosted review records loaded.');await go(manager,'tasks');
   assert.match(await taskRow.innerText(),/done/);
   assert.equal((await db.query("SELECT count(*)::int AS n FROM public.oa_tasks WHERE title='Demo: Browser task' AND assigned_to=$1 AND status='done'",[f.ids.medicalAssistant])).rows[0].n,1);
   assert.equal(await status(manager,'/api/owner/records?collection=payments'),403);
   assert.equal(await status(clinician,'/api/owner/records?collection=contacts'),403);
   assert.equal(await status(manager,'/api/owner/retail/stock'),403);
   assert.equal(await status(member,'/api/staff/schedule'),401);
   assert.equal(await status(clinician,'/api/owner/time'),403);
   // Deliberate negative HTTP probe is separate from ordinary page request observation.
   assert.equal((await owner.context().request.get(origin+'/api/private/session',{headers:{authorization:'Bearer browser-supplied'}})).status(),403);
   assert.equal(await status(member,'/api/demo-member/login',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}),404);
   await go(member,'memberVisits');
   assert.equal(await member.locator('#callback-booking-date,#appointment-date,#appointment-time').count(),0);
   await member.locator('#callback-service').selectOption('laser');
   await member.locator('#callback-phone').fill('202-555-0101');
   await member.getByRole('button',{name:'Request a callback',exact:true}).click();await wait(member,'Demo service request received. Staff callback pending.');
   assert.match(await member.locator('#content').innerText(),/awaiting callback/);
   await go(manager,'callbacks');
   const row=manager.locator('tbody tr').filter({hasText:'Synthetic member'});assert.equal(await row.count(),1);
   await row.getByRole('button',{name:'Mark contacted',exact:true}).click();await wait(manager,'Demo callback queue updated.');
   await row.getByRole('button',{name:'Arrange appointment',exact:true}).click();
   await manager.locator('#callback-booking-date').fill(f.bookDate);
   await manager.getByRole('button',{name:'Find staff appointment times',exact:true}).click();await wait(manager,'Staff appointment times loaded.');
   assert.match(await manager.locator('#callback-booking-time option').first().innerText(),/Provider A \/ Room A/);
   await manager.locator('#callback-booking-time').selectOption('0');await manager.locator('#callback-booking-agreed').check();
   await manager.getByRole('button',{name:'Confirm staff appointment',exact:true}).click();await wait(manager,'Demo appointment confirmed by staff.');
   assert.equal((await db.query('SELECT count(*)::int AS n FROM oa_private.callback_appointments')).rows[0].n,1);
   await go(member,'memberCheckin');
   await member.getByRole('button',{name:'Generate check-in code',exact:true}).click();await wait(member,'Demo check-in code ready.');
   const code=await member.locator('#member-checkin-code').innerText();
   assert.match(code,/^oa1_[A-Za-z0-9_-]{43}$/);
   assert.equal(await member.evaluate(async()=>{const canvas=document.getElementById('member-checkin-qr'),ctx=canvas.getContext('2d'),{default:decode}=await import('/checkin-decoder.mjs');return decode(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height)?.data===document.getElementById('member-checkin-code').textContent;}),true);
   await go(ma,'staffCheckin');await ma.locator('#staff-checkin-code').fill(code);
   await ma.getByRole('button',{name:'Check in demo member',exact:true}).click();
   await ma.waitForFunction(()=>document.getElementById('status').textContent.startsWith('Demo arrival recorded for '));
   await go(member,'membership'); // clear raw QR DOM before any screenshot or subsequent review
   await go(manager,'reception');await manager.getByLabel('Confirmed appointment').selectOption(f.ids.a1);
   await manager.getByLabel('I have reviewed the person present and selected the correct appointment.').check();
   await manager.getByRole('button',{name:'Link QR arrival',exact:true}).click();await wait(manager,'Demo appointment arrival recorded.');
   assert.match(await manager.locator('#content').innerText(),/Recorded · QR/);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM oa_private.appointment_arrivals')).rows[0].n,1);
   await snapshot(manager,'reception-arrival');
   await go(owner,'retailStock');
   const qty=owner.locator('input[aria-label^="Receive quantity "]').first();assert.equal(await qty.count(),1);await qty.fill('2');await owner.locator('input[aria-label^="Unit cost USD "]').first().fill('10.00');
   await owner.locator('button').filter({hasText:/^Receive /}).first().click();await wait(owner,'Test stock received.');
   assert.equal((await db.query('SELECT sum(quantity_delta)::int AS n FROM public.oa_inventory_movements')).rows[0].n,2);
   await snapshot(owner,'stock-receipt');
   await go(clinician,'staffTime');await clinician.getByRole('button',{name:'Clock in',exact:true}).click();await wait(clinician,'Test clock recorded.');
   assert.match(await clinician.locator('#content').innerText(),/Clock status: working/);
   await go(ma,'staffTime');assert.match(await ma.locator('#content').innerText(),/Clock status: out/);
   await go(owner,'staffTime');assert.match(await owner.locator('#content').innerText(),/Clock status: working/);
   await clinician.reload();await wait(clinician,'Hosted review records loaded.');await go(clinician,'staffTime');assert.match(await clinician.locator('#content').innerText(),/Clock status: working/);
   await snapshot(owner,'workforce');
   await go(owner,'expenses');
   await owner.getByLabel('Draft expense supplier').selectOption({label:'Demo supplier'});
   await owner.getByLabel('Draft expense amount USD').fill('12.34');
   await owner.getByLabel('Draft expense incurred date').fill('2026-12-10');
   await owner.getByLabel('I reviewed the invented expense evidence.').check();
   await owner.getByRole('button',{name:'Save reviewed expense draft',exact:true}).click();await wait(owner,'Synthetic action saved.');
   const expenseRow=owner.locator('tbody tr').filter({hasText:'$12.34'});assert.equal(await expenseRow.count(),1);
   await expenseRow.getByLabel('I reviewed this expense record.').check();
   await expenseRow.getByRole('button',{name:'Submit for review',exact:true}).click();await wait(owner,'Synthetic action saved.');
   await expenseRow.getByLabel('I reviewed this expense record.').check();
   await expenseRow.getByRole('button',{name:'Approve draft',exact:true}).click();await wait(owner,'Synthetic action saved.');
   assert.match(await expenseRow.innerText(),/approved/);
   assert.equal((await db.query("SELECT count(*)::int AS n FROM public.oa_expenses WHERE status='approved' AND amount_cents=1234")).rows[0].n,1);
   await expenseRow.getByText('Review expense reconciliation',{exact:true}).click();
   await expenseRow.getByLabel('Reviewed expense payment date').fill('2026-12-10');
   await expenseRow.getByLabel('Invented accounting review note').fill('Invented already-paid expense evidence');
   await expenseRow.getByLabel('I reviewed the supporting synthetic accounting evidence.').check();
   await expenseRow.getByLabel('I confirm this invented expense has already been paid.').check();
   await expenseRow.getByRole('button',{name:'Save already-paid expense evidence',exact:true}).click();await wait(owner,'Synthetic action saved.');
   assert.match(await expenseRow.innerText(),/paid/);assert.match(await expenseRow.innerText(),/2026-12-10/);
   const historic=(await db.query("INSERT INTO public.oa_expenses(organization_id,category,amount_cents,incurred_on,status) VALUES($1,'equipment',2345,'2026-12-01','paid') RETURNING id",[f.ids.org])).rows[0].id;
   await owner.reload();await wait(owner,'Hosted review records loaded.');await go(owner,'expenses');
   const historicalExpense=owner.locator('tbody tr').filter({hasText:historic});assert.equal(await historicalExpense.count(),1);
   await historicalExpense.getByText('Review expense reconciliation',{exact:true}).click();assert.match(await historicalExpense.innerText(),/Reviewed paid date: Unknown/);
   await historicalExpense.getByLabel('Reviewed expense payment date').fill('2026-12-02');
   await historicalExpense.getByLabel('Invented accounting review note').fill('Invented historical payment evidence');
   await historicalExpense.getByLabel('I reviewed the supporting synthetic accounting evidence.').check();
   await historicalExpense.getByRole('button',{name:'Save reviewed expense date',exact:true}).click();await wait(owner,'Synthetic action saved.');
   await historicalExpense.getByText('Review expense reconciliation',{exact:true}).click();
   await historicalExpense.getByLabel('Reviewed ordinary expense category').selectOption('supplies');
   await historicalExpense.getByLabel('Invented accounting review note').fill('Invented ordinary classification');
   await historicalExpense.getByLabel('I reviewed the supporting synthetic accounting evidence.').check();
   await historicalExpense.getByRole('button',{name:'Save reviewed expense classification',exact:true}).click();await wait(owner,'Synthetic action saved.');
   await owner.reload();await wait(owner,'Hosted review records loaded.');await go(owner,'expenses');
   assert.match(await historicalExpense.innerText(),/supplies/i);assert.match(await historicalExpense.innerText(),/2026-12-02/);
   assert.equal(await status(manager,'/api/owner/records?collection=expenseReconciliation'),403);
   assert.equal((await db.query("SELECT count(*)::int AS n FROM public.oa_idempotency_keys WHERE result_json->>'evidence_kind' IN ('expense_payment_evidence','expense_date_review','expense_classification_review')")).rows[0].n,3);
   assert.equal((await db.query("SELECT category FROM public.oa_expenses WHERE id=$1",[historic])).rows[0].category,'equipment');
   await go(owner,'invoices');await owner.getByLabel('Draft invoice customer').selectOption(f.ids.contact);
   await owner.getByLabel('Draft invoice service').selectOption('demo-draft');await owner.getByLabel('Draft invoice quantity').fill('2');
   await owner.getByLabel('I reviewed the invented customer and service evidence.').check();
   await owner.getByRole('button',{name:'Save reviewed invoice draft',exact:true}).click();await wait(owner,'Synthetic action saved.');
   assert.match(await owner.locator('#content').innerText(),/\$100\.00/);
   assert.equal((await db.query("SELECT count(*)::int AS n FROM public.oa_invoices WHERE status='draft' AND total_cents=10000")).rows[0].n,1);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);
   await owner.reload();await wait(owner,'Hosted review records loaded.');await go(owner,'invoices');assert.match(await owner.locator('#content').innerText(),/\$100\.00/);
   const manualInvoice=(await db.query("SELECT id FROM public.oa_invoices WHERE status='draft' AND total_cents=10000")).rows[0].id;
   const invoiceRow=owner.locator('tbody tr').filter({hasText:manualInvoice});assert.equal(await invoiceRow.count(),1);
   async function reviewInvoice(note){await invoiceRow.getByText('Review invoice lifecycle',{exact:true}).click();await invoiceRow.getByLabel('Invented accounting review note').fill(note);await invoiceRow.getByLabel('I reviewed the supporting synthetic accounting evidence.').check();}
   await reviewInvoice('Invented invoice review');
   await invoiceRow.getByRole('button',{name:'Issue reviewed synthetic invoice',exact:true}).click();await wait(owner,'Synthetic action saved.');
   assert.match(await invoiceRow.innerText(),/issued/);
   await reviewInvoice('Invented already received cash evidence');
   await invoiceRow.getByLabel('Already received synthetic amount USD').fill('40.00');
   await invoiceRow.getByRole('button',{name:'Save reviewed receipt evidence',exact:true}).click();await wait(owner,'Synthetic action saved.');
   assert.match(await invoiceRow.innerText(),/partially paid|partially_paid/);assert.match(await invoiceRow.innerText(),/\$60\.00/);
   await owner.reload();await wait(owner,'Hosted review records loaded.');await go(owner,'invoices');assert.match(await invoiceRow.innerText(),/\$60\.00/);
   const evidence=(await db.query("SELECT amount_cents,method,status FROM public.oa_payments WHERE invoice_id=$1",[manualInvoice])).rows;assert.equal(evidence.length,1);assert.equal(Number(evidence[0].amount_cents),4000);assert.equal(evidence[0].method,'cash');assert.equal(evidence[0].status,'succeeded');
   await go(owner,'payments');assert.match(await owner.locator('#content').innerText(),/\$40\.00/);
   const receiptRow=owner.locator('tbody tr').filter({hasText:manualInvoice});assert.equal(await receiptRow.count(),1);
   await receiptRow.getByText('Review receipt recognition',{exact:true}).click();assert.match(await receiptRow.innerText(),/Unreviewed receipt: \$40\.00/);
   await receiptRow.getByLabel('Reviewed earned receipt amount USD').fill('15.00');
   await receiptRow.getByLabel('Invented accounting review note').fill('Invented earned receipt evidence');
   await receiptRow.getByLabel('I reviewed the supporting synthetic accounting evidence.').check();
   await receiptRow.getByRole('button',{name:'Save reviewed receipt recognition',exact:true}).click();await wait(owner,'Synthetic action saved.');
   await owner.reload();await wait(owner,'Hosted review records loaded.');await go(owner,'payments');
   await receiptRow.getByText('Review receipt recognition',{exact:true}).click();
   assert.match(await receiptRow.innerText(),/Reviewed earned: \$15\.00/);assert.match(await receiptRow.innerText(),/Reviewed deferred: \$25\.00/);
   assert.equal(await status(manager,'/api/owner/records?collection=manualReceiptRecognition'),403);
   assert.equal((await db.query("SELECT count(*)::int AS n FROM public.oa_idempotency_keys WHERE result_json->>'evidence_kind'='manual_receipt_review'")).rows[0].n,1);
   await receiptRow.getByLabel('Already returned synthetic amount USD').fill('10.00');
   await receiptRow.getByLabel('Returned earned amount USD').fill('5.00');
   await receiptRow.getByLabel('Invented accounting review note').fill('Invented already returned funds and reopened receivable');
   await receiptRow.getByLabel('I reviewed the supporting synthetic accounting evidence.').check();
   await receiptRow.getByLabel('I confirm the invented funds were already returned and the receivable must reopen.').check();
   await receiptRow.getByRole('button',{name:'Save reviewed returned-funds evidence',exact:true}).click();await wait(owner,'Synthetic action saved.');
   await owner.reload();await wait(owner,'Hosted review records loaded.');await go(owner,'payments');
   await receiptRow.getByText('Review receipt recognition',{exact:true}).click();
   assert.match(await receiptRow.innerText(),/Reviewed earned: \$10\.00/);assert.match(await receiptRow.innerText(),/Reviewed deferred: \$20\.00/);assert.match(await receiptRow.innerText(),/Retained returned amount: \$10\.00/);
   await go(owner,'invoices');assert.match(await invoiceRow.innerText(),/\$70\.00/);
   const corrected=(await db.query('SELECT balance_cents FROM public.oa_invoices WHERE id=$1',[manualInvoice])).rows[0];assert.equal(Number(corrected.balance_cents),7000);
   assert.equal((await db.query("SELECT count(*)::int AS n FROM public.oa_idempotency_keys WHERE result_json->>'evidence_kind'='manual_receipt_refund'")).rows[0].n,1);
   assert.equal(Number((await db.query('SELECT amount_cents FROM public.oa_payments WHERE invoice_id=$1',[manualInvoice])).rows[0].amount_cents),4000);
   await go(owner,'overview');
   assert.match(await owner.locator('#content').innerText(),/profitability unavailable/i);
   const reportMetric=label=>owner.locator('.metric').filter({has:owner.getByText(label,{exact:true})}).locator('strong');
   assert.equal(await reportMetric('Reviewed gross recorded receipts').innerText(),'$40.00');
   assert.equal(await reportMetric('Retained refunds').innerText(),'$10.00');
   assert.equal(await reportMetric('Earned recognition movement').innerText(),'$10.00');
   assert.equal(await reportMetric('Known net FIFO cost movement').innerText(),'$0.00');
   assert.equal(await reportMetric('Current approved gross by review date').innerText(),'$0.00');
   assert.match(await owner.locator('#content').innerText(),/Current supplier evidence/);assert.match(await owner.locator('#content').innerText(),/Current payroll expense evidence/);
   const periods=owner.getByLabel('Financial reporting period');
   for(const period of ['day','week','year','custom']){
    await periods.selectOption(period);
    if(period==='custom'){await owner.getByLabel('Financial report start').fill('2026-12-02');await owner.getByLabel('Financial report end').fill('2026-12-02');}
    await owner.getByRole('button',{name:'Load financial report',exact:true}).click();await wait(owner,'Financial report loaded.');await layout(owner);
   }
   assert.equal(await reportMetric('Dated ordinary paid expenses').innerText(),'$23.45');
   assert.equal(await status(manager,'/api/owner/financial-report?period=month'),403);
   assert.equal(await status(member,'/api/owner/financial-report?period=month'),401);
   const supplierExpense=(await db.query("INSERT INTO public.oa_expenses(organization_id,vendor_id,category,amount_cents,incurred_on,status) SELECT $1,id,'skincare_inventory',2000,'2026-12-10','approved' FROM public.oa_vendors WHERE organization_id=$1 AND name='Demo supplier' RETURNING id",[f.ids.org])).rows[0].id;
   const supplierReceipt=(await db.query('SELECT request_id FROM oa_private.retail_stock_receipts WHERE organization_id=$1',[f.ids.org])).rows[0].request_id;
   await go(owner,'overview');await owner.getByText('Review supplier receipt matching',{exact:true}).click();
   await owner.getByLabel('Supplier expense to match').selectOption(supplierExpense);await owner.getByLabel('Stock receipt '+supplierReceipt).check();
   const supplierControls=owner.locator('details').filter({has:owner.getByText('Review supplier receipt matching',{exact:true})}).first();
   await supplierControls.getByLabel('Invented accounting review note').fill('Reviewed invented supplier match');await supplierControls.getByLabel('I reviewed the supporting synthetic accounting evidence.').check();
   await owner.getByRole('button',{name:'Save reviewed supplier match',exact:true}).click();await wait(owner,'Synthetic action saved.');
   assert.match(await owner.locator('#content').innerText(),/Matched supplier expenses\s*\$20\.00/);
   await owner.reload();await wait(owner,'Hosted review records loaded.');await go(owner,'overview');assert.match(await owner.locator('#content').innerText(),/Matched supplier expenses\s*\$20\.00/);
   await owner.getByText('Review supplier receipt matching',{exact:true}).click();const releaseMatch=owner.locator('details').filter({has:owner.getByText('Release supplier match '+supplierExpense.slice(-8)+' · $20.00',{exact:true})}).last();
   await releaseMatch.locator('summary').click();await releaseMatch.getByLabel('Invented accounting review note').fill('Reviewed invented supplier release');await releaseMatch.getByLabel('I reviewed the supporting synthetic accounting evidence.').check();
   await releaseMatch.getByRole('button',{name:'Release reviewed supplier match',exact:true}).click();await wait(owner,'Synthetic action saved.');assert.match(await owner.locator('#content').innerText(),/Matched supplier expenses\s*\$0\.00/);
   await owner.locator('#sign-out').click();await wait(owner,'Signed out. Protected session ended.');assert.equal(await owner.locator('#workspace').isVisible(),false);
   assert.equal((await owner.reload()).status(),401);
   await qRevokeMember(db,f);
   await member.locator('#refresh').click();await wait(member,'Session expired or invalid. Sign in again.');assert.equal(await member.locator('#workspace').isVisible(),false);
   assert.equal((await member.reload()).status(),401);
   // Exercise the exact public form, not a synthetic HTML substitute or direct API-only request.
   const publicPage=await anonymous.newPage();
   publicPage.on('pageerror',e=>errors.push('public: '+e.message));
   publicPage.on('request',req=>{if(req.headers().authorization)errors.push('Public browser sent authorization header');});
   assert.equal((await publicPage.goto(origin+'/appointment-request.html?service=laser')).status(),200);
   assert.equal(await publicPage.locator('#service').inputValue(),'Laser');
   assert.equal(await publicPage.locator('input[type="date"],input[type="time"]').count(),0);
   const beforeAppointments=(await db.query('SELECT count(*)::int AS n FROM public.oa_appointments')).rows[0].n;
   async function submitGuest(){
    await publicPage.locator('#full-name').fill('Demo Customer Hosted');
    await publicPage.locator('#email').fill('demo-hosted@example.invalid');
    await publicPage.locator('#phone').fill('202-555-0104');
    await publicPage.locator('#service').selectOption('Laser');
    const receipt=publicPage.waitForResponse(r=>new URL(r.url()).pathname==='/api/appointment-request'&&r.request().method()==='POST');
    await publicPage.getByRole('button',{name:'Request a callback',exact:true}).click();
    const response=await receipt;assert.equal(response.status(),200);assert.deepEqual(await response.json(),{message:'Received'});
    await publicPage.waitForFunction(()=>document.getElementById('appointment-message').textContent.includes('No appointment has been booked.'));
   }
   await submitGuest();await submitGuest();
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_appointments')).rows[0].n,beforeAppointments);
   const guest=(await db.query("SELECT r.id,r.guest_contact_id,c.email FROM oa_private.service_requests r JOIN public.oa_contacts c ON c.organization_id=r.organization_id AND c.id=r.guest_contact_id WHERE r.is_guest")).rows;
   assert.equal(guest.length,1);assert.equal(guest[0].email,'demo-hosted@example.invalid');
   const notice=(await db.query('SELECT service_request_id,status FROM oa_private.callback_notification_outbox')).rows;
   assert.deepEqual(notice,[{service_request_id:guest[0].id,status:'held'}]);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_contacts')).rows[0].n,2);
   await go(manager,'callbacks');
   const guestRow=manager.locator('tbody tr').filter({hasText:'Demo Customer Hosted'});assert.equal(await guestRow.count(),1);
   await guestRow.getByRole('button',{name:'Mark contacted',exact:true}).click();await wait(manager,'Demo callback queue updated.');
   await guestRow.getByRole('button',{name:'Arrange appointment',exact:true}).click();
   await manager.locator('#callback-booking-date').fill(f.bookDate);
   await manager.getByRole('button',{name:'Find staff appointment times',exact:true}).click();await wait(manager,'Staff appointment times loaded.');
   await manager.locator('#callback-booking-time').selectOption('0');await manager.locator('#callback-booking-agreed').check();
   await manager.getByRole('button',{name:'Confirm staff appointment',exact:true}).click();await wait(manager,'Demo appointment confirmed by staff.');
   const booked=(await db.query('SELECT a.id,a.contact_id,a.requested_at FROM oa_private.appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id WHERE f.guest_service_request_id=$1',[guest[0].id])).rows;
   assert.equal(booked.length,1);assert.equal(booked[0].contact_id,guest[0].guest_contact_id);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_contacts')).rows[0].n,2);
   // Advance only the disposable server's clinical-local clock to the booked day.
   clock=booked[0].requested_at.getTime();
   await go(manager,'reception');
   const arrivalRow=manager.locator('tbody tr').filter({hasText:'Demo Customer Hosted'});assert.equal(await arrivalRow.count(),1);
   await arrivalRow.getByLabel('I have reviewed the person present and selected the correct appointment.').check();
   await arrivalRow.getByRole('button',{name:'Record guest arrival',exact:true}).click();await wait(manager,'Demo appointment arrival recorded.');
   assert.match(await arrivalRow.innerText(),/Recorded · Staff guest/);
   await manager.reload();await wait(manager,'Hosted review records loaded.');await go(manager,'reception');
   assert.match(await manager.locator('tbody tr').filter({hasText:'Demo Customer Hosted'}).innerText(),/Recorded · Staff guest/);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM oa_private.appointment_arrivals WHERE appointment_id=$1',[booked[0].id])).rows[0].n,1);
   assert.deepEqual((await db.query('SELECT service_request_id,status FROM oa_private.callback_notification_outbox')).rows,notice);
   await layout(publicPage);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,1); // exactly the deliberate synthetic receipt; public callback creates none
   assert.equal((await db.query('SELECT count(*)::int AS n FROM orange_app.redemptions')).rows[0].n,0);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM orange_app.payment_events')).rows[0].n,0);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   results.push({width,roles:Object.keys(expected),allOfferedWorkspaces:true,callbackBooking:true,qrCanvasAndManualScan:true,receptionArrival:true,stockReceipt:true,clockPersistence:true,sessionAndRoleDenials:true,publicFormCanonicalGuestBookingAndArrival:true,heldNotificationDeduplication:true,reviewedManualReceiptEvidence:true,manualReceiptRecognition:true,retainedManualRefundEvidence:true,ordinaryExpenseReconciliation:true,noProviderPaymentEventsOrRedemptions:true});
  }finally{
   await Promise.all(contexts.map(c=>c.close().catch(()=>{})));
   server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close();
  }
 }
 await writeFile(join(output,'hosted-browser-results.json'),JSON.stringify({mode:'synthetic_hosted_review',results,errors:errors.length,external:external.length},null,2));
 console.log('Combined hosted portal browser passed: five roles, desktop/mobile, actual protected HTTPS transport and restricted PostgreSQL, callback booking, QR/reception, inventory, time persistence, role and session denial; real public contact form, canonical guest booking/arrival, held notification, reviewed synthetic invoice/receipt evidence and earned/deferred receipt recognition and retained already-returned funds evidence and ordinary expense reconciliation.');
}finally{await browser?.close();await rm(temp,{recursive:true,force:true});}
async function qRevokeMember(db,f){await db.query('UPDATE oa_private.checkin_sessions SET revoked_at=$3 WHERE organization_id=$1 AND member_id=$2',[f.ids.org,f.memberId,new Date(f.at)]);}
