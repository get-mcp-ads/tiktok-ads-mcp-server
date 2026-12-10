import {createHash} from 'node:crypto';
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {collect,allTools,writeToolNames} from './catalogue';
import {tiktokWriteApi} from '../../src/platforms/tiktok/write-api';
import {TIKTOK_EXTENDED_WRITES} from '../../src/platforms/tiktok/extended-writes';
const config={accessToken:'secret-fixture',tiktokEnvironment:'sandbox',sandboxAdvertiserId:'123',allowedAccountIds:['123']};
const group={campaign_id:'200',adgroup_name:'Test group',promotion_type:'WEBSITE',optimization_goal:'CLICK',billing_event:'CPC',budget_mode:'BUDGET_MODE_DAY',budget:50,pacing:'PACING_MODE_SMOOTH',location_ids:['6252001'],schedule_type:'SCHEDULE_FROM_NOW',schedule_start_time:'2027-01-05T10:00:00-05:00'};
const creative={ad_name:'Business ad name',ad_format:'SINGLE_VIDEO',video_id:'video-file',display_name:'Test',identity_id:'identity-fixture',identity_type:'CUSTOMIZED_USER',landing_page_url:'https://example.com',image_ids:['cover-file']};
/** A synthetic MP3: MPEG-2 Layer III frames, 8 kbps, 16 kHz mono, 36 ms each. No music, no copyright. */
const mp3Bytes=(seconds:number)=>{const frames=Math.ceil(seconds/0.036),b=new Uint8Array(frames*36);for(let i=0;i<frames;i++)b.set([0xff,0xf3,0x18,0xc0],i*36);return b;};
const mp3=(seconds:number)=>Buffer.from(mp3Bytes(seconds)).toString('base64');
const smartCreative={adgroup_id:'300',media_info_list:[{media_info:{image_info:[{web_uri:'img-1'}]}},{media_info:{video_info:{video_id:'video-file'},image_info:[{web_uri:'cover-1'}]}}],title_list:[{title:'Discover our new tools'}],call_to_action_list:[{call_to_action:'LEARN_MORE'}],landing_page_urls:[{landing_page_url:'https://www.getmcpads.com'}],common_material:{ad_name:'Smart Creative',identity_id:'custom-1',identity_type:'CUSTOMIZED_USER'}};
const smartCreativeRecord={adgroup_id:'300',advertiser_id:'123',media_info_list:[{material_id:'600',material_operation_status:'DISABLE',media_info:{image_info:[{web_uri:'img-1'}]}},{material_id:'602',material_operation_status:'ENABLE',media_info:{video_info:{video_id:'video-file'},image_info:[{web_uri:'cover-1'}]}}],title_list:[{title:'Discover our new tools',material_id:'601',material_operation_status:'ENABLE'}]};
// Digests of test identifiers only (test@example.com, +33600000000), never real people.
const EMAIL=createHash('sha256').update('test@example.com').digest('hex'),PHONE=createHash('sha256').update('+33600000000').digest('hex');
const cases:[string,any][]=[
 ['tiktok_create_campaign_advanced',{configuration:{campaign_name:'Campaign',objective_type:'TRAFFIC',budget:100,budget_mode:'BUDGET_MODE_DAY'},currency:'USD'}],
 ['tiktok_update_campaign_configuration',{configuration:{campaign_id:'200',campaign_name:'Campaign'}}],
 ['tiktok_create_adgroup',{configuration:group,currency:'USD'}],
 ['tiktok_update_adgroup_configuration',{configuration:{adgroup_id:'300',age_groups:['AGE_25_34']}}],
 ['tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:[creative]}}],
 ['tiktok_update_ads',{configuration:{adgroup_id:'300',creatives:[{ad_id:'500',ad_name:'Renamed'}]}}],
 ['tiktok_create_smart_plus_campaign',{configuration:{campaign_name:'Smart',objective_type:'WEB_CONVERSIONS',sales_destination:'WEBSITE',budget:100,request_id:'1770000000000001'},currency:'USD'}],
 ['tiktok_update_smart_plus_campaign',{configuration:{campaign_id:'200',campaign_name:'Smart renamed'}}],
 ['tiktok_create_smart_plus_adgroup',{configuration:{...Object.fromEntries(Object.entries(group).filter(([k])=>!['location_ids','pacing'].includes(k))),targeting_spec:{location_ids:['6252001']},request_id:'1770000000000002'},currency:'USD'}],
 ['tiktok_update_smart_plus_adgroup',{configuration:{adgroup_id:'300',adgroup_name:'Smart group'}}],
 ['tiktok_create_smart_plus_ad',{configuration:{ad_name:'Smart ad',adgroup_id:'300',creative_list:[{creative_info:{ad_format:'SINGLE_VIDEO',video_info:{video_id:'video-file'}}}]}}],
 ['tiktok_update_smart_plus_ad',{configuration:{smart_plus_ad_id:'500',ad_name:'Smart renamed'}}],
 ...['tiktok_update_ad_status','tiktok_update_smart_plus_ad_status'].map(n=>[n,{entityId:'500',status:'DISABLE'}] as [string,any]),
 ['tiktok_update_smart_plus_campaign_status',{entityId:'200',status:'DISABLE'}],
 ['tiktok_update_smart_plus_adgroup_status',{entityId:'300',status:'DISABLE'}],
 ['tiktok_update_smart_plus_material_status',{smartPlusAdId:'500',materialIds:['600'],status:'DISABLE'}],
 ...['campaign','adgroup','ad'].map((n,i)=>[`tiktok_rename_${n}`,{entityId:['200','300','500'][i],name:'New business name'}] as [string,any]),
 ['tiktok_rename_advertiser',{name:'New ad account name'}],
 ...['image','video'].map(n=>[`tiktok_upload_ad_${n}`,{bytesBase64:'aGVsbG8=',fileName:`test.${n==='image'?'png':'mp4'}`}] as [string,any]),
 ['tiktok_create_custom_identity',{displayName:'GETMCPADS_TEST_IDENTITY'}],
 ['tiktok_create_cta_portfolio',{portfolioContent:[{asset_content:'Learn More',asset_ids:['700']}]}],
 ['tiktok_create_pixel',{pixelName:'getmcpads.com'}],
 ['tiktok_update_pixel_settings',{pixelId:'7001',expandedDataSharing:false}],
 ['tiktok_create_pixel_event',{pixelId:'7001',eventType:'ON_WEB_REGISTER'}],
 ['tiktok_upload_music',{bytesBase64:mp3(2.5),fileName:'Get MCP Ads jingle'}],
 ['tiktok_create_smart_creative_ads',{configuration:smartCreative}],
 ['tiktok_update_smart_creative_material_status',{adgroupId:'300',materialId:'600',status:'DISABLE'}],
 ['tiktok_upload_audience_file',{members:[{emailSha256:EMAIL,phoneSha256:PHONE}]}],
 ['tiktok_create_audience_from_file',{name:'ISO audience',filePaths:['f19fa450136c460f'],calculateType:'MULTIPLE_TYPES'}],
 ['tiktok_create_rule_audience',{name:'Site visitors',audienceType:'PIXEL',ruleSpec:{inclusion_rule_set:{operator:'OR',rules:[{event_source_ids:['7001'],retention_days:30,filter_set:{operator:'OR',filters:[{field:'EVENT',operator:'EQ',value:'PAGE BROWSE'}]}}]}}}],
 ...['campaign','adgroup','ad'].map((n,i)=>[`tiktok_delete_${n}`,{entityId:['200','300','500'][i]}] as [string,any]),
 ['tiktok_create_lookalike_audience',{name:'Lookalike',sourceAudienceId:'900',includeSource:false,mobileOs:'ALL',placements:['TikTok'],locationIds:['FR'],audienceSize:'BALANCED'}],
];
let requests:{url:URL,method:string,body:any,headers:any}[];let overrides:Record<string,any>;
const run=async(name:string,args:any,conf=config)=>{const r=await collect('tiktok_ads',conf).find(t=>t.name===name)!.handler({advertiserId:'123',...args}) as any;try{return {...JSON.parse(r.content[0].text),isError:r.isError};}catch{return {error:r.content[0].text,isError:r.isError};}};
beforeEach(()=>{requests=[];overrides={'GET:/open_api/v1.3/pixel/list/':{code:0,request_id:'fixture',data:{pixels:[{pixel_id:'7001',pixel_code:'CABC123',pixel_name:'getmcpads.com',enable_expanded_data_sharing:false}]}},'GET:/open_api/v1.3/ad/aco/get/':{code:0,data:{list:[smartCreativeRecord]}},
 'GET:/open_api/v1.3/dmp/custom_audience/get/':{code:0,request_id:'fixture',data:{list:[{audience_details:{audience_id:'900',name:'Customers',type:'Customer File Audience',is_creator:true,is_valid:true}}]}}};vi.stubGlobal('fetch',vi.fn(async(input:any,init:any={})=>{
 const url=new URL(String(input)),method=init.method||'GET',body=init.body instanceof FormData?init.body:init.body?JSON.parse(init.body):null;requests.push({url,method,body,headers:init.headers});
 const data=url.pathname.endsWith('/advertiser/info/')?{list:[{advertiser_id:'123',name:'Acme Company',currency:'USD',timezone:'Etc/GMT+5'}]}:method==='POST'?{campaign_id:'200',adgroup_id:'300',ad_ids:['500'],smart_plus_ad_id:'500'}:{list:[{advertiser_id:'123',campaign_id:'200',adgroup_id:'300',ad_id:'500',smart_plus_ad_id:'500',creative_list:[{ad_material_id:'600',material_operation_status:'DISABLE'}],operation_status:'DISABLE',budget_optimize_on:false,budget:50,schedule_start_time:'2027-01-05 15:00:00',schedule_end_time:'2027-02-05 15:00:00'}]};
 return new Response(JSON.stringify(overrides[method+':'+url.pathname]||{code:0,data,request_id:'fixture'}),{status:200});
}));});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it.each(cases)('%s previews without contacting any account',async(n,a)=>{const r=await run(n,a);expect(r.error).toBeUndefined();expect(r.applied).toBe(false);expect(r.environment).toBe('sandbox');expect(requests).toHaveLength(0);expect(JSON.stringify(r)).not.toContain('secret-fixture');});
it.each(cases)('%s scopes and performs one sandbox mutation',async(n,a)=>{const r=await run(n,{...a,confirm:true});expect(r.error).toBeUndefined();expect(r.applied).toBe(true);expect(requests.filter(x=>x.method==='POST')).toHaveLength(1);expect(requests.every(x=>x.url.hostname==='sandbox-ads.tiktok.com')).toBe(true);expect(requests[0].url.pathname).toContain('/advertiser/info/');});
it('classifies every added write correctly',()=>{expect(cases.map(([n])=>n).sort()).toEqual([...TIKTOK_EXTENDED_WRITES].sort());expect(TIKTOK_EXTENDED_WRITES.every(n=>writeToolNames('tiktok_ads').includes(n))).toBe(true);expect(allTools().find(x=>x.name==='tiktok_get_write_context')?.write).toBe(false);});
it('creates the approved dynamic CTA portfolio without mutating an ad or its delivery',async()=>{
 const portfolioContent=[{asset_content:'Learn More',asset_ids:['700','701']}];
 overrides['POST:/open_api/v1.3/creative/portfolio/create/']={code:0,data:{creative_portfolio_id:'702'}};
 expect(await run('tiktok_create_cta_portfolio',{portfolioContent,confirm:true})).toMatchObject({applied:true,result:{creative_portfolio_id:'702'}});
 expect(requests.filter(r=>r.method==='POST').map(r=>({path:r.url.pathname,body:r.body}))).toEqual([{path:'/open_api/v1.3/creative/portfolio/create/',body:{advertiser_id:'123',creative_portfolio_type:'CTA',portfolio_content:portfolioContent}}]);
});
it('creates and verifies a custom advertising identity without creating or activating an ad',async()=>{
 overrides['POST:/open_api/v1.3/identity/create/']={code:0,data:{identity_id:'identity-123'}};
 overrides['GET:/open_api/v1.3/identity/get/']={code:0,data:{identity_list:[{identity_id:'identity-123',display_name:'Test identity',identity_type:'CUSTOMIZED_USER'}]}};
 expect(await run('tiktok_create_custom_identity',{displayName:'Test identity',confirm:true})).toMatchObject({applied:true,result:{identity_id:'identity-123'},verification:{confirmed:true}});
 expect(requests.filter(r=>r.method==='POST').map(r=>({path:r.url.pathname,body:r.body}))).toEqual([{path:'/open_api/v1.3/identity/create/',body:{advertiser_id:'123',display_name:'Test identity'}}]);
});
it('reads a new custom identity again while identity/get has not listed it yet, without a second POST',async()=>{
 vi.useFakeTimers({toFake:['setTimeout']});
 overrides['POST:/open_api/v1.3/identity/create/']={code:0,data:{identity_id:'identity-123'}};
 let reads=0;
 Object.defineProperty(overrides,'GET:/open_api/v1.3/identity/get/',{enumerable:true,get:()=>++reads<2?{code:0,data:{identity_list:[]}}:{code:0,data:{identity_list:[{identity_id:'identity-123',display_name:'Test identity',identity_type:'CUSTOMIZED_USER'}]}}});
 const pending=run('tiktok_create_custom_identity',{displayName:'Test identity',confirm:true});
 await vi.advanceTimersByTimeAsync(2000);
 expect(await pending).toMatchObject({applied:true,result:{identity_id:'identity-123'},verification:{confirmed:true}});
 expect(reads).toBe(2);
 expect(requests.filter(r=>r.method==='POST')).toHaveLength(1);
});
it('recommends carousel music for verified images instead of the incompatible default creative library',async()=>{
 overrides['GET:/open_api/v1.3/file/image/ad/info/']={code:0,data:{list:[{image_id:'cover-a',is_carousel_usable:true,image_url:'https://example.com/a.png'},{image_id:'cover-b',is_carousel_usable:true,image_url:'https://example.com/b.png'}]}};
 overrides['GET:/open_api/v1.3/file/music/get/']={code:0,request_id:'music-request',data:{musics:[{music_id:'music-a',name:'Test track',duration:20}]}};
 const r=await run('tiktok_get_carousel_music',{imageIds:['cover-b','cover-a']});
 expect(r).toMatchObject({imageIds:['cover-b','cover-a'],musicScene:'CAROUSEL_ADS',musics:[{music_id:'music-a',name:'Test track',duration:20}]});
 expect(requests).toHaveLength(2);expect(requests.every(x=>x.method==='GET')).toBe(true);
 const params=requests[1].url.searchParams;expect(params.get('music_scene')).toBe('CAROUSEL_ADS');expect(params.get('search_type')).toBe('SEARCH_BY_RECOMMEND');expect(JSON.parse(params.get('filtering')!)).toEqual({image_urls:['https://example.com/b.png','https://example.com/a.png']});
 expect(allTools().find(x=>x.name==='tiktok_get_carousel_music')?.write).toBe(false);
});
it.each([[],[{image_id:'cover-a',is_carousel_usable:false,image_url:'https://example.com/a.png'}]].map(list=>({list})))('stops music selection if a selected image is absent or not carousel-usable',async({list})=>{
 overrides['GET:/open_api/v1.3/file/image/ad/info/']={code:0,data:{list}};
 const r=await run('tiktok_get_carousel_music',{imageIds:['cover-a','cover-b']});expect(r.error).toContain('carousel-usable');expect(requests).toHaveLength(1);
});
it('forces disabled creation on every regular creative',async()=>{await run('tiktok_create_ads',{...cases[4][1],confirm:true});expect(requests.find(x=>x.method==='POST')?.body.creatives[0].operation_status).toBe('DISABLE');});
it('uses smart_plus_ad_ids for native Smart+ filtering and status',async()=>{await run('tiktok_update_smart_plus_ad_status',{entityId:'500',status:'DISABLE',confirm:true});expect(requests.find(r=>r.method==='POST')?.body.smart_plus_ad_ids).toEqual(['500']);const get=requests.find(r=>r.url.pathname.endsWith('/smart_plus/ad/get/'))!;expect(JSON.parse(get.url.searchParams.get('filtering')!)).toEqual({smart_plus_ad_ids:['500'],primary_status:'STATUS_ALL'});});
// An ad group refuses a pixel named by its code ("not a valid integer string").
it('reads a pixel code as its pixel_id before creating a conversion ad group',async()=>{
 const r=await run('tiktok_create_adgroup',{...cases[2][1],configuration:{...group,optimization_goal:'CONVERT',billing_event:'OCPM',pixel_id:'CABC123',optimization_event:'SHOPPING'},confirm:true});
 expect(r.error).toBeUndefined();
 expect(requests.find(x=>x.url.pathname.endsWith('/pixel/list/'))!.url.searchParams.get('code')).toBe('CABC123');
 expect(requests.find(x=>x.method==='POST')!.body.pixel_id).toBe('7001');
});
it('refuses a pixel code the advertiser does not own, before any write',async()=>{
 const r=await run('tiktok_create_adgroup',{...cases[2][1],configuration:{...group,optimization_goal:'CONVERT',billing_event:'OCPM',pixel_id:'COTHER9',optimization_event:'SHOPPING'},confirm:true});
 expect(r.error).toContain('COTHER9');
 expect(requests.some(x=>x.method==='POST')).toBe(false);
});
it('converts offsets to native UTC while preserving major currency units',async()=>{const r=await run('tiktok_create_adgroup',cases[2][1]);expect(r.payload.schedule_start_time).toBe('2027-01-05 15:00:00');expect(r.payload.budget).toBe(50);});
it.each([
 {currency:undefined},{configuration:{...group,operation_status:'ENABLE'}},{configuration:{...group,advertiser_id:'999'}},
 {configuration:{...group,schedule_start_time:'2027-01-01T10:00:00'}},{configuration:{...group,schedule_start_time:'2027-02-30 10:00:00'}},
 {configuration:{...group,schedule_end_time:'2026-01-01 10:00:00'}},{configuration:{...group,schedule_start_time:'2027-02-30T10:00:00-05:00'}},{configuration:{...group,schedule_type:'SCHEDULE_START_END'}},
 {configuration:{...group,dayparting:'1'}},{configuration:{...group,billing_event:'CPM'}},
 {configuration:{...group,bid_type:'BID_TYPE_NO_BID',bid_price:10}},{configuration:{...group,location_ids:[]}},{configuration:{...group,unknown_field:'reject'}},
])('rejects incompatible or unsafe parameters without API calls',async patch=>{expect((await run('tiktok_create_adgroup',{...cases[2][1],confirm:true,...patch})).error).toBeTruthy();expect(requests).toHaveLength(0);});
it('never falls back to production for incorrect sandbox settings or scope',async()=>{expect(()=>tiktokWriteApi({...config,tiktokEnvironment:'typo'})).toThrow();expect((await run('tiktok_create_adgroup',{...cases[2][1],advertiserId:'999',confirm:true})).error).toContain('Sandbox');expect((await run('tiktok_create_adgroup',{...cases[2][1],confirm:true},{...config,sandboxAdvertiserId:''})).error).toContain('Sandbox');expect(requests).toHaveLength(0);});
it('rejects foreign parent objects before mutation',async()=>{overrides['GET:/open_api/v1.3/campaign/get/']={code:0,data:{list:[{campaign_id:'200',advertiser_id:'999'}]}};expect((await run('tiktok_create_adgroup',{...cases[2][1],confirm:true})).error).toContain('Cannot verify');expect(requests.every(r=>r.method==='GET')).toBe(true);});
it('rejects CBO/ad group budget conflicts',async()=>{overrides['GET:/open_api/v1.3/campaign/get/']={code:0,data:{list:[{campaign_id:'200',advertiser_id:'123',budget_optimize_on:true}]}};expect((await run('tiktok_create_adgroup',{...cases[2][1],confirm:true})).error).toContain('omit');expect(requests.every(r=>r.method==='GET')).toBe(true);});
it('checks real account currency',async()=>{expect((await run('tiktok_create_adgroup',{...cases[2][1],currency:'EUR',confirm:true})).error).toContain('USD');expect(requests.every(r=>r.method==='GET')).toBe(true);});
it('computes upload MD5 and sends multipart without echoing media',async()=>{const a={bytesBase64:'aGVsbG8=',fileName:'test.mp4'};expect(JSON.stringify(await run('tiktok_upload_ad_video',a))).not.toContain('aGVsbG8=');await run('tiktok_upload_ad_video',{...a,confirm:true});const post=requests.find(r=>r.method==='POST')!;expect(post.body).toBeInstanceOf(FormData);expect(post.body.get('video_signature')).toBe('5d41402abc4b2a76b9719d911017c592');expect(post.body.get('video_file')).toBeInstanceOf(Blob);expect(post.headers['content-type']).toBeUndefined();});
it('surfaces TikTok application errors despite HTTP 200 as conclusive refusals',async()=>{overrides['POST:/open_api/v1.3/campaign/create/']={code:40002,message:'Invalid objective'};expect(await run('tiktok_create_campaign_advanced',{...cases[0][1],confirm:true})).toMatchObject({isError:true,code:40002,applied:false,outcome:'rejected',retrySafe:false});});
it('keeps a TikTok server-side error code after a POST uncertain rather than rejected',async()=>{overrides['POST:/open_api/v1.3/campaign/create/']={code:51004,message:'Internal error'};const r=await run('tiktok_create_campaign_advanced',{...cases[0][1],confirm:true});expect(r).toMatchObject({isError:true,code:51004,outcome:'not_applied'});expect(r.applied).toBeUndefined();});
it('marks a TikTok write that failed before any POST as not applied and rejected',async()=>{overrides['GET:/open_api/v1.3/advertiser/info/']={code:0,data:{list:[{advertiser_id:'123',currency:'EUR'}]}};const r=await run('tiktok_create_campaign_advanced',{...cases[0][1],confirm:true});expect(r).toMatchObject({isError:true,applied:false,outcome:'rejected'});expect(requests.filter(x=>x.method==='POST')).toHaveLength(0);});
it('does not retry ambiguous POSTs',async()=>{const orig=fetch;vi.stubGlobal('fetch',vi.fn((u:any,i:any)=>i?.method==='POST'?Promise.reject(new Error('network')):orig(u,i)));expect(await run('tiktok_create_campaign_advanced',{...cases[0][1],confirm:true})).toMatchObject({outcome:'unknown',retrySafe:false});});
it('distinguishes acknowledged writes from persistently missing readback without replaying the write',async()=>{vi.useFakeTimers();overrides['GET:/open_api/v1.3/campaign/get/']={code:0,data:{list:[]}};const pending=run('tiktok_create_campaign_advanced',{...cases[0][1],confirm:true});await vi.runAllTimersAsync();const r=await pending;expect(r.applied).toBe(true);expect(r.verification.confirmed).toBe(false);expect(requests.filter(x=>x.method==='POST')).toHaveLength(1);expect(requests.filter(x=>x.url.pathname.endsWith('/campaign/get/'))).toHaveLength(4);});
it('waits for the exact newly-created object to become readable, using only GET retries',async()=>{
 vi.useFakeTimers();const original=fetch;let reads=0;
 vi.stubGlobal('fetch',vi.fn(async(u:any,i:any)=>{const response=await original(u,i);if(String(u).includes('/campaign/get/')&&++reads<3)return Response.json({code:0,data:{list:[]}});return response;}));
 const pending=run('tiktok_create_campaign_advanced',{...cases[0][1],confirm:true});await vi.runAllTimersAsync();
 expect(await pending).toMatchObject({applied:true,verification:{confirmed:true}});expect(reads).toBe(3);expect(requests.filter(x=>x.method==='POST')).toHaveLength(1);
});
it.each([{code:40001,message:'Permission denied'},{code:0,data:{list:[{campaign_id:'200',advertiser_id:'999',operation_status:'DISABLE'}]}}])('does not retry a permission failure or a mismatched owner during creation readback',async response=>{
 overrides['GET:/open_api/v1.3/campaign/get/']=response;
 expect(await run('tiktok_create_campaign_advanced',{...cases[0][1],confirm:true})).toMatchObject({applied:true,verification:{confirmed:false}});
 expect(requests.filter(x=>x.url.pathname.endsWith('/campaign/get/'))).toHaveLength(1);expect(requests.filter(x=>x.method==='POST')).toHaveLength(1);
});
it('checks actual ad group membership on ad updates',async()=>{overrides['GET:/open_api/v1.3/ad/get/']={code:0,data:{list:[{ad_id:'500',advertiser_id:'123',adgroup_id:'777'}]}};expect((await run('tiktok_update_ads',{...cases[5][1],confirm:true})).error).toContain('declared ad group');expect(requests.every(r=>r.method==='GET')).toBe(true);});

it.each(['tiktok_update_adgroup_configuration','tiktok_update_adgroup_budget'])('checks the existing parent budget on %s',async name=>{overrides['GET:/open_api/v1.3/campaign/get/']={code:0,data:{list:[{campaign_id:'200',advertiser_id:'123',budget_optimize_on:true}]}};const args=name==='tiktok_update_adgroup_budget'?{adGroupId:'300',budget:60}:{configuration:{adgroup_id:'300',budget:60},currency:'USD'};expect((await run(name,{...args,confirm:true})).error).toContain('Campaign budget');expect(requests.every(r=>r.method==='GET')).toBe(true);});
it('preserves uncertain outcomes on legacy mutations',async()=>{const orig=fetch;vi.stubGlobal('fetch',vi.fn((u:any,i:any)=>i?.method==='POST'?Promise.reject(new Error('network')):orig(u,i)));expect(await run('tiktok_update_campaign_budget',{campaignId:'200',budget:100,confirm:true})).toMatchObject({isError:true,outcome:'unknown',retrySafe:false});});

it('rejects a lifetime ad group under a daily-budget campaign',async()=>{overrides['GET:/open_api/v1.3/campaign/get/']={code:0,data:{list:[{campaign_id:'200',advertiser_id:'123',budget_mode:'BUDGET_MODE_DAY'}]}};expect((await run('tiktok_create_adgroup',{...cases[2][1],configuration:{...group,budget_mode:'BUDGET_MODE_TOTAL',schedule_type:'SCHEDULE_START_END',schedule_end_time:'2027-02-05T00:00:00Z'},confirm:true})).error).toContain('daily-budget');expect(requests.every(r=>r.method==='GET')).toBe(true);});

it.each([
 {ad_format:'SINGLE_IMAGE',image_ids:['image-1'],identity_type:'CUSTOM',identity_id:'700'},
 {ad_format:'CAROUSEL_ADS',image_ids:['image-1','image-2'],music_id:'music-1',identity_type:'CUSTOM',identity_id:'700'},
 {ad_format:'SINGLE_VIDEO',tiktok_item_id:'800',identity_type:'AUTH_CODE',identity_id:'700'},
 {ad_format:'SINGLE_VIDEO',tiktok_item_id:'800',identity_type:'BC_AUTH_TT',identity_id:'700',identity_authorized_bc_id:'900'},
])('preserves classic format and identity fields %j',async media=>{
 const expected={ad_name:'Exact Business Manager name',...media};
 const r=await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:[expected]}});
 expect(r.error).toBeUndefined();expect(r.payload.creatives[0]).toEqual({...expected,operation_status:'DISABLE'});expect(requests).toHaveLength(0);
 await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:[expected]},confirm:true});
 expect(requests.find(r=>r.method==='POST')?.body.creatives[0]).toEqual({...expected,operation_status:'DISABLE'});
});
it.each([
 {ad_format:'SINGLE_IMAGE',image_info:[{web_uri:'image-1'}]},
 {ad_format:'CAROUSEL_ADS',image_info:[{web_uri:'image-1'},{web_uri:'image-2'}]},
 {ad_format:'SINGLE_VIDEO',tiktok_item_id:'800',identity_type:'AUTH_CODE',identity_id:'700'},
 {ad_format:'SINGLE_VIDEO',video_info:{video_id:'video-1'},identity_type:'CUSTOM',identity_id:'700'},
])('preserves Smart+ media structure %j',async creative_info=>{
 const r=await run('tiktok_create_smart_plus_ad',{configuration:{ad_name:'Exact business name',adgroup_id:'300',creative_list:[{creative_info}]}});
 expect(r.error).toBeUndefined();expect(r.payload.operation_status).toBe('DISABLE');expect(r.payload.creative_list[0].creative_info).toEqual(creative_info);expect(requests).toHaveLength(0);
});
it('requires currency even when only a nested keyword bid changes',async()=>{
 const configuration={adgroup_id:'300',search_keywords:[{keyword:'analytics',keyword_bid:2,match_type:'BROAD_WORD'}]};
 expect((await run('tiktok_update_adgroup_configuration',{configuration,confirm:true})).error).toContain('currency');expect(requests).toHaveLength(0);
 const good=await run('tiktok_update_adgroup_configuration',{configuration,currency:'USD',confirm:true});expect(good.applied).toBe(true);expect(requests.find(r=>r.method==='POST')?.body.search_keywords[0].keyword_bid).toBe(2);
});
it('rejects negative keyword bids before all network calls',async()=>{expect((await run('tiktok_update_adgroup_configuration',{configuration:{adgroup_id:'300',search_keywords:[{keyword:'analytics',keyword_bid:-2}]},currency:'USD',confirm:true})).error).toContain('non-negative');expect(requests).toHaveLength(0);});
it('rejects non-native keyword match enums before network calls',async()=>{expect((await run('tiktok_update_adgroup_configuration',{configuration:{adgroup_id:'300',search_keywords:[{keyword:'analytics',match_type:'BROAD'}]},confirm:true})).error).toBeTruthy();expect(requests).toHaveLength(0);});
it.each(['BROAD_WORD','PHRASE_WORD','PRECISE_WORD'])('accepts the native keyword match %s',async match_type=>{const r=await run('tiktok_update_adgroup_configuration',{configuration:{adgroup_id:'300',search_keywords:[{keyword:'analytics',match_type}]}});expect(r.error).toBeUndefined();expect(r.payload.search_keywords[0].match_type).toBe(match_type);expect(requests).toHaveLength(0);});
it('never follows a provider recommendation to change the sandbox host',async()=>{overrides['POST:/open_api/v1.3/campaign/create/']={code:40010,message:'Please use business-api.tiktok.com with v1.3'};const r=await run('tiktok_create_campaign_advanced',{...cases[0][1],confirm:true});expect(r.code).toBe(40010);expect(requests.filter(x=>x.method==='POST')).toHaveLength(1);expect(requests.every(x=>x.url.hostname==='sandbox-ads.tiktok.com')).toBe(true);expect(vi.mocked(fetch).mock.calls.every(([,init])=>init?.redirect==='manual')).toBe(true);});
it('stops a redirect after one request and preserves an uncertain write outcome',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(new Response(null,{status:302,headers:{location:'https://business-api.tiktok.com/open_api/v1.3/campaign/create/'}}));
 await expect(tiktokWriteApi(config).call('campaign/create/','POST',{advertiser_id:'123'})).rejects.toMatchObject({outcome:'unknown'});
 expect(fetch).toHaveBeenCalledTimes(1);expect(vi.mocked(fetch).mock.calls[0][1]?.redirect).toBe('manual');
});
const smartWeb={campaign_name:'Smart+ exact name',objective_type:'WEB_CONVERSIONS',sales_destination:'WEBSITE',budget:100,request_id:'1770000000000001'};
it.each(['6ea500d4-1510-4eee-8192-767919c70935','9223372036854775808','-1','1.5'])('rejects invalid Smart+ campaign request_id %s without a native call',async request_id=>{const r=await run('tiktok_create_smart_plus_campaign',{configuration:{...smartWeb,request_id},currency:'USD',confirm:true});expect(r.error).toBeTruthy();expect(requests).toHaveLength(0);});
it('rejects UUID request IDs on Smart+ ad groups as well',async()=>{const args=cases.find(([n])=>n==='tiktok_create_smart_plus_adgroup')![1];expect((await run('tiktok_create_smart_plus_adgroup',{...args,configuration:{...args.configuration,request_id:'not-a-numeric-id'},confirm:true})).error).toBeTruthy();expect(requests).toHaveLength(0);});
it('shows the actual Smart+ CBO and dynamic daily defaults in the preview',async()=>{const r=await run('tiktok_create_smart_plus_campaign',{configuration:smartWeb,currency:'USD'});expect(r.error).toBeUndefined();expect(r.payload).toMatchObject({budget_optimize_on:true,budget_mode:'BUDGET_MODE_DYNAMIC_DAILY_BUDGET',budget:100,operation_status:'DISABLE',request_id:smartWeb.request_id});expect(requests).toHaveLength(0);});
it.each([
 [{...smartWeb,sales_destination:undefined},'sales_destination'],
 [{...smartWeb,objective_type:'APP_PROMOTION',app_promotion_type:undefined},'app_promotion_type'],
 [{...smartWeb,budget:undefined},'positive'],
 [{...smartWeb,budget_mode:'BUDGET_MODE_DAY'},'incompatible'],
 [{...smartWeb,budget_optimize_on:false,budget_mode:'BUDGET_MODE_DYNAMIC_DAILY_BUDGET'},'incompatible'],
 [{...smartWeb,is_search_campaign:true},'Search'],
])('rejects inconsistent Smart+ campaign settings %j',async(configuration,fragment)=>{expect((await run('tiktok_create_smart_plus_campaign',{configuration,currency:'USD',confirm:true})).error).toContain(fragment);expect(requests).toHaveLength(0);});
it('exposes upgraded Search independently of classic Traffic Search',async()=>{const configuration={...smartWeb,is_search_campaign:true,budget_optimize_on:false};const r=await run('tiktok_create_smart_plus_campaign',{configuration,currency:'USD'});expect(r.error).toBeUndefined();expect(r.payload).toMatchObject({is_search_campaign:true,budget_optimize_on:false,budget_mode:'BUDGET_MODE_INFINITE'});expect(requests).toHaveLength(0);});
it('rejects unsupported Traffic in Upgraded Smart+ without silently creating classic Traffic',async()=>{const r=await run('tiktok_create_smart_plus_campaign',{configuration:{...smartWeb,objective_type:'TRAFFIC'},currency:'USD',confirm:true});expect(r.error).toBeTruthy();expect(requests).toHaveLength(0);});
it('preserves a documented Smart+ request and never falls back to legacy after sandbox 404',async()=>{
 const args={configuration:smartWeb,currency:'USD',confirm:true};
 vi.mocked(fetch).mockImplementationOnce(async()=>new Response(JSON.stringify({code:0,data:{list:[{advertiser_id:'123',name:'Acme',currency:'USD'}]}}))).mockImplementationOnce(async()=>new Response('Not Found',{status:404}));
 const r=await run('tiktok_create_smart_plus_campaign',args);expect(r.outcome).toBe('not_applied');expect(r.error).toContain('404');
 const calls=vi.mocked(fetch).mock.calls;expect(calls).toHaveLength(2);expect(String(calls[1][0])).toContain('/smart_plus/campaign/create/');expect(JSON.parse(String(calls[1][1]?.body))).toMatchObject({request_id:smartWeb.request_id,sales_destination:'WEBSITE',operation_status:'DISABLE',budget_mode:'BUDGET_MODE_DYNAMIC_DAILY_BUDGET'});
});
it('updates only the requested Smart+ material and verifies its status',async()=>{
 const r=await run('tiktok_update_smart_plus_material_status',{smartPlusAdId:'500',materialIds:['600'],status:'DISABLE',confirm:true});
 expect(r).toMatchObject({applied:true,verification:{confirmed:true,checked:1,total:1,parentAdStatus:'DISABLE',materials:[{ad_material_id:'600',material_operation_status:'DISABLE'}]}});
 const writes=requests.filter(r=>r.method==='POST');expect(writes).toHaveLength(1);expect(writes[0].url.pathname).toBe('/open_api/v1.3/smart_plus/ad/material_status/update/');expect(writes[0].body).toEqual({advertiser_id:'123',smart_plus_ad_id:'500',ad_material_ids:['600'],operation_status:'DISABLE'});
});
it('rejects materials from a different Smart+ ad before writing',async()=>{
 const r=await run('tiktok_update_smart_plus_material_status',{smartPlusAdId:'500',materialIds:['999'],status:'DISABLE',confirm:true});
 expect(r.error).toContain('belong');expect(requests.every(r=>r.method==='GET')).toBe(true);
});
it.each([[],['600','600'],Array.from({length:21},(_,i)=>String(600+i)),['video-file']])('rejects invalid material selection %j without API calls',async materialIds=>{
 const r=await run('tiktok_update_smart_plus_material_status',{smartPlusAdId:'500',materialIds,status:'DISABLE',confirm:true});expect(r.error).toBeTruthy();expect(requests).toHaveLength(0);
});
it('does not claim a material status verified while readback is stale',async()=>{
 overrides['GET:/open_api/v1.3/smart_plus/ad/get/']={code:0,data:{list:[{advertiser_id:'123',smart_plus_ad_id:'500',operation_status:'DISABLE',creative_list:[{ad_material_id:'600',material_operation_status:'ENABLE'}]}]}};
 const r=await run('tiktok_update_smart_plus_material_status',{smartPlusAdId:'500',materialIds:['600'],status:'DISABLE',confirm:true});expect(r).toMatchObject({applied:true,verification:{confirmed:false}});expect(requests.filter(r=>r.method==='POST')).toHaveLength(1);
});
it('reads paused Smart+ parents with STATUS_ALL before an ad mutation',async()=>{
 const previous=fetch;vi.stubGlobal('fetch',vi.fn((input:any,init:any)=>{const url=new URL(String(input));if(url.pathname==='/open_api/v1.3/smart_plus/adgroup/get/'&&JSON.parse(url.searchParams.get('filtering')||'{}').primary_status!=='STATUS_ALL')return Promise.resolve(new Response(JSON.stringify({code:0,data:{list:[]}})));return previous(input,init);}));
 const args=cases.find(([n])=>n==='tiktok_create_smart_plus_ad')![1];expect(await run('tiktok_create_smart_plus_ad',{...args,confirm:true})).toMatchObject({applied:true});
});
it.each(['image','video'] as const)('exposes a stable %s media ID across native response envelopes without losing the receipt',async kind=>{
 const item={[`${kind}_id`]:'media-123'};
 for(const data of [item,[item],{list:[item]}]){
  overrides[`POST:/open_api/v1.3/file/${kind}/ad/upload/`]={code:0,data};
  const result=await run(`tiktok_upload_ad_${kind}`,{bytesBase64:'aGVsbG8=',fileName:kind==='image'?'test.png':'test.mp4',confirm:true});
  expect(result).toMatchObject({applied:true,media:{kind,id:'media-123'},result:data});
 }
});
it.each([[],[{video_id:'one'},{video_id:'two'}],[{video_id:123}],{}])('does not guess a media ID from an ambiguous or malformed native receipt %j',async data=>{
 overrides['POST:/open_api/v1.3/file/video/ad/upload/']={code:0,data};
 const result=await run('tiktok_upload_ad_video',{bytesBase64:'aGVsbG8=',fileName:'test.mp4',confirm:true});
 expect(result).toMatchObject({applied:true,media:{kind:'video',unresolved:true},result:data});
 expect(result.media.id).toBeUndefined();
 expect(requests.filter(r=>r.method==='POST')).toHaveLength(1);
});
it('replays the accepted Smart+ value/video payload shape through MCP handlers',async()=>{
 overrides['GET:/open_api/v1.3/advertiser/info/']={code:0,data:{list:[{advertiser_id:'123',currency:'EUR',timezone:'Etc/GMT-1'}]}};
 overrides['GET:/open_api/v1.3/smart_plus/campaign/get/']={code:0,data:{list:[{advertiser_id:'123',campaign_id:'200',operation_status:'DISABLE',budget:20,budget_optimize_on:true,budget_mode:'BUDGET_MODE_DYNAMIC_DAILY_BUDGET'}]}};
 const campaign={campaign_name:'FR_Value_TEST',objective_type:'WEB_CONVERSIONS',sales_destination:'WEBSITE',catalog_enabled:false,budget_optimize_on:true,budget_mode:'BUDGET_MODE_DYNAMIC_DAILY_BUDGET',budget:20,request_id:'1788813184506001'};
 const group={campaign_id:'200',adgroup_name:'FR_Value_Group_TEST',request_id:'1788813184506002',promotion_type:'WEBSITE',optimization_goal:'VALUE',optimization_event:'SHOPPING',pixel_id:'700',deep_bid_type:'VO_HIGHEST_VALUE',bid_type:'BID_TYPE_NO_BID',billing_event:'OCPM',schedule_type:'SCHEDULE_START_END',schedule_start_time:'2026-09-09T00:00:00+01:00',schedule_end_time:'2026-09-11T23:59:59+01:00',placement_type:'PLACEMENT_TYPE_NORMAL',placements:['PLACEMENT_TIKTOK'],targeting_optimization_mode:'MANUAL',targeting_spec:{location_ids:['3017382'],age_groups:['AGE_18_24','AGE_25_34','AGE_35_44','AGE_45_54','AGE_55_100'],gender:'GENDER_UNLIMITED',excluded_audience_ids:['701'],smart_audience_enabled:false,smart_interest_behavior_enabled:false},click_attribution_window:'SEVEN_DAYS',view_attribution_window:'ONE_DAY',attribution_event_count:'EVERY'};
 const ad={adgroup_id:'300',ad_name:'Exact business ad_TEST',creative_list:[{creative_info:{ad_format:'SINGLE_VIDEO',video_info:{video_id:'video-post-it'},image_info:[{web_uri:'cover-post-it'}],identity_type:'BC_AUTH_TT',identity_id:'identity-fixture',identity_authorized_bc_id:'702',aigc_disclosure_type:'SELF_DISCLOSURE'}}],ad_text_list:[{ad_text:'Autumn collection'}],landing_page_url_list:[{landing_page_url:'https://example.com/new'}],ad_configuration:{call_to_action_id:'703',dark_post_status:'ON',creative_auto_add_toggle:false,creative_auto_enhancement_strategy_list:[],product_info_enabled:'UNSET',utm_params:[{key:'utm_source',value:'tiktok'}]}};
 for(const [name,configuration] of [['tiktok_create_smart_plus_campaign',campaign],['tiktok_create_smart_plus_adgroup',group],['tiktok_create_smart_plus_ad',ad]] as const){expect(await run(name,{configuration,currency:'EUR',confirm:true})).toMatchObject({applied:true});}
 const writes=requests.filter(r=>r.method==='POST');expect(writes).toHaveLength(3);expect(writes.every(r=>r.body.operation_status==='DISABLE')).toBe(true);expect(writes[0].body.budget).toBe(20);expect(writes[1].body).toMatchObject({schedule_start_time:'2026-09-08 23:00:00',schedule_end_time:'2026-09-11 22:59:59',targeting_spec:{location_ids:['3017382']}});expect(writes[1].body.budget).toBeUndefined();expect(writes[2].body.creative_list).toEqual(ad.creative_list);expect(writes[2].body.ad_name).toBe(ad.ad_name);
});
it('supports music selection for one-card TikTok image ads',async()=>{
 overrides['GET:/open_api/v1.3/file/image/ad/info/']={code:0,data:{list:[{image_id:'cover-a',is_carousel_usable:true,image_url:'https://example.com/a.png'}]}};
 overrides['GET:/open_api/v1.3/file/music/get/']={code:0,data:{musics:[{music_id:'music-a'}]}};
 expect(await run('tiktok_get_carousel_music',{imageIds:['cover-a']})).toMatchObject({imageIds:['cover-a'],musics:[{music_id:'music-a'}]});
 expect(requests.every(r=>r.method==='GET')).toBe(true);
 const musicRequest=requests.find(r=>r.url.pathname.includes('/file/music/get/'));
 expect(JSON.parse(musicRequest!.url.searchParams.get('filtering')!)).toEqual({image_urls:['https://example.com/a.png','https://example.com/a.png']});
 const single=await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:[{...creative,ad_format:'CAROUSEL_ADS',video_id:undefined,image_ids:['cover-a'],music_id:'music-a'}]}});
 expect(single.payload.creatives[0]).toMatchObject({ad_format:'CAROUSEL_ADS',image_ids:['cover-a'],operation_status:'DISABLE'});
});

