import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {z} from 'zod';
import {collect} from './catalogue';
import {tiktokWriteApi} from '../../src/platforms/tiktok/write-api';
// TikTok's caps per call and per ad, the readback of every created ad, and its rate limit (40100) as a wait.
const config={accessToken:'secret-fixture',tiktokEnvironment:'sandbox',sandboxAdvertiserId:'123',allowedAccountIds:['123']};
const creative=(i:number)=>({ad_name:`Ad ${i}`,ad_format:'SINGLE_VIDEO',video_id:'video-file',image_ids:['cover-1'],identity_type:'CUSTOMIZED_USER',identity_id:'id-1',ad_text:'Text',landing_page_url:'https://example.com'});
const creatives=(n:number)=>Array.from({length:n},(_,i)=>creative(i+1));
const adIds=(n:number)=>Array.from({length:n},(_,i)=>String(9000+i));
let requests:{url:URL,method:string,body:any}[];let post:()=>Response;let read:(ids:string[])=>Record<string,unknown>[];
const tool=(name:string)=>collect('tiktok_ads',config).find(t=>t.name===name)!;
const run=async(name:string,args:any)=>{const r=await tool(name).handler({advertiserId:'123',...args}) as any;return {...JSON.parse(r.content[0].text),isError:r.isError};};
beforeEach(()=>{requests=[];post=()=>Response.json({code:0,request_id:'fixture',data:{ad_ids:['500']}});read=ids=>ids.map(ad_id=>({advertiser_id:'123',ad_id,adgroup_id:'300',operation_status:'DISABLE'}));
 vi.stubGlobal('fetch',vi.fn(async(input:any,init:any={})=>{
  const url=new URL(String(input)),method=init.method||'GET',body=init.body?JSON.parse(init.body):null;requests.push({url,method,body});
  if(url.pathname.endsWith('/advertiser/info/'))return Response.json({code:0,data:{list:[{advertiser_id:'123',currency:'USD'}]}});
  if(method==='POST')return post();
  const filtering=JSON.parse(url.searchParams.get('filtering')||'{}');
  if(url.pathname.endsWith('/ad/get/'))return Response.json({code:0,data:{list:read(filtering.ad_ids??[])}});
  return Response.json({code:0,data:{list:[{advertiser_id:'123',campaign_id:'200',adgroup_id:'300',operation_status:'DISABLE'}]}});
 }));});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

