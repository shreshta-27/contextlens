import {load} from "cheerio"
import {extract} from "../../services/engine.js"

// Standard US GAAP instant concepts. The SEC supplies all issuers, periods and values.
const concepts=[
  [/total current assets|inventor(?:y|ies) and current assets/i,"AssetsCurrent"],
  [/total assets/i,"Assets"],
  [/inventor(?:y|ies)/i,"InventoryNet"],
  [/property,? plant,? and equipment|property,? plant (?:and|&) equipment/i,"PropertyPlantAndEquipmentNet"],
  [/goodwill/i,"Goodwill"],
  [/deferred tax(?:es| assets?)/i,"DeferredIncomeTaxAssetsNet"],
  [/cash and cash equivalents/i,"CashAndCashEquivalentsAtCarryingValue"],
  [/short.term investments/i,"ShortTermInvestments"],
  [/total liabilities/i,"Liabilities"],
  [/accounts receivable/i,"AccountsReceivableNetCurrent"]
]

const sec="https://data.sec.gov"
const lookupOrigin="https://efts.sec.gov"
const clean=name=>name.toLowerCase().replace(/[^\w ]/g," ").replace(/\b(the|corporation|company|inc|corp|co|fy\d{4})\b/g," ").replace(/\s+/g," ").trim()

export function filingDocument(page){
  if(!page.url.startsWith(sec+"/api/xbrl/companyconcept/"))return null
  const data=JSON.parse(page.body)
  const rows=new Map()
  for(const fact of data.units?.USD||[]){
    if(fact.form!=="10-K"||fact.start||!Number.isFinite(fact.val))continue
    // Select annual period-end balances as first reported for that fiscal year.
    const lag=(Date.parse(fact.filed)-Date.parse(fact.end))/86400000
    if(lag<0||lag>180)continue
    if(!rows.has(fact.end)||fact.filed<rows.get(fact.end).filed)rows.set(fact.end,fact)
  }
  if(!rows.size)return null
  const title=data.entityName+" — "+data.label
  const $=load("<article></article>")
  for(const fact of [...rows.values()].sort((a,b)=>b.end.localeCompare(a.end))){
    const heading=data.label+" · FY"+fact.fy+" · "+fact.end
    const millions=new Intl.NumberFormat("en-US",{maximumFractionDigits:6}).format(fact.val/1000000)
    const text=data.entityName+" reported "+data.label+" of USD "+fact.val.toLocaleString("en-US")+" ("+millions+" million USD) as of "+fact.end+". Form 10-K filed "+fact.filed+", accession "+fact.accn+"."
    $("article").append($("<h2>").text(heading),$("<p>").text(text))
  }
  const date=[...rows.values()].map(f=>f.filed).sort().at(-1)
  return extract({id:page.url,title,date},$)
}

export async function findFilings(query,fetchPage,deadline){
  if(!/\b10.k\b|balance sheets?|annual report|financial position/i.test(query))return []
  const tags=concepts.filter(([pattern])=>pattern.test(query)).map(([,tag])=>tag)
  if(!tags.length)return []
  const entities=query.match(/\b[A-Z][A-Za-z.&-]*(?:\s+[A-Z][A-Za-z.&-]*)*/g)||[]
  const names=entities.map(s=>clean(s.replace(/^(?:From|Per|Use|According|What|In|On)\s+/i,""))).filter(s=>s.length>=2&&!/\b(balance|consolidated|statements?|financial|position|answer|use|from|per|fiscal|august|january|february|march|april|may|june|july|october|november|december|september|fy|form|annual|report|goodwill|deferred|tax|taxes|cash|inventory|inventories|assets?|liabilities?|property|plant|equipment)\b/i.test(s))
  const issuer=names[0]
  if(!issuer)return []
  const lookup=new URL("/LATEST/search-index",lookupOrigin)
  lookup.searchParams.set("keysTyped",issuer)
  const response=await fetchPage(lookup.href,deadline,lookupOrigin)
  const match=JSON.parse(response.body).hits?.hits?.find(hit=>{
    const name=clean((hit._source.entity||"").split("(")[0].split("/")[0])
    return name===issuer||name.startsWith(issuer+" ")
  })
  if(!match||!/^\d{1,10}$/.test(match._id))return []
  const id=match._id.padStart(10,"0")
  const year=query.match(/(?:FY\s*|fiscal (?:year )?)(20\d\d)/i)?.[1]||query.match(/\b(20\d\d)\b/)?.[1]
  const docs=await Promise.allSettled(tags.map(async tag=>filingDocument(await fetchPage(sec+"/api/xbrl/companyconcept/CIK"+id+"/us-gaap/"+tag+".json",deadline,sec))))
  return docs.flatMap(r=>r.status==="fulfilled"&&r.value&&(!year||r.value.slices.some(s=>s.title.includes(year)))?[r.value]:[])
}