const posts=()=>requests.filter(r=>r.method==='POST');
it('uploads the advertiser’s own MP3 for image ads, signed, without echoing it, and reads it back among its music',async()=>{
 const bytes=mp3(3),signature=createHash('md5').update(mp3Bytes(3)).digest('hex');
 const preview=await run('tiktok_upload_music',{bytesBase64:bytes,fileName:'Get MCP Ads jingle'});
 expect(preview).toMatchObject({applied:false,payload:{music_scene:'CAROUSEL_ADS',upload_type:'UPLOAD_BY_FILE',music_signature:signature,file_name:'Get MCP Ads jingle'}});
 expect(JSON.stringify(preview)).not.toContain(bytes.slice(0,40));expect(requests).toHaveLength(0);
 overrides['POST:/open_api/v1.3/file/music/upload/']={code:0,data:{music_id:'7123',material_id:'7123',sources:['USER'],signature,file_name:'Get MCP Ads jingle'}};
 overrides['GET:/open_api/v1.3/file/music/get/']={code:0,data:{musics:[{music_id:'7123',sources:['USER'],signature,file_name:'Get MCP Ads jingle'}]}};
 const r=await run('tiktok_upload_music',{bytesBase64:bytes,fileName:'Get MCP Ads jingle',confirm:true});
 expect(r).toMatchObject({applied:true,media:{kind:'music',id:'7123'},verification:{confirmed:true,musicId:'7123',durationSeconds:3}});
 const [post]=posts();expect(post.url.pathname).toBe('/open_api/v1.3/file/music/upload/');expect(post.body).toBeInstanceOf(FormData);
 expect(post.body.get('music_signature')).toBe(signature);expect(post.body.get('music_scene')).toBe('CAROUSEL_ADS');expect(post.body.get('upload_type')).toBe('UPLOAD_BY_FILE');
 expect((post.body.get('music_file') as File).name).toBe('Get MCP Ads jingle.mp3');expect((post.body.get('music_file') as File).type).toBe('audio/mpeg');
 const read=requests.find(x=>x.url.pathname.endsWith('/file/music/get/'))!.url.searchParams;
 expect(read.get('search_type')).toBe('SEARCH_BY_MUSIC_ID');expect(JSON.parse(read.get('filtering')!)).toEqual({music_ids:['7123']});
});
it('finds an uploaded music among the advertiser’s own when TikTok does not list it by ID',async()=>{
 overrides['POST:/open_api/v1.3/file/music/upload/']={code:0,data:{music_id:'7123',sources:['USER']}};
 Object.defineProperty(overrides,'GET:/open_api/v1.3/file/music/get/',{enumerable:true,get:()=>{const last=requests.at(-1)!.url.searchParams.get('search_type');return {code:0,data:{musics:last==='SEARCH_BY_SOURCE'?[{music_id:'7123',sources:['USER']}]:[]}};}});
 expect(await run('tiktok_upload_music',{bytesBase64:mp3(2.5),fileName:'jingle.mp3',confirm:true})).toMatchObject({applied:true,verification:{confirmed:true}});
 expect(requests.filter(x=>x.url.pathname.endsWith('/file/music/get/')).map(x=>x.url.searchParams.get('search_type'))).toEqual(['SEARCH_BY_MUSIC_ID','SEARCH_BY_SOURCE']);
 expect((posts()[0].body.get('music_file') as File).name).toBe('jingle.mp3');
});
it.each([
 ['a file that is not an MP3','aGVsbG8gd29ybGQ=','MP3 only'],
 ['music shorter than 2 seconds',mp3(1),'at least 2 seconds'],
])('refuses %s before any TikTok call, conclusively',async(_label,bytesBase64,message)=>{
 const r=await run('tiktok_upload_music',{bytesBase64,fileName:'jingle',confirm:true});
 expect(r.error).toContain(message);expect(r).toMatchObject({applied:false,outcome:'rejected'});expect(requests).toHaveLength(0);
});
it('refuses a music file above 10 MB before any TikTok call',async()=>{
 const big=new Uint8Array(10_000_001);big.set(mp3Bytes(3));
 const r=await run('tiktok_upload_music',{bytesBase64:Buffer.from(big).toString('base64'),fileName:'long'});
 expect(r.error).toContain('10 MB');expect(requests).toHaveLength(0);
});
it('creates Smart Creative ads in a paused classic group, never ACO, and confirms its own record',async()=>{
 const preview=await run('tiktok_create_smart_creative_ads',{configuration:smartCreative});
 expect(preview.payload).toMatchObject({adgroup_id:'300',common_material:{is_smart_creative:true,identity_type:'CUSTOMIZED_USER'}});
 const r=await run('tiktok_create_smart_creative_ads',{configuration:smartCreative,confirm:true});
 expect(r).toMatchObject({applied:true,verification:{confirmed:true,missing:[],pausedAfterCreation:[],ads:[{ad_id:'500',operation_status:'DISABLE'}]}});
 expect(posts().map(x=>x.url.pathname)).toEqual(['/open_api/v1.3/ad/aco/create/']);
 expect(posts()[0].body.common_material.is_smart_creative).toBe(true);
 expect(JSON.parse(requests.find(x=>x.url.pathname.endsWith('/ad/get/'))!.url.searchParams.get('filtering')!)).toEqual({adgroup_ids:['300'],primary_status:'STATUS_ALL'});
});
it('pauses the Smart Creative ads TikTok makes active through their materials, keeping TikTok’s code when it cannot',async()=>{
 vi.useFakeTimers({toFake:['setTimeout']});
 // ad/status/update answers 40002 on these ads; pausing every material pauses them all.
 let disabled=new Set<string>();
 Object.defineProperty(overrides,'GET:/open_api/v1.3/ad/get/',{enumerable:true,get:()=>({code:0,data:{list:['501','502'].map(ad_id=>({ad_id,adgroup_id:'300',advertiser_id:'123',operation_status:disabled.size>=2?'DISABLE':'ENABLE'}))}})});
 overrides['POST:/open_api/v1.3/ad/aco/material_status/update/']={code:0,data:{}};
 const original=globalThis.fetch;vi.stubGlobal('fetch',vi.fn(async(u:any,i:any={})=>{const res=await original(u,i);if(String(u).includes('/material_status/update/'))disabled.add(JSON.parse(i.body).material_ids[0]);return res;}));
 const pausing=async()=>{const pending=run('tiktok_create_smart_creative_ads',{configuration:smartCreative,confirm:true});await vi.advanceTimersByTimeAsync(10000);return pending;};
 const r=await pausing();
 // Material 600 is already paused; the video 602 and the text 601 are paused, never the ads themselves.
 expect(r.verification).toMatchObject({confirmed:true,pausedAfterCreation:['501','502'],pausedMaterials:['602','601'],ads:[{ad_id:'501',operation_status:'DISABLE'},{ad_id:'502',operation_status:'DISABLE'}]});
 expect(posts().map(x=>x.url.pathname)).toEqual(['/open_api/v1.3/ad/aco/create/','/open_api/v1.3/ad/aco/material_status/update/','/open_api/v1.3/ad/aco/material_status/update/']);
 expect(posts()[1].body).toEqual({advertiser_id:'123',ad_group_id:'300',material_ids:['602'],material_status:'DISABLE'});
 disabled=new Set();requests.length=0;overrides['POST:/open_api/v1.3/ad/aco/material_status/update/']={code:40002,message:'We couldn’t load your campaign. Refresh and try again.',request_id:'pause-request'};
 const refused=await pausing();
 expect(refused).toMatchObject({applied:true,verification:{confirmed:false,pausedAfterCreation:[],pausedMaterials:[],pauseError:{code:40002,requestId:'pause-request',materialId:'602'}}});
 expect(refused.verification.message).toContain('TikTok 40002');expect(refused.verification.message).toContain('tiktok_update_smart_creative_material_status');expect(refused.verification.message).toContain('do not recreate');
 expect(posts()).toHaveLength(2);
});
it.each([
 ['an ACO group',{creative_material_mode:'DYNAMIC',operation_status:'DISABLE'},'no longer supports'],
 ['an active group',{operation_status:'ENABLE'},'paused ad group'],
])('refuses Smart Creative ads under %s before the POST',async(_label,group,message)=>{
 overrides['GET:/open_api/v1.3/adgroup/get/']={code:0,data:{list:[{adgroup_id:'300',campaign_id:'200',advertiser_id:'123',...group}]}};
 const r=await run('tiktok_create_smart_creative_ads',{configuration:smartCreative,confirm:true});
 expect(r.error).toContain(message);expect(r.outcome).toBe('rejected');expect(posts()).toHaveLength(0);
});
it('refuses Smart Creative ads in a campaign objective TikTok does not combine',async()=>{
 overrides['GET:/open_api/v1.3/campaign/get/']={code:0,data:{list:[{campaign_id:'200',advertiser_id:'123',objective_type:'REACH'}]}};
 expect((await run('tiktok_create_smart_creative_ads',{configuration:smartCreative,confirm:true})).error).toContain('not REACH');expect(posts()).toHaveLength(0);
});
it.each([
 ['duplicated visuals',{...smartCreative,media_info_list:[smartCreative.media_info_list[0],smartCreative.media_info_list[0]]},'duplicated'],
 ['uploaded visuals without a custom identity',{...smartCreative,common_material:{ad_name:'Smart Creative'}},'CUSTOMIZED_USER'],
 ['a video without its cover',{...smartCreative,media_info_list:[{media_info:{video_info:{video_id:'video-file'}}}]},'cover'],
 ['texts with emoji',{...smartCreative,title_list:[{title:'Discover our tools 🚀'}]},'emoji'],
 ['a Spark post without its identity',{...smartCreative,media_info_list:[{media_info:{tiktok_item_id:'7000000000000000001'}}]},'identity_id'],
])('refuses Smart Creative ads with %s locally',async(_label,configuration,message)=>{
 expect((await run('tiktok_create_smart_creative_ads',{configuration})).error).toContain(message);expect(requests).toHaveLength(0);
});
it('refuses ACO in a classic ad group: creative_material_mode DYNAMIC is gone from the API',async()=>{
 const r=await run('tiktok_create_adgroup',{configuration:{...group,creative_material_mode:'DYNAMIC'},currency:'USD'});
 expect(r.error).toContain('tiktok_create_smart_creative_ads');expect(requests).toHaveLength(0);
});
it('reads Smart Creative materials and the generated ads, and pauses one material of the group only',async()=>{
 const read=await run('tiktok_get_smart_creative_materials',{adgroupIds:['300']});
 expect(read.groups).toEqual([{adgroupId:'300',smartCreative:smartCreativeRecord,ads:[{ad_id:'500',operation_status:'DISABLE'}]}]);
 expect(requests.every(x=>x.method==='GET')).toBe(true);
 expect(allTools().find(x=>x.name==='tiktok_get_smart_creative_materials')?.write).toBe(false);
 requests.length=0;
 const foreign=await run('tiktok_update_smart_creative_material_status',{adgroupId:'300',materialId:'999',status:'DISABLE',confirm:true});
 expect(foreign.error).toContain('does not belong');expect(posts()).toHaveLength(0);
 expect(await run('tiktok_update_smart_creative_material_status',{adgroupId:'300',materialId:'600',status:'DISABLE',confirm:true})).toMatchObject({applied:true,verification:{confirmed:true}});
 expect(posts()[0].body).toEqual({advertiser_id:'123',ad_group_id:'300',material_ids:['600'],material_status:'DISABLE'});
});
it('reads TikTok’s refusal on a group without Smart Creative as no record, and says an active ad could not be paused',async()=>{
 vi.useFakeTimers({toFake:['setTimeout']});
 // /ad/aco/get/ on a CUSTOM group that has no Smart Creative ads.
 overrides['GET:/open_api/v1.3/ad/aco/get/']={code:40002,message:'This creative type isn’t supported with your ad group settings.'};
 const read=await run('tiktok_get_smart_creative_materials',{adgroupIds:['300']});
 expect(read.groups).toEqual([{adgroupId:'300',smartCreative:null,tiktok:'This creative type isn’t supported with your ad group settings.',ads:[{ad_id:'500',operation_status:'DISABLE'}]}]);
 expect((await run('tiktok_update_smart_creative_material_status',{adgroupId:'300',materialId:'600',status:'DISABLE',confirm:true})).error).toContain('does not belong');
 overrides['GET:/open_api/v1.3/ad/get/']={code:0,data:{list:[{ad_id:'501',adgroup_id:'300',advertiser_id:'123',operation_status:'ENABLE'}]}};
 requests.length=0;
 const pending=run('tiktok_create_smart_creative_ads',{configuration:smartCreative,confirm:true});
 await vi.advanceTimersByTimeAsync(10000);
 const r=await pending;
 // Without a listed material nothing can pause the active ad: said, never guessed, no ad pause attempted.
 expect(r).toMatchObject({applied:true,verification:{confirmed:false,missing:['img-1','video-file','Discover our new tools'],pausedAfterCreation:[],pauseError:{message:expect.stringContaining('did not list')}}});
 expect(posts().map(x=>x.url.pathname)).toEqual(['/open_api/v1.3/ad/aco/create/']);
});

