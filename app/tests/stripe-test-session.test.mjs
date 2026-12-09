import test from "node:test";
import assert from "node:assert/strict";
import {createStripeTestSessionAdapter,createStripeTestMembershipSessionAdapter} from "../lib/stripe-test-session.mjs";
const id="00000000-0000-4000-8000-000000000002";
const params={mode:"payment",line_items:[{price_data:{currency:"usd",unit_amount:9900,product_data:{name:"test_item"}},quantity:1}],success_url:"https://orangeaesthetics.com/checkout/success",cancel_url:"https://orangeaesthetics.com/checkout/cancel",client_reference_id:id,metadata:{order_id:id}};
test("posts form-encoded Stripe test session with stable idempotency",async()=>{let call;const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async(...args)=>{call=args;return {ok:true,json:async()=>({id:"cs_test_abc",url:"https://checkout.stripe.com/c/pay/cs_test_abc"})}}});const r=await fn(params,{idempotencyKey:"checkout-"+id});assert.equal(r.id,"cs_test_abc");assert.equal(call[1].headers["idempotency-key"],"checkout-"+id);assert.equal(new URLSearchParams(call[1].body).get("line_items[0][price_data][unit_amount]"),"9900")});
test("rejects live keys",()=>assert.throws(()=>createStripeTestSessionAdapter({secretKey:"sk_live_example"})));
test("rejects client supplied extra line items",async()=>{const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>{throw Error("unexpected network")}});await assert.rejects(fn({...params,line_items:[...params.line_items,...params.line_items]},{idempotencyKey:"checkout-"+id}))});
test("Stripe error does not leak response body",async()=>{const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>({ok:false})});await assert.rejects(fn(params,{idempotencyKey:"checkout-"+id}),/unavailable/)});

test("rejects forged Stripe checkout response URLs",async()=>{
 for(const url of ["https://checkout.stripe.com.evil.test/c/pay/fake","https://checkout.stripe.com@evil.test/c/pay/fake","http://checkout.stripe.com/c/pay/fake","https://checkout.stripe.com/other"]){
  const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>({ok:true,json:async()=>({id:"cs_test_abc",url})})});
  await assert.rejects(fn(params,{idempotencyKey:"checkout-"+id}),/Invalid Stripe response/,url);
 }
});

test("rejects idempotency key for a different order before contacting Stripe",async()=>{
 let contacted=false;
 const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>{contacted=true;throw Error("unexpected network")}});
 await assert.rejects(fn(params,{idempotencyKey:"checkout-00000000-0000-4000-8000-000000000003"}),/Invalid checkout fields/);
 assert.equal(contacted,false);
});
test("rejects malformed order UUID in idempotency key",async()=>{
 let contacted=false;
 const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>{contacted=true;throw Error("unexpected network")}});
 await assert.rejects(fn(params,{idempotencyKey:"checkout-zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz"}),/Invalid checkout request/);
 assert.equal(contacted,false);
});

test("rejects oversized Stripe line total without contacting Stripe",async()=>{
 let contacted=false;
 const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>{contacted=true;throw Error("unexpected network")}});
 await assert.rejects(fn({...params,line_items:[{...params.line_items[0],price_data:{...params.line_items[0].price_data,unit_amount:10000000},quantity:10}]},{idempotencyKey:"checkout-"+id}),/Invalid checkout fields/);
 assert.equal(contacted,false);
});
test("accepts maximum permitted Stripe amount",async()=>{
 const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>({ok:true,json:async()=>({id:"cs_test_abc",url:"https://checkout.stripe.com/c/pay/cs_test_abc"})})});
 const result=await fn({...params,line_items:[{...params.line_items[0],price_data:{...params.line_items[0].price_data,unit_amount:99999999},quantity:1}]},{idempotencyKey:"checkout-"+id});
 assert.equal(result.id,"cs_test_abc");
});

