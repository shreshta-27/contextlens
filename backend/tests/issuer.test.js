import {test} from "node:test";
import assert from "node:assert/strict";
import {findFilings} from "../modules/web/filings.js";

test("a suggested issuer must match the requested company",async()=>{
 const requests=[];
 const docs=await findFilings("How much goodwill did Meridian report in its FY2023 Form 10-K?",async url=>{
   requests.push(new URL(url));
   return {body:JSON.stringify({hits:{hits:[{_id:"123",_source:{entity:"Different Industries (DI)"}}]}})};
 },AbortSignal.timeout(2000));
 assert.deepEqual(docs,[]);
 assert.equal(requests.length,1);
 assert.equal(requests[0].searchParams.get("keysTyped"),"meridian");
});