// TikTok may put ad groups in search results; Smart+ groups could not turn it off before search_result_enabled.
it('turns the search results placement off on classic and Smart+ ad groups, at creation and in an update',async()=>{
 for(const name of ['tiktok_create_adgroup','tiktok_update_adgroup_configuration','tiktok_create_smart_plus_adgroup','tiktok_update_smart_plus_adgroup']){
  const args=cases.find(([n])=>n===name)![1];
  const r=await run(name,{...args,configuration:{...args.configuration,search_result_enabled:false}});
  expect(r.isError,name).toBeFalsy();
  expect(r.payload.search_result_enabled,name).toBe(false);
  expect(Object.keys((collect('tiktok_ads',config).find(t=>t.name===name)!.shape.configuration as any).shape),name).toContain('search_result_enabled');
 }
 expect((await run('tiktok_create_smart_plus_adgroup',{...cases.find(([n])=>n==='tiktok_create_smart_plus_adgroup')![1]})).payload).not.toHaveProperty('search_result_enabled');
});

it('sends MANUAL Smart+ targeting when ages or other criteria AUTOMATIC ignores are set without a mode',async()=>{
 const base=cases.find(([n])=>n==='tiktok_create_smart_plus_adgroup')![1].configuration;
 const aged=await run('tiktok_create_smart_plus_adgroup',{configuration:{...base,targeting_spec:{location_ids:['3017382'],age_groups:['AGE_25_34','AGE_35_44']}},currency:'USD'});
 expect(aged.payload).toMatchObject({targeting_optimization_mode:'MANUAL',targeting_spec:{age_groups:['AGE_25_34','AGE_35_44']}});
 // Locations alone, or an explicit choice, are left as they are.
 expect((await run('tiktok_create_smart_plus_adgroup',{configuration:base,currency:'USD'})).payload.targeting_optimization_mode).toBeUndefined();
 const automatic=await run('tiktok_create_smart_plus_adgroup',{configuration:{...base,targeting_optimization_mode:'AUTOMATIC',targeting_spec:{location_ids:['3017382'],spc_audience_age:'OVER_TWENTY_FIVE'}},currency:'USD'});
 expect(automatic.payload.targeting_optimization_mode).toBe('AUTOMATIC');
 expect((await run('tiktok_update_smart_plus_adgroup',{configuration:{adgroup_id:'300',targeting_spec:{gender:'GENDER_FEMALE'}}})).payload.targeting_optimization_mode).toBe('MANUAL');
});
it('uploads one customer file of digests, never echoes them and returns its file_path',async()=>{
 overrides['POST:/open_api/v1.3/dmp/custom_audience/file/upload/']={code:0,request_id:'upload',data:{file_path:'f19fa450136c460f'}};
 const args={members:[{emailSha256:EMAIL,phoneSha256:PHONE}]};
 const preview=await run('tiktok_upload_audience_file',args);
 expect(preview.payload).toMatchObject({calculate_type:'MULTIPLE_TYPES'});expect(JSON.stringify(preview)).not.toContain(EMAIL);expect(JSON.stringify(preview)).not.toContain(PHONE);
 const r=await run('tiktok_upload_audience_file',{...args,confirm:true});
 expect(r).toMatchObject({applied:true,result:{file_path:'f19fa450136c460f'},verification:{confirmed:true,filePath:'f19fa450136c460f',calculateType:'MULTIPLE_TYPES',members:1,emails:1,phones:1}});
 expect(JSON.stringify(r)).not.toContain(EMAIL);
 const post=requests.find(x=>x.method==='POST')!;expect(post.url.pathname).toBe('/open_api/v1.3/dmp/custom_audience/file/upload/');
 const file=post.body.get('file') as File;const text=await file.text();
 expect(text).toBe(`email_SHA256,phone_SHA256\n${EMAIL},${PHONE}\n`);expect(file.name).toMatch(/^audience-[a-f0-9]{12}\.csv$/);
 expect(post.body.get('calculate_type')).toBe('MULTIPLE_TYPES');expect(post.body.get('advertiser_id')).toBe('123');
 expect(post.body.get('file_signature')).toBe(createHash('md5').update(text).digest('hex'));
});
it('writes a single-column file for one identifier type and refuses mixed layouts or raw identifiers before any call',async()=>{
 expect((await run('tiktok_upload_audience_file',{members:[{emailSha256:EMAIL}]})).payload.calculate_type).toBe('EMAIL_SHA256');
 expect((await run('tiktok_upload_audience_file',{members:[{phoneSha256:PHONE}]})).payload.calculate_type).toBe('PHONE_SHA256');
 expect((await run('tiktok_upload_audience_file',{members:[{emailSha256:EMAIL},{phoneSha256:PHONE}],confirm:true})).error).toContain('same identifiers');
 for(const members of [[{emailSha256:'test@example.com'}],[{phoneSha256:PHONE.toUpperCase()}],[{}]])expect((await run('tiktok_upload_audience_file',{members,confirm:true})).error).toBeTruthy();
 expect(requests).toHaveLength(0);
});
it('creates an audience from uploaded files and reads it back by ID',async()=>{
 overrides['POST:/open_api/v1.3/dmp/custom_audience/create/']={code:0,data:{custom_audience_id:'901'}};
 overrides['GET:/open_api/v1.3/dmp/custom_audience/get/']={code:0,data:{list:[{audience_details:{audience_id:'901',name:'ISO audience',type:'Customer File Audience',is_creator:true,is_valid:false}}]}};
 const r=await run('tiktok_create_audience_from_file',{name:'ISO audience',filePaths:['f19fa450136c460f'],calculateType:'MULTIPLE_TYPES',retentionInDays:30,confirm:true});
 expect(r).toMatchObject({applied:true,verification:{confirmed:true,audienceId:'901',audience:{name:'ISO audience',is_valid:false}}});
 expect(requests.find(x=>x.method==='POST')?.body).toEqual({advertiser_id:'123',custom_audience_name:'ISO audience',file_paths:['f19fa450136c460f'],calculate_type:'MULTIPLE_TYPES',retention_in_days:30});
 expect(JSON.parse(requests.at(-1)!.url.searchParams.get('custom_audience_ids')!)).toEqual(['901']);
});
it('creates a pixel audience with its native rule, after checking the pixel belongs to the advertiser',async()=>{
 const args=cases.find(([n])=>n==='tiktok_create_rule_audience')![1];
 await run('tiktok_create_rule_audience',{...args,confirm:true});
 expect(requests.find(x=>x.method==='POST')?.body).toEqual({advertiser_id:'123',custom_audience_name:'Site visitors',audience_type:'PIXEL',rule_spec:args.ruleSpec});
 requests=[];
 const foreign={...args,ruleSpec:{inclusion_rule_set:{...args.ruleSpec.inclusion_rule_set,rules:[{...args.ruleSpec.inclusion_rule_set.rules[0],event_source_ids:['8888']}]}}};
 expect(await run('tiktok_create_rule_audience',{...foreign,confirm:true})).toMatchObject({applied:false,outcome:'rejected'});
 expect(requests.some(x=>x.method==='POST')).toBe(false);
});
it.each([
 [{audienceType:'LEAD_GENERATION'},'no event_source_ids'],
 [{audienceType:'APP',ruleSpec:{inclusion_rule_set:{operator:'OR',rules:[{retention_days:30,filter_set:{operator:'OR',filters:[{field:'EVENT',operator:'EQ',value:'INSTALL'}]}}]}}},'event_source_ids'],
 [{audienceType:'ENGAGEMENT_ORGANIC_VIDEO'},'identityId'],
 [{ruleSpec:{inclusion_rule_set:{operator:'OR',rules:[{event_source_ids:['7001'],retention_days:45,filter_set:{operator:'OR',filters:[{field:'EVENT',operator:'EQ',value:'PAGE BROWSE'}]}}]}}},''],
])('refuses a rule audience TikTok would refuse, before any call (%j)',async(patch,message)=>{
 const args=cases.find(([n])=>n==='tiktok_create_rule_audience')![1];
 expect((await run('tiktok_create_rule_audience',{...args,...patch,confirm:true})).error).toContain(message);expect(requests).toHaveLength(0);
});
it('creates a lookalike from an owned source and never from another lookalike',async()=>{
 const args=cases.find(([n])=>n==='tiktok_create_lookalike_audience')![1];
 await run('tiktok_create_lookalike_audience',{...args,confirm:true});
 expect(requests.find(x=>x.method==='POST')?.body).toEqual({advertiser_id:'123',custom_audience_name:'Lookalike',lookalike_spec:{source_audience_id:'900',include_source:false,mobile_os:'ALL',placements:['TikTok'],location_ids:['FR'],audience_size:'BALANCED'}});
 requests=[];
 overrides['GET:/open_api/v1.3/dmp/custom_audience/get/']={code:0,data:{list:[{audience_details:{audience_id:'900',name:'Seed',type:'Lookalike Audience'}}]}};
 expect((await run('tiktok_create_lookalike_audience',{...args,confirm:true})).error).toContain('lookalike');
 overrides['GET:/open_api/v1.3/dmp/custom_audience/get/']={code:0,data:{list:[]}};
 expect((await run('tiktok_create_lookalike_audience',{...args,confirm:true})).error).toContain('not available');
 expect(requests.some(x=>x.method==='POST')).toBe(false);
});
it('sends a classic campaign without budget_mode as BUDGET_MODE_INFINITE, the default its schema promises',async()=>{const r=await run('tiktok_create_campaign_advanced',{configuration:{campaign_name:'Campaign',objective_type:'TRAFFIC'},currency:'USD',confirm:true});expect(r.applied).toBe(true);expect(requests.find(x=>x.method==='POST')?.body.budget_mode).toBe('BUDGET_MODE_INFINITE');});
it('sends an ad group without bid settings as lowest cost',async()=>{const {bid_type:_b,bid_price:_bp,conversion_bid_price:_c,...bare}=group as Record<string,unknown>;const r=await run('tiktok_create_adgroup',{...cases[2][1],configuration:{...bare,optimization_goal:'CLICK',billing_event:'CPC'},confirm:true});expect(r.error).toBeUndefined();expect(requests.find(x=>x.method==='POST')?.body.bid_type).toBe('BID_TYPE_NO_BID');});
it('reads a zero bid without bid_type as lowest cost and drops it',async()=>{const {bid_type:_b,bid_price:_bp,conversion_bid_price:_c,...bare}=group as Record<string,unknown>;const r=await run('tiktok_create_adgroup',{...cases[2][1],configuration:{...bare,optimization_goal:'CLICK',billing_event:'CPC',bid_price:0},confirm:true});expect(r.error).toBeUndefined();const b=requests.find(x=>x.method==='POST')?.body;expect(b.bid_type).toBe('BID_TYPE_NO_BID');expect(b).not.toHaveProperty('bid_price');});
it('refuses a classic ad without identity before calling TikTok, and says how to list identities',async()=>{const {identity_id:_i,...bare}=creative as Record<string,unknown>;const r=await run('tiktok_create_ads',{...cases[4][1],configuration:{adgroup_id:'300',creatives:[bare]},confirm:true});expect(JSON.stringify(r)).toContain('tiktok_list_identities');expect(requests.filter(x=>x.method==='POST')).toHaveLength(0);});
it('uses the video cover TikTok gives when a classic video ad has no image',async()=>{overrides['GET:/open_api/v1.3/file/video/ad/info/']={code:0,data:{list:[{video_id:'video-file',video_cover_url:'https://p16-sign.tiktokcdn-eu.com/cover.jpg'}]}};overrides['POST:/open_api/v1.3/file/image/ad/upload/']={code:0,data:{image_id:'cover-from-video'}};const {image_ids:_c,...bare}=creative as Record<string,unknown>;const r=await run('tiktok_create_ads',{...cases[4][1],configuration:{adgroup_id:'300',creatives:[bare]},confirm:true});expect(r.error).toBeUndefined();const posts=requests.filter(x=>x.method==='POST');expect(posts[0].body).toMatchObject({upload_type:'UPLOAD_BY_URL',image_url:'https://p16-sign.tiktokcdn-eu.com/cover.jpg'});expect(posts.at(-1)!.body.creatives[0].image_ids).toEqual(['cover-from-video']);});
it('accepts the http:// cover TikTok gives for a library video',async()=>{overrides['GET:/open_api/v1.3/file/video/ad/info/']={code:0,data:{list:[{video_id:'video-file',video_cover_url:'http://p16-common-sign.tiktokcdn.com/cover.image'}]}};overrides['POST:/open_api/v1.3/file/image/ad/upload/']={code:0,data:{image_id:'cover-http'}};const {image_ids:_c,...bare}=creative as Record<string,unknown>;const r=await run('tiktok_create_ads',{...cases[4][1],configuration:{adgroup_id:'300',creatives:[bare]},confirm:true});expect(r.error).toBeUndefined();expect(requests.filter(x=>x.method==='POST').at(-1)!.body.creatives[0].image_ids).toEqual(['cover-http']);});
it('confirms a TikTok deletion that the readback shows only in secondary_status',async()=>{overrides['GET:/open_api/v1.3/campaign/get/']={code:0,data:{list:[{advertiser_id:'123',campaign_id:'200',operation_status:'DISABLE',secondary_status:'CAMPAIGN_STATUS_DISABLE'}]}};const first=await run('tiktok_delete_campaign',{entityId:'200',confirm:true});expect(first.error).toBeUndefined();overrides['GET:/open_api/v1.3/campaign/get/']={code:0,data:{list:[{advertiser_id:'123',campaign_id:'200',operation_status:'DISABLE',secondary_status:'CAMPAIGN_STATUS_DELETE'}]}};const again=await run('tiktok_delete_campaign',{entityId:'200',confirm:true});expect(String(again.error)).toContain('already deleted');});
it('verifies a TikTok deletion from secondary_status',async()=>{let posted=false;vi.stubGlobal('fetch',vi.fn(async(input:any,init:any={})=>{const url=new URL(String(input)),method=init.method||'GET';if(method==='POST')posted=true;const data=url.pathname.endsWith('/advertiser/info/')?{list:[{advertiser_id:'123',currency:'USD'}]}:method==='POST'?{adgroup_ids:['300'],status:'DELETE'}:{list:[{advertiser_id:'123',adgroup_id:'300',operation_status:'DISABLE',secondary_status:posted?'ADGROUP_STATUS_DELETE':'ADGROUP_STATUS_DISABLE'}]};return new Response(JSON.stringify({code:0,data,request_id:'fixture'}),{status:200});}));const r=await run('tiktok_delete_adgroup',{entityId:'300',confirm:true});expect(r.verification).toMatchObject({confirmed:true,secondary_status:'ADGROUP_STATUS_DELETE'});});
it('keeps a custom bid when the ad group gives one',async()=>{const r=await run('tiktok_create_adgroup',{...cases[2][1],configuration:{...group,optimization_goal:'CLICK',billing_event:'CPC',bid_type:'BID_TYPE_CUSTOM',bid_price:0.5},confirm:true});expect(r.error).toBeUndefined();const b=requests.find(x=>x.method==='POST')?.body;expect(b.bid_type).toBe('BID_TYPE_CUSTOM');expect(b.bid_price).toBe(0.5);});
it('sends a website ad group without promotion_type as WEBSITE',async()=>{const {promotion_type:_p,...bare}=group as Record<string,unknown>;const r=await run('tiktok_create_adgroup',{...cases[2][1],configuration:{...bare,optimization_goal:'CLICK',billing_event:'CPC'},confirm:true});expect(r.error).toBeUndefined();expect(requests.find(x=>x.method==='POST')?.body.promotion_type).toBe('WEBSITE');});
describe('classic manual flow retired for Smart+ objectives on 2027-01-01',()=>{
 const after=()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2027-01-02T09:00:00Z'));};
 const parent=(objective:string,extra:Record<string,unknown>={})=>{overrides['GET:/open_api/v1.3/campaign/get/']={code:0,data:{list:[{advertiser_id:'123',campaign_id:'200',objective_type:objective,operation_status:'DISABLE',budget_optimize_on:false,...extra}]}};};
 const conversions={campaign_name:'Sales',objective_type:'WEB_CONVERSIONS',budget:100,budget_mode:'BUDGET_MODE_DAY'};
 it.each(['WEB_CONVERSIONS','PRODUCT_SALES','APP_PROMOTION','LEAD_GENERATION'])('refuses a classic %s campaign before any call',async objective=>{
  after();
  const r=await run('tiktok_create_campaign_advanced',{configuration:{...conversions,objective_type:objective},currency:'USD',confirm:true});
  expect(r.error).toContain('tiktok_create_smart_plus_campaign');expect(requests).toHaveLength(0);
 });
 it('keeps classic Search, other objectives, and every objective before the date',async()=>{
  after();
  expect((await run('tiktok_create_campaign_advanced',{configuration:{...conversions,is_search_campaign:true},currency:'USD'})).error).toBeUndefined();
  expect((await run('tiktok_create_campaign_advanced',{configuration:{...conversions,objective_type:'TRAFFIC'},currency:'USD'})).error).toBeUndefined();
  vi.setSystemTime(new Date('2026-12-31T23:59:59Z'));
  expect((await run('tiktok_create_campaign_advanced',{configuration:conversions,currency:'USD'})).error).toBeUndefined();
 });
 it('refuses the simple campaign tool for these objectives',async()=>{
  after();
  const r=await run('tiktok_create_campaign',{name:'Sales',objective:'LEAD_GENERATION',budget:50});
  expect(r.isError).toBe(true);expect(JSON.stringify(r)).toContain('Smart+');
  expect((await run('tiktok_create_campaign',{name:'Reach',objective:'REACH',budget:50})).isError).toBeFalsy();
 });
 it('refuses a classic ad group and ads under an existing classic conversions campaign, without writing',async()=>{
  after();parent('WEB_CONVERSIONS');
  const g=await run('tiktok_create_adgroup',{configuration:group,currency:'USD',confirm:true});
  expect(g.error).toContain('Campaign 200');
  const a=await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:[creative]},confirm:true});
  expect(a.error).toContain('Campaign 200');
  expect(requests.filter(x=>x.method==='POST')).toHaveLength(0);
 });
 it('creates under a classic Search or traffic campaign after the date',async()=>{
  after();parent('WEB_CONVERSIONS',{is_search_campaign:true});
  expect((await run('tiktok_create_adgroup',{configuration:group,currency:'USD',confirm:true})).applied).toBe(true);
  parent('TRAFFIC');
  expect((await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:[creative]},confirm:true})).applied).toBe(true);
 });
 it('makes no extra read for classic ads before the date',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
  await run('tiktok_create_ads',{configuration:{adgroup_id:'300',creatives:[creative]},confirm:true});
  expect(requests.filter(x=>x.url.pathname.endsWith('/campaign/get/'))).toHaveLength(0);
 });
});