test("rejects Stripe response URL for a different checkout session",async()=>{
 const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>({ok:true,json:async()=>({id:"cs_test_abc",url:"https://checkout.stripe.com/c/pay/cs_test_other"})})});
 await assert.rejects(fn(params,{idempotencyKey:"checkout-"+id}),/Invalid Stripe response/);
});

test("rejects Stripe URL with matching session prefix but extra path",async()=>{
 for(const suffix of ["extra","/extra"]){
  const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>({ok:true,json:async()=>({id:"cs_test_abc",url:"https://checkout.stripe.com/c/pay/cs_test_abc"+suffix})})});
  await assert.rejects(fn(params,{idempotencyKey:"checkout-"+id}),/Invalid Stripe response/);
 }
});

test("preserves a Stripe-hosted Checkout URL fragment",async()=>{
 const url="https://checkout.stripe.com/c/pay/cs_test_abc#fidkdWxOYHwnPyd1blpx";
 const fn=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>({ok:true,json:async()=>({id:"cs_test_abc",url})})});
 assert.equal((await fn(params,{idempotencyKey:"checkout-"+id})).url,url);
});

test("server-owned recurring test session uses monthly catalog amount and no clinical information",async()=>{
 const calls=[];const fn=createStripeTestMembershipSessionAdapter({secretKey:"sk_test_example",approvedOrigin:"https://orangeaesthetics.com",fetchImpl:async(...args)=>{calls.push(args);return {ok:true,json:async()=>({id:"cs_test_membership",url:"https://checkout.stripe.com/c/pay/cs_test_membership"})}}});
 for(const [plan,amount] of [["wellness",9900],["performance",19900],["elite",39900]]){
  const result=await fn({orderId:id,planCode:plan});assert.equal(result.id,"cs_test_membership");
  const [url,req]=calls.at(-1),body=new URLSearchParams(req.body);
  assert.equal(url,"https://api.stripe.com/v1/checkout/sessions");assert.equal(body.get("mode"),"subscription");
  assert.equal(body.get("line_items[0][price_data][unit_amount]"),String(amount));assert.equal(body.get("line_items[0][price_data][recurring][interval]"),"month");assert.equal(body.get("line_items[0][price_data][product_data][name]"),"monthly_membership");
  assert.equal(body.get("metadata[order_id]"),id);assert.equal(body.get("subscription_data[metadata][order_id]"),id);
  assert.equal(req.headers["idempotency-key"],"checkout-"+id);
  assert.equal(req.headers["stripe-version"],"2024-10-28.acacia");
  assert.equal(body.get("customer_email"),null);
 }
 await assert.rejects(()=>fn({orderId:id,planCode:"unapproved"}),/Invalid reserved membership/);
 assert.equal(calls.length,3);
});
test("recurring adapter rejects non-test credentials, unsafe redirect origin and forged hosted result",async()=>{
 assert.throws(()=>createStripeTestMembershipSessionAdapter({secretKey:"sk_live_example",approvedOrigin:"https://orangeaesthetics.com"}));
 for(const origin of ["http://orangeaesthetics.com","https://orangeaesthetics.com/path","https://fake@orangeaesthetics.com"]){
  assert.throws(()=>createStripeTestMembershipSessionAdapter({secretKey:"sk_test_example",approvedOrigin:origin}));
 }
 const fn=createStripeTestMembershipSessionAdapter({secretKey:"sk_test_example",approvedOrigin:"https://orangeaesthetics.com",fetchImpl:async()=>({ok:true,json:async()=>({id:"cs_live_bad",url:"https://checkout.stripe.com/c/pay/cs_live_bad"})})});
 await assert.rejects(()=>fn({orderId:id,planCode:"wellness"}),/Invalid Stripe response/);
 const single=createStripeTestSessionAdapter({secretKey:"sk_test_example",fetchImpl:async()=>{throw Error("unexpected network")}});
 await assert.rejects(()=>single({...params,mode:"subscription"},{idempotencyKey:"checkout-"+id}),/Invalid checkout request/);
});