it('refuses 21 creatives in one ad creation, before any call',async()=>{
 const r=await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:creatives(21)},confirm:true});
 expect(r).toMatchObject({isError:true,applied:false,outcome:'rejected'});expect(r.error).toContain('at most 20 ads per call');
 expect(requests).toHaveLength(0);
 expect(()=>z.object(tool('tiktok_create_ads').shape).parse({advertiserId:'123',configuration:{adgroup_id:'300',creatives:creatives(20)}})).not.toThrow();
});
it('caps an upgraded Smart+ ad at 50 creatives and 5 ad texts, on creation and update',()=>{
 const list=(n:number)=>Array.from({length:n},()=>({creative_info:{ad_format:'SINGLE_VIDEO',video_info:{video_id:'video-file'}}}));
 const texts=(n:number)=>Array.from({length:n},(_,i)=>({ad_text:`Text ${i}`}));
 const parse=(name:string,configuration:any)=>()=>z.object(tool(name).shape).parse({advertiserId:'123',configuration});
 expect(parse('tiktok_create_smart_plus_ad',{ad_name:'Smart ad',adgroup_id:'300',creative_list:list(50),ad_text_list:texts(5)})).not.toThrow();
 expect(parse('tiktok_create_smart_plus_ad',{ad_name:'Smart ad',adgroup_id:'300',creative_list:list(51),ad_text_list:texts(1)})).toThrow(/at most 50 creatives/);
 expect(parse('tiktok_create_smart_plus_ad',{ad_name:'Smart ad',adgroup_id:'300',creative_list:list(1),ad_text_list:texts(6)})).toThrow(/at most 5 ad texts/);
 expect(parse('tiktok_update_smart_plus_ad',{smart_plus_ad_id:'500',creative_list:list(51)})).toThrow(/at most 50 creatives/);
 expect(parse('tiktok_update_ads',{adgroup_id:'300',creatives:Array.from({length:25},(_,i)=>({ad_id:String(9000+i),ad_name:`Ad ${i}`}))})).not.toThrow();
});
it('confirms 11 created ads by reading every one back in one GET',async()=>{
 post=()=>Response.json({code:0,request_id:'fixture',data:{ad_ids:adIds(11)}});
 const r=await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:creatives(11)},confirm:true});
 expect(r).toMatchObject({applied:true,verification:{confirmed:true,checked:11,total:11}});expect(r.verification.missing).toBeUndefined();
 const reads=requests.filter(x=>x.url.pathname.endsWith('/ad/get/')&&!x.url.pathname.includes('smart_plus'));
 expect(reads).toHaveLength(1);expect(JSON.parse(reads[0].url.searchParams.get('filtering')!)).toEqual({ad_ids:adIds(11),primary_status:'STATUS_ALL'});
 expect(requests.filter(x=>x.method==='POST')).toHaveLength(1);
});
it('reads 150 IDs in chunks of 100, the ad/get filtering cap',async()=>{
 const rows=await tiktokWriteApi(config).entities('123','ad',adIds(150));
 expect(rows.every(Boolean)).toBe(true);
 expect(requests.map(x=>JSON.parse(x.url.searchParams.get('filtering')!).ad_ids.length)).toEqual([100,50]);
});
it('leaves the write unconfirmed when one of 11 created ads never reads back, retrying only that GET',async()=>{
 vi.useFakeTimers();
 post=()=>Response.json({code:0,request_id:'fixture',data:{ad_ids:adIds(11)}});read=ids=>ids.filter(id=>id!=='9010').map(ad_id=>({advertiser_id:'123',ad_id,operation_status:'DISABLE'}));
 const pending=run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:creatives(11)},confirm:true});await vi.runAllTimersAsync();const r=await pending;
 expect(r).toMatchObject({applied:true,verification:{confirmed:false,checked:10,total:11,missing:['9010']}});
 expect(requests.filter(x=>x.url.pathname.endsWith('/ad/get/')).map(x=>JSON.parse(x.url.searchParams.get('filtering')!).ad_ids.length)).toEqual([11,1,1,1]);
 expect(requests.filter(x=>x.method==='POST')).toHaveLength(1);
});
it('leaves the write unconfirmed when TikTok returns fewer ad IDs than creatives',async()=>{
 post=()=>Response.json({code:0,request_id:'fixture',data:{ad_ids:adIds(10)}});
 const r=await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:creatives(11)},confirm:true});
 expect(r).toMatchObject({applied:true,verification:{confirmed:false,checked:10,total:10}});expect(r.verification.message).toContain('10 ad IDs for 11 creatives');
});
it('turns TikTok 40100 into a five-minute wait, nothing applied',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-30T16:50:00.000Z'));
 post=()=>Response.json({code:40100,message:'Too many requests',request_id:'rate-1'});
 const r=await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:creatives(2)},confirm:true});
 expect(r).toMatchObject({isError:true,applied:false,outcome:'rate_limited',retryAt:'2026-10-30T16:55:00.000Z',retrySafe:true,code:40100,requestId:'rate-1'});
 expect(requests.filter(x=>x.method==='POST')).toHaveLength(1);
});
it('turns TikTok 51021, another write holding the entity, into a short wait, and keeps a server error uncertain',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-18T16:26:04.000Z'));
 post=()=>Response.json({code:51021,message:'Too many concurrent requests of updating entities, please try again later.',request_id:'lock-1'});
 const r=await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:creatives(1)},confirm:true});
 expect(r).toMatchObject({isError:true,applied:false,outcome:'rate_limited',retryAt:'2026-11-18T16:26:14.000Z',code:51021});
 post=()=>Response.json({code:51021,message:'Too many concurrent requests'},{status:503});
 expect((await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:creatives(1)},confirm:true})).outcome).toBe('unknown');
});
it('never makes a wait of an uncertain or different refusal',async()=>{
 const args={configuration:{adgroup_id:'300',creatives:creatives(2)},confirm:true};
 post=()=>Response.json({code:40100,message:'Too many requests'},{status:503});
 let r=await run('tiktok_create_ads',args);expect(r.outcome).toBe('unknown');expect(r.applied).toBeUndefined();
 post=()=>{throw new Error('network');};
 r=await run('tiktok_create_ads',args);expect(r.outcome).toBe('unknown');
 post=()=>Response.json({code:40002,message:'Invalid parameter'});
 r=await run('tiktok_create_ads',args);expect(r).toMatchObject({applied:false,outcome:'rejected',retrySafe:false});
});
it('makes the simple status tools wait out 40100 too',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-31T08:00:00.000Z'));
 post=()=>Response.json({code:40100,message:'Too many requests',request_id:'rate-2'});
 const r=await run('tiktok_update_campaign_status',{campaignId:'200',status:'ENABLE',confirm:true});
 expect(r).toMatchObject({isError:true,applied:false,outcome:'rate_limited',retryAt:'2026-10-31T08:05:00.000Z'});
 post=()=>Response.json({code:40100,message:'Too many requests'},{status:503});
 expect((await run('tiktok_update_campaign_status',{campaignId:'200',status:'ENABLE',confirm:true})).outcome).toBe('unknown');
});
