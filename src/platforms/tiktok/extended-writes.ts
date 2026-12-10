/** Copyright 2026 getmcpads. SPDX-License-Identifier: Apache-2.0 */
import {createHash} from "node:crypto";
import {z} from 'zod';
import type {ToolShape} from '../../tool-quality.js';
import specs from './generated/tiktok-write-specs.json';
import {tiktokWriteApi} from './write-api.js';
import {mp3Info,MP3_MAX_BYTES,MP3_MIN_SECONDS} from '../../core/mp3.js';
import {hashedMembers,memberCounts,toDigests} from './audience-members.js';
import {assertLegacyFlowOpen,legacyCutoffPassed} from './legacy-flow.js';
type Row=Record<string,any>;
type Collector={tool:(name:string,description:string,shape:ToolShape,handler:(args:Row)=>Promise<unknown>)=>void};
const id=z.string().regex(/^\d+$/).describe('Exact TikTok numeric ID as a string, never a rounded JavaScript number.');
const json=z.record(z.string(), z.unknown());
const bidKeys=['bid_price','conversion_bid_price','deep_cpa_bid','roas_bid'];
const moneyKeys=new Set(['budget','min_budget','bid_price','conversion_bid_price','deep_cpa_bid','deep_cpabid','keyword_bid']);
const controlled=new Set(['advertiser_id','operation_status','access_token','Access-Token','__proto__','constructor','prototype']);
const models=specs.models as Record<string,Record<string,{type:string,array:boolean,required:boolean,description?:string}>>;
const summaries:Record<string,string>={
 campaign_name:'Exact campaign business name.',adgroup_name:'Exact ad group business name.',ad_name:'Exact ad business name, independent of the uploaded filename.',
 campaign_id:'Existing parent campaign ID in this advertiser.',adgroup_id:'Existing ad group ID in this advertiser.',ad_id:'Existing ad ID in this advertiser and ad group.',
 objective_type:'Native campaign objective. Eligibility depends on the advertiser, campaign family and destination.',
 keyword_bid:'Keyword bid in account currency; requires the actual currency outside configuration, including on nested keyword-only updates.',
 budget:'Amount in the advertiser currency. Do not multiply by 100. Supply currency outside configuration.',budget_mode:'Native budget mode; campaign and ad group budget models must be compatible.',
 optimization_goal:'Native optimization goal, e.g. CLICK, CONVERT, REACH or ENGAGED_VIEW. Must match the campaign objective and billing_event.',
 billing_event:'Native billing event, e.g. CPC for CLICK, OCPM for CONVERT, CPM for REACH, CPV for ENGAGED_VIEW.',
 location_ids:'TikTok location IDs (France is 3017382), never ISO country codes. Find a region, city or postal code with tiktok_search_locations; never read the whole location catalogue.',
 schedule_start_time:'Delivery start: ISO 8601 with offset, or native YYYY-MM-DD HH:MM:SS explicitly in UTC. Converted to UTC for TikTok.',
 schedule_end_time:'Delivery end: ISO 8601 with offset or native UTC; must follow start.',schedule_type:'SCHEDULE_START_END requires both dates. SCHEDULE_FROM_NOW requires a start.',
 targeting_spec:'Complete Smart+ targeting specification. Existing targeting must be read before edits; arrays replace supplied fields.',
 dayparting:'Exactly 336 binary digits describing half-hour slots across a week, in the advertiser timezone.',
 identity_type:'TikTok identity type. Spark Ads require an authorized TikTok identity/post; CUSTOM eligibility varies.',
 identity_id:'Authorized identity ID accessible to this advertiser.',tiktok_item_id:'Authorized TikTok post ID for Spark Ads. A media-library video ID cannot substitute for it.',
 image_ids:'Uploaded TikTok image IDs, not URLs.',video_id:'Uploaded TikTok video ID, not a preview URL.',
 music_id:'For CAROUSEL_ADS: a recommendation of tiktok_get_carousel_music for these images, a CAROUSEL_ADS library track, or tiktok_upload_music. CREATIVE_ASSET music is refused.',
 request_id:'Caller-generated unique request identifier. Preserve it when reconciling an uncertain outcome; do not blindly retry.',
};
// TikTok's own caps from its Business API documentation; every other array keeps the generic bound of 100.
// Checked on the configuration, never written into its schema, so the published inputSchema is unchanged.
const smartCreatives='An upgraded Smart+ ad holds at most 50 creatives in creative_list. Keep 50 or fewer and put the others in another Smart+ ad of the ad group (at most 30 ads per Smart+ ad group).';
const smartTexts='An upgraded Smart+ ad holds at most 5 ad texts in ad_text_list. Keep 5 or fewer and put the others in another Smart+ ad.';
const smartCaps:Record<string,[number,string]>={creative_list:[50,smartCreatives],ad_text_list:[5,smartTexts]};
const caps:Record<string,Record<string,[number,string]>>={
 AdCreateBody:{creatives:[20,'TikTok creates at most 20 ads per call. Split the creatives into several tiktok_create_ads calls of at most 20 each, in the same ad group (at most 50 ads per ad group).']},
 SmartPlusAdCreateBody:smartCaps,SmartPlusAdUpdateBody:smartCaps,
};
function capped(model:string,schema:z.ZodObject<any>):z.ZodTypeAny{
 const limits=caps[model];
 if(!limits)return schema;
 return schema.superRefine((v,ctx)=>{for(const[key,[max,message]]of Object.entries(limits))if(Array.isArray(v[key])&&v[key].length>max)ctx.addIssue({code:z.ZodIssueCode.custom,path:[key],message});});
}
export function modelSchema(model:string):z.ZodObject<any>{
 const shape:ToolShape={};
 for(const[key,f]of Object.entries(models[model]||{})){
  if(controlled.has(key))continue;
  let field:z.ZodTypeAny;
  if(models[f.type])field=modelSchema(f.type);
  else if(f.type==='String')field=z.string();
  else if(f.type==='Number')field=z.number().finite();
  else if(f.type==='Boolean')field=z.boolean();
  else field=json;
  if(key.endsWith('_id')&&f.type==='Number')field=id;
  if(key==='match_type'&&['AdgroupcreateSearchKeywords','AdgroupupdateSearchKeywords'].includes(model))field=z.enum(['PHRASE_WORD','PRECISE_WORD','BROAD_WORD']);
  if(f.array)field=z.array(field).max(100);
  if(!f.required||['budget','budget_mode'].includes(key))field=field.optional();
  shape[key]=field.describe(summaries[key]||f.description||`Native TikTok ${key.replaceAll('_',' ')}. Check the current entity and applicable objective before supplying it.`);
 }
 // Current contract supplements the generated SDK: portal/docs?id=1843312852800706
 // and portal/docs?id=1843314887930946 (checked 2026-09-07).
 if(model==='SmartPlusCampaignCreateBody'){
  shape.objective_type=z.enum(['APP_PROMOTION','WEB_CONVERSIONS','LEAD_GENERATION']);
  shape.is_search_campaign=z.boolean().optional().describe('Upgraded Smart+ Search, requires advertiser allowlisting and budget_optimize_on:false. Not classic Traffic Search.');
  shape.budget_optimize_on=z.boolean().optional().describe('Smart+ defaults to CBO enabled. Set false explicitly for ad group budgets or Search.');
  shape.budget_mode=z.enum(['BUDGET_MODE_DYNAMIC_DAILY_BUDGET','BUDGET_MODE_TOTAL','BUDGET_MODE_INFINITE','BUDGET_MODE_DAY']).optional().describe('With CBO: dynamic daily (default) or lifetime. Without CBO: infinite (default), daily or lifetime campaign limit.');
 }
 // Search results placement of an upgraded Smart+ group, documented on create and update but absent from the
 // SDK snapshot: without it a Smart+ group could not turn search off.
 if(['SmartPlusAdgroupCreateBody','SmartPlusAdgroupUpdateBody'].includes(model))shape.search_result_enabled=z.boolean().optional().describe('Search results placement: true also shows the ads in TikTok search results, false keeps them out. TikTok may turn it on when omitted, so send false when the person does not want search.');
 if(['SmartPlusCampaignCreateBody','SmartPlusAdgroupCreateBody'].includes(model))shape.request_id=z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v=>/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n,'request_id must fit a positive signed 64-bit integer.').describe('Stable positive 64-bit integer written as a decimal string, not a UUID. Preserve it when reconciling the same operation.');
 // Current create contract and the accepted production payload; absent from the SDK snapshot.
 // https://business-api.tiktok.com/portal/docs?id=1843317390059522
 if(model==='SmartPlusAdCreateBodyAdConfiguration'){
  shape.creative_auto_add_toggle=z.boolean().optional().describe('Set false to keep only the selected assets. Omitting this lets TikTok choose its advertiser-specific default.');
  shape.creative_auto_enhancement_strategy_list=z.array(z.enum(['TRANSLATE_AND_DUB','MUSIC_REFRESH','VIDEO_QUALITY','IMAGE_QUALITY','IMAGE_RESIZE'])).max(5).optional().describe('Explicit automatic enhancements. Use [] to disable them and preserve the supplied media; omission uses TikTok defaults.');
  shape.product_info_enabled=z.enum(['UNSET','NON_CATALOG','CATALOG']).optional().describe('UNSET disables product information overlays. Other modes require the corresponding TikTok product configuration.');
  // TikTok reads it back here and refuses a BC_AUTH_TT identity without it (40002 "identity_bc_id is required").
  shape.identity_authorized_bc_id=z.string().regex(/^\d{1,24}$/).optional().describe('Business Center ID that authorized a BC_AUTH_TT identity. Required with identity_type BC_AUTH_TT.');
 }
 return z.object(shape).strict();
}
function guard(value:unknown,depth=0):void{
 if(depth>14)throw new Error('Configuration is too deeply nested.');
 if(value&&typeof value==='object')for(const[k,v]of Object.entries(value)){
  if(controlled.has(k))throw new Error(`Controlled field ${k} cannot be supplied inside configuration.`);
  guard(v,depth+1);
 }
}
function utc(value:string):string{
 const native=/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value);
 if(!native&&!/T.*(?:Z|[+-]\d\d:\d\d)$/.test(value))throw new Error('Dates require an explicit timezone offset or the documented native UTC format.');
 const calendar=value.slice(0,10);
 if(!/^\d{4}-\d\d-\d\d$/.test(calendar)||new Date(calendar+'T00:00:00Z').toISOString().slice(0,10)!==calendar)throw new Error('Invalid calendar date.');
 const d=new Date(native?value.replace(' ','T')+'Z':value);if(!Number.isFinite(d.getTime()))throw new Error('Invalid schedule date.');
 const result=d.toISOString().slice(0,19).replace('T',' ');if(native&&result!==value)throw new Error('Invalid calendar date.');return result;
}
function validateSettings(p:Row,a:Row,create:boolean,level:string){
 guard(p);
 const checkMoney=(value:unknown):void=>{if(!value||typeof value!=='object')return;for(const [k,v]of Object.entries(value)){if(moneyKeys.has(k)&&v!==undefined){if(!a.currency)throw new Error('Supply the actual advertiser currency for monetary settings.');if(typeof v!=='number'||v<0||!Number.isFinite(v))throw new Error(`${k} must be non-negative.`);}else checkMoney(v);}};
 checkMoney(p);
 for(const k of ['schedule_start_time','schedule_end_time'])if(p[k])p[k]=utc(p[k]);
 if(p.schedule_start_time&&p.schedule_end_time&&p.schedule_end_time<=p.schedule_start_time)throw new Error('Schedule end must be after start.');
 if(p.schedule_type!==undefined&&!['SCHEDULE_START_END','SCHEDULE_FROM_NOW'].includes(p.schedule_type))throw new Error('Use SCHEDULE_START_END or SCHEDULE_FROM_NOW.');
 if(create&&level==='adgroup'&&p.schedule_type==='SCHEDULE_START_END'&&!p.schedule_end_time)throw new Error('SCHEDULE_START_END requires an end time.');
 if(create&&level==='adgroup'&&p.budget_mode==='BUDGET_MODE_TOTAL'&&(!p.schedule_end_time||p.schedule_type!=='SCHEDULE_START_END'))throw new Error('An ad group lifetime budget requires a bounded SCHEDULE_START_END.');
 if(p.budget!==undefined&&!(p.budget>0))throw new Error('budget must be positive; omit it for a campaign-owned group or unlimited campaign.');
 if(p.budget_mode!==undefined&&!['BUDGET_MODE_DAY','BUDGET_MODE_TOTAL','BUDGET_MODE_INFINITE','BUDGET_MODE_DYNAMIC_DAILY_BUDGET'].includes(p.budget_mode))throw new Error('Unsupported budget_mode.');
 // ACO is gone from the API; Smart Creative replaces it in a CUSTOM group.
 if(p.creative_material_mode==='DYNAMIC')throw new Error('Automated Creative Optimization (creative_material_mode DYNAMIC) is no longer supported by TikTok. Keep creative_material_mode CUSTOM and add Smart Creative ads with tiktok_create_smart_creative_ads.');
 if(p.dayparting!==undefined&&!/^[01]{336}$/.test(p.dayparting))throw new Error('dayparting must contain exactly 336 binary slots.');
 if(p.dayparting!==undefined&&!p.dayparting.includes('1'))throw new Error('All-zero dayparting means full-time delivery in TikTok. Use all ones explicitly for full-time or select the intended slots.');
 if(p.bid_type==='BID_TYPE_NO_BID'&&Number(p.bid_price)>0)throw new Error('Automatic bidding cannot include a bid price.');
 const billing:Record<string,string>={CLICK:'CPC',CONVERT:'OCPM',REACH:'CPM',SHOW:'CPM',ENGAGED_VIEW:'CPV',ENGAGED_VIEW_FIFTEEN:'CPV',INSTALL:'OCPM',VALUE:'OCPM',LEAD_GENERATION:'OCPM',TRAFFIC_LANDING_PAGE_VIEW:'OCPM'};
 if(p.optimization_goal&&p.billing_event&&billing[p.optimization_goal]&&billing[p.optimization_goal]!==p.billing_event)throw new Error(`The billing event for ${p.optimization_goal} must be ${billing[p.optimization_goal]}.`);
 if(create&&level==='adgroup'&&!(p.location_ids?.length||p.targeting_spec?.location_ids?.length))throw new Error('Explicit location targeting is required; no geography is assumed.');
 const targeting=p.targeting_spec??p;
 if(targeting.location_ids!==undefined&&(!targeting.location_ids.length||targeting.location_ids.some((v:unknown)=>typeof v!=='string'||!/^\d+$/.test(v))))throw new Error('Use nonempty native numeric location IDs.');
 const excluded=new Set(targeting.excluded_audience_ids??[]);
 if((targeting.audience_ids??[]).some((v:string)=>excluded.has(v)))throw new Error('The same audience cannot be included and excluded.');
 const creatives=p.creatives||p.creative_list?.map((x:Row)=>x.creative_info)||[];
 if(level==='ad'&&create&&!creatives.length)throw new Error('Supply at least one creative.');
 for(const c of creatives){
  if(!c.ad_name&&p.creatives&&create)throw new Error('Every ad requires its business ad_name.');
  // TikTok refuses a classic ad without an identity (40002 "creatives.identity_id is required"), after the ad group exists.
  if(create&&p.creatives&&!c.identity_id)throw new Error("Every TikTok ad needs identity_id and identity_type (TT_USER, BC_AUTH_TT with identity_authorized_bc_id, AUTH_CODE, or CUSTOMIZED_USER for Pangle). List the advertiser's identities with tiktok_list_identities, then use the one the person picks.");
  if(create&&c.ad_format==='SINGLE_VIDEO'&&!c.video_id&&!c.video_info?.video_id&&!c.tiktok_item_id)throw new Error('A video creative needs an uploaded video or authorized Spark post.');
  if(create&&['SINGLE_IMAGE','CAROUSEL_ADS'].includes(c.ad_format)&&!c.image_ids?.length&&!c.image_info?.length)throw new Error('An image creative needs uploaded image IDs.');
 }
}
/**
 * Upgraded Smart+ targeting (portal/docs?id=1843314887930946): under AUTOMATIC only locations, zip codes,
 * spc_audience_age, languages, operating systems and exclusions steer delivery; every other criterion
 * "will be ignored, and no errors will occur". MANUAL applies age_groups, gender, audiences, interests and
 * the rest exactly. A group created without the mode went AUTOMATIC in testing and widened
 * 25+ to 18+. So criteria that only MANUAL applies, with no mode chosen, get MANUAL explicitly.
 */
export const SMART_PLUS_AUTOMATIC_CONTROLS=new Set(['location_ids','zipcode_ids','spc_audience_age','languages','operating_systems','excluded_audience_ids']);
export function smartPlusManualCriteria(spec:unknown):string[]{
 if(!spec||typeof spec!=='object'||Array.isArray(spec))return [];
 return Object.entries(spec as Row).filter(([k,v])=>v!==undefined&&v!==null&&!SMART_PLUS_AUTOMATIC_CONTROLS.has(k)&&!(Array.isArray(v)&&!v.length)).map(([k])=>k);
}
function smartPlusTargeting(p:Row){
 if(p.targeting_optimization_mode===undefined&&smartPlusManualCriteria(p.targeting_spec).length)p.targeting_optimization_mode='MANUAL';
}
const modes={confirm:z.boolean().optional().describe('Apply only when true. Default is a local preview without any TikTok call. Never retry an uncertain POST automatically.')};
const currency=z.string().regex(/^[A-Z]{3}$/).optional().describe('Actual advertiser currency, required when configuration contains monetary amounts. Verified before any write.');
const output=(value:unknown,isError=false)=>({...(isError?{isError:true}:{}),content:[{type:'text' as const,text:JSON.stringify(value,null,2)}]});
export const TIKTOK_EXTENDED_WRITES=[
 'tiktok_create_campaign_advanced','tiktok_update_campaign_configuration','tiktok_create_adgroup','tiktok_update_adgroup_configuration','tiktok_create_ads','tiktok_update_ads',
 'tiktok_create_smart_plus_campaign','tiktok_update_smart_plus_campaign','tiktok_create_smart_plus_adgroup','tiktok_update_smart_plus_adgroup','tiktok_create_smart_plus_ad','tiktok_update_smart_plus_ad',
 'tiktok_update_ad_status','tiktok_update_smart_plus_campaign_status','tiktok_update_smart_plus_adgroup_status','tiktok_update_smart_plus_ad_status','tiktok_update_smart_plus_material_status',
 'tiktok_rename_campaign','tiktok_rename_adgroup','tiktok_rename_ad','tiktok_rename_advertiser','tiktok_upload_ad_image','tiktok_upload_ad_video','tiktok_create_custom_identity','tiktok_create_cta_portfolio',
 'tiktok_create_pixel','tiktok_update_pixel_settings','tiktok_create_pixel_event','tiktok_upload_music','tiktok_create_smart_creative_ads','tiktok_update_smart_creative_material_status',
 'tiktok_upload_audience_file','tiktok_create_audience_from_file','tiktok_create_rule_audience','tiktok_create_lookalike_audience',
 'tiktok_delete_campaign','tiktok_delete_adgroup','tiktok_delete_ad',
];
export function registerTikTokExtendedWrites(c:Collector,config:Record<string,string>,readOnly=false){
 const api=tiktokWriteApi(config);
 // Smart Creative (portal/docs?id=1767322784934914): TikTok combines the visuals, texts and calls to action of one
 // classic ad group itself. /ad/aco/create/ answers with the request; the group's own record is /ad/aco/get/.
 // A group without Smart Creative is refused there ("This creative type isn't supported with your ad
 // group settings"): TikTok's answer means no record; a lost request still throws.
 const smartCreativeRead=async(advertiserId:string,adgroupId:string):Promise<{record?:Row,refusal?:string}>=>{
  try{const r=await api.call('ad/aco/get/','GET',{advertiser_id:advertiserId,adgroup_ids:[adgroupId]});
   return {record:(r.data?.list??[]).find((v:Row)=>String(v.adgroup_id)===adgroupId&&(v.advertiser_id===undefined||String(v.advertiser_id)===advertiserId))};}
  catch(e){if((e as {code?:unknown}).code===undefined)throw e;return {refusal:(e as Error).message};}
 };
 const smartCreative=async(advertiserId:string,adgroupId:string)=>(await smartCreativeRead(advertiserId,adgroupId)).record;
 /** The ads of one classic ad group, paused ones included. */
 const groupAds=async(advertiserId:string,adgroupId:string):Promise<Row[]>=>{
  const ads:Row[]=[];
  for(let page=1;page<=10;page++){
   const r=await api.call('ad/get/','GET',{advertiser_id:advertiserId,filtering:{adgroup_ids:[adgroupId],primary_status:'STATUS_ALL'},page,page_size:100});
   ads.push(...(r.data?.list??[]).filter((v:Row)=>String(v.adgroup_id)===adgroupId&&(v.advertiser_id===undefined||String(v.advertiser_id)===advertiserId)));
   if(Number(r.data?.page_info?.total_page??1)<=page)break;
  }
  return ads;
 };
 if(readOnly){
  const carouselShape={advertiserId:id,imageIds:z.array(z.string().min(1).max(200)).min(1).max(35).refine(v=>new Set(v).size===v.length,'Use distinct carousel images.').describe('Ordered list of 1-35 distinct uploaded image IDs owned by this advertiser. Use the exact same images in the approved carousel.')};
  c.tool('tiktok_get_carousel_music','Get TikTok music recommendations for exactly the uploaded images in a standard, non-catalog image ad (one card) or carousel. Verifies each image is carousel-usable. Read-only; select a returned music_id in the approval preview and use the same images in the ad. Music is for use on TikTok only.',carouselShape,async raw=>{
   try{const a=z.object(carouselShape).strict().parse(raw);api.scope(a.advertiserId);
    const result=await api.call('file/image/ad/info/','GET',{advertiser_id:a.advertiserId,image_ids:a.imageIds});
    const images=a.imageIds.map(imageId=>{const row=(result.data?.list??[]).find((v:Row)=>v.image_id===imageId);if(!row||row.is_carousel_usable!==true||typeof row.image_url!=='string'||!row.image_url.startsWith('https://'))throw new Error('Every selected image must be ready and carousel-usable in this advertiser. Recheck image information before creating the carousel.');return row;});
    // Ad creation supports one card, but the music recommender requires at
    // least two URL entries. Repeat the same image only for recommendations;
    // the approved ad and returned imageIds keep exactly one image.
    const urls=images.map(v=>v.image_url);
    const music=await api.call('file/music/get/','GET',{advertiser_id:a.advertiserId,music_scene:'CAROUSEL_ADS',search_type:'SEARCH_BY_RECOMMEND',filtering:{image_urls:urls.length===1?[urls[0],urls[0]]:urls}});
    return output({imageIds:a.imageIds,musicScene:'CAROUSEL_ADS',singleImageRepeatedForRecommendation:urls.length===1,musics:(music.data?.musics??[]).map((m:Row)=>({music_id:m.music_id,name:m.name??m.file_name,author:m.author,duration:m.duration})),requestId:music.request_id});
   }catch(e){return output({error:(e as Error).message},true);}
  });
  const groupsShape={advertiserId:id,adgroupIds:z.array(id).min(1).max(20).refine(v=>new Set(v).size===v.length,'Use distinct ad groups.').describe('Classic ad groups of this advertiser that carry Smart Creative ads.')};
  c.tool('tiktok_get_smart_creative_materials','Read the Smart Creative materials of classic TikTok ad groups (visuals, texts, calls to action and landing pages, each material with its material_id and status) and the ads TikTok generated from them, paused ones included. Read-only.',groupsShape,async raw=>{
   try{const a=z.object(groupsShape).strict().parse(raw);api.scope(a.advertiserId);
    const groups=[];for(const adgroupId of a.adgroupIds){const {record,refusal}=await smartCreativeRead(a.advertiserId,adgroupId);const ads=await groupAds(a.advertiserId,adgroupId);
     groups.push({adgroupId,smartCreative:record??null,...(refusal?{tiktok:refusal}:{}),ads:ads.map(v=>({ad_id:v.ad_id,ad_name:v.ad_name,operation_status:v.operation_status}))});}
    return output({advertiserId:a.advertiserId,groups,note:'material_id identifies a visual or a text for tiktok_update_smart_creative_material_status. A group without a record has no Smart Creative ads.'});
   }catch(e){return output({error:(e as Error).message},true);}
  });
  const identityShape={advertiserId:id};
  c.tool('tiktok_list_identities','List the TikTok identities an ad of this advertiser can run under (identity_id, identity_type, display name, username, status): TT_USER and AUTH_CODE accounts, BC_AUTH_TT identities with their Business Center, and CUSTOMIZED_USER identities for Pangle. Every classic TikTok ad needs one. Read-only.',identityShape,async raw=>{
   try{const a=z.object(identityShape).strict().parse(raw);api.scope(a.advertiserId);
    const identities:Row[]=[],refused:Row[]=[];
    for(const type of ['TT_USER','BC_AUTH_TT','AUTH_CODE','CUSTOMIZED_USER']){
     try{const r=await api.call('identity/get/','GET',{advertiser_id:a.advertiserId,identity_type:type,page_size:100});
      for(const v of (r.data?.identity_list??r.data?.list??[]) as Row[])identities.push({identity_id:v.identity_id,identity_type:v.identity_type??type,display_name:v.display_name,username:v.username,available_status:v.available_status,...(v.identity_authorized_bc_id?{identity_authorized_bc_id:v.identity_authorized_bc_id}:{}),can_push_video:v.can_push_video,can_pull_video:v.can_pull_video});}
     catch(e){if((e as {code?:unknown}).code===undefined)throw e;refused.push({identity_type:type,tiktok:(e as Error).message});}
    }
    return output({advertiserId:a.advertiserId,identities,...(refused.length?{refused}:{}),note:'Put identity_id and identity_type on each ad creative; BC_AUTH_TT also needs identity_authorized_bc_id. CUSTOMIZED_USER identities cannot run new TikTok-placement ads.'});
   }catch(e){return output({error:(e as Error).message},true);}
  });
  const mediaShape={advertiserId:id,videoId:z.string().min(1).max(200).describe('Exact uploaded video ID returned by TikTok.')};
  c.tool('tiktok_get_uploaded_video','Read one uploaded video from this advertiser’s media library. Returns ready only after its media information is available with positive duration and dimensions. Does not upload again.',mediaShape,async raw=>{
   try{const a=z.object(mediaShape).strict().parse(raw);api.scope(a.advertiserId);
    const result=await api.call('file/video/ad/info/','GET',{advertiser_id:a.advertiserId,video_ids:[a.videoId]});
    const video=(result.data?.list??[]).find((v:Row)=>String(v.video_id)===a.videoId);
    return output({videoId:a.videoId,ready:Boolean(video&&Number(video.duration)>0&&Number(video.width)>0&&Number(video.height)>0),video:video??null});
   }catch(e){return output({error:(e as Error).message},true);}
  });
  const shape={advertiserId:id,level:z.enum(['campaign','adgroup','ad']).describe('Entity level to inspect.'),entityId:id,smartPlus:z.boolean().optional().describe('Use the dedicated upgraded Smart+ endpoints rather than classic endpoints.')};
  c.tool('tiktok_get_write_context','Read the exact TikTok entity, parent settings and advertiser currency/timezone before editing or building a new configuration. Read-only.',shape,async raw=>{
   try{const a=z.object(shape).strict().parse(raw);const account=await api.info(a.advertiserId);const entity=await api.entity(a.advertiserId,a.level,a.entityId,a.smartPlus);const parents:Row={};
    if(entity.campaign_id&&a.level!=='campaign')parents.campaign=await api.entity(a.advertiserId,'campaign',String(entity.campaign_id),a.smartPlus);
    if(entity.adgroup_id&&a.level==='ad')parents.adgroup=await api.entity(a.advertiserId,'adgroup',String(entity.adgroup_id),a.smartPlus);
    return output({environment:api.environment,account,entity,parents,note:'Money is in account currency, not cents. Schedule timestamps are UTC; weekly dayparting uses advertiser timezone. Supplied arrays replace the corresponding settings.'});
   }catch(e){return output({error:(e as Error).message},true);}
  });return;
 }
 type Plan={path:string,payload:Row,file?:{field:string,name:string,bytes:Uint8Array,mime:string},mediaKind?:'image'|'video'|'music',scope?:()=>Promise<void>,verify?:(data:Row)=>Promise<unknown>};
 function register(name:string,description:string,shape:ToolShape,build:(a:Row)=>Plan){
  const schema=z.object({advertiserId:id,...shape,...modes}).strict();
  c.tool(name,description+' Local preview by default. No automatic retry; advertiser ownership is checked before applying.',schema.shape,async raw=>{
   let posted=false;
   try{const a:Row=schema.parse(raw);api.scope(a.advertiserId);const p=build(a);
    if(!a.confirm)return output({applied:false,action:name,environment:api.environment,payload:{advertiser_id:a.advertiserId,...p.payload},validation:{local:true,tiktok:false,ownershipChecked:false},nextAction:'Review exact parameters, then repeat with confirm:true. TikTok has not validated this preview.'});
    const account=await api.info(a.advertiserId);if(a.currency&&account.currency!==a.currency)throw new Error(`Advertiser currency is ${account.currency}, not ${a.currency}. Nothing was changed.`);
    await p.scope?.();posted=true;const result=await api.call(p.path,'POST',{advertiser_id:a.advertiserId,...p.payload},p.file);
    let verification;try{if(p.verify)verification=await p.verify(result.data);}catch(e){verification={confirmed:false,message:'Write acknowledged, but readback failed. Reconcile the returned IDs; do not recreate.',readbackError:String((e as Error)?.message??e).slice(0,300)};}
    // The real sandbox returns video uploads as an array; image uploads and other
    // API variants return an object or {list}. Preserve the native receipt and
    // expose one stable, unambiguous media ID for approved downstream API calls.
    let media;
    if(p.mediaKind){
     const rows=Array.isArray(result.data)?result.data:Array.isArray(result.data?.list)?result.data.list:[result.data];
     const mediaId=rows.length===1?rows[0]?.[`${p.mediaKind}_id`]:undefined;
     media={kind:p.mediaKind,...(typeof mediaId==='string'&&mediaId.length?{id:mediaId}:{unresolved:true})};
    }
    return output({applied:true,action:name,environment:api.environment,result:result.data,requestId:result.request_id,verification,...(media?{media}:{})});
   }catch(error){const e=error as Error&{code?:number,requestId?:string,outcome?:string};
    // Nothing was sent, or TikTok answered the POST with a 4xxxx request error
    // (invalid parameter, permission, quota): conclusively not applied, so the
    // request can be corrected and sent again. Transport failures and 5xxxx stay uncertain.
    const rejected=e.outcome!=='unknown'&&(!posted||Number.isInteger(e.code)&&e.code!>=40000&&e.code!<50000);
    // 40100 in TikTok's own JSON envelope is its rate limit: the request was refused whole. TikTok asks
    // 5 minutes after a QPM breach. 51021: another write holds the same entity (two ads created at once in
    // one ad group). Refused whole, safe to send again shortly.
    if(e.code===51021&&(e.outcome||'not_applied')==='not_applied'){const retryAt=new Date(Date.now()+10_000).toISOString();return output({error:`TikTok is still applying another change to this entity (51021); nothing was created or changed. Send the same request again after ${retryAt}.`,code:e.code,requestId:e.requestId,applied:false,outcome:'rate_limited',retryAt,retrySafe:true},true);}
    if(rejected&&e.code===40100){const retryAt=new Date(Date.now()+5*60_000).toISOString();return output({error:`TikTok refused this request for its rate limit (40100); nothing was created or changed. Send the same request again after ${retryAt}.`,code:e.code,requestId:e.requestId,applied:false,outcome:'rate_limited',retryAt,retrySafe:true},true);}
    return output({error:e.message,code:e.code,requestId:e.requestId,...(rejected?{applied:false,outcome:'rejected'}:{outcome:e.outcome||'not_applied'}),retrySafe:false},true);}
  });
 }
 /** One pixel of this advertiser, from the documented advertiser list (page_size at most 20). */
 const pixel=async(advertiserId:string,pixelId:string):Promise<Row|undefined>=>{
  const result=await api.call('pixel/list/','GET',{advertiser_id:advertiserId,pixel_id:pixelId,page_size:20});
  return (result.data?.pixels??[]).find((v:Row)=>String(v.pixel_id)===pixelId);
 };
 /** The pixel_id (digits) of a pixel named by the code its site loads: /pixel/list/ answers a code query. */
 const pixelIdOf=async(advertiserId:string,code:string):Promise<string>=>{
  const result=await api.call('pixel/list/','GET',{advertiser_id:advertiserId,code,page_size:20});
  const found=(result.data?.pixels??[]).find((v:Row)=>String(v.pixel_code)===code);
  if(!found?.pixel_id)throw new Error(`Pixel ${code} is not a pixel of advertiser ${advertiserId}. Nothing was created or changed.`);
  return String(found.pixel_id);
 };
 // pixel_category is deprecated and no longer limits the measurable events: omitted.
 register('tiktok_create_pixel','Create a website pixel in this advertiser (developer setup mode: events come from the site code). Returns pixel_id and pixel_code, the public code the site loads. Creates no event rule and installs no website code. TikTok recommends one pixel per website: read tiktok_get_pixels first and reuse an existing one. Expanded data sharing (automatic click and page metadata collection) starts on: turn it off with tiktok_update_pixel_settings before installing the code.',{
  pixelName:z.string().trim().min(1).max(40).refine(v=>!/\p{Extended_Pictographic}/u.test(v),'No emoji in a pixel name.').describe('Exact pixel name, 40 characters at most, unique in this advertiser, for example the website it measures.'),
 },a=>({path:'pixel/create/',payload:{pixel_name:a.pixelName},verify:async data=>{
  const found=data?.pixel_id?await pixel(a.advertiserId,String(data.pixel_id)):undefined;
  return {confirmed:Boolean(found&&found.pixel_name===a.pixelName),pixelId:data?.pixel_id??null,pixelCode:found?.pixel_code??data?.pixel_code??null,
   pixel:found?{pixel_id:found.pixel_id,pixel_code:found.pixel_code,pixel_name:found.pixel_name,pixel_setup_mode:found.pixel_setup_mode,activity_status:found.activity_status}:null};
 }}));
 register('tiktok_update_pixel_settings','Change the automatic collection settings of one pixel of this advertiser: expanded data sharing (automatic clicks and page metadata), first-party cookies and automatic advanced matching. The pixel name and its events are unchanged.',{
  pixelId:id.describe('pixel_id of a pixel owned by this advertiser (tiktok_get_pixels), not the pixel_code.'),
  expandedDataSharing:z.boolean().optional().describe('False stops TikTok collecting clicks, button interactions and page metadata automatically.'),
  firstPartyCookies:z.boolean().optional().describe('Whether the pixel stores its identifiers in first-party cookies on the website.'),
  automaticAdvancedMatching:z.object({phone_number:z.boolean(),email:z.boolean(),name:z.boolean(),address:z.boolean(),external_id:z.boolean()}).strict().optional().describe('All five fields, each explicit. True lets the pixel read that information from the page and send it hashed.'),
 },a=>{
  if(a.expandedDataSharing===undefined&&a.firstPartyCookies===undefined&&!a.automaticAdvancedMatching)throw new Error('Provide at least one pixel setting to change.');
  const payload:Row={pixel_id:a.pixelId,pixel_name:'',...(a.expandedDataSharing!==undefined?{enable_expanded_data_sharing:a.expandedDataSharing}:{}),...(a.firstPartyCookies!==undefined?{enable_first_party_cookies:a.firstPartyCookies}:{}),...(a.automaticAdvancedMatching?{automatic_advanced_matching_fields:a.automaticAdvancedMatching}:{})};
  return {path:'pixel/update/',payload,scope:async()=>{if(!await pixel(a.advertiserId,a.pixelId))throw new Error('This pixel does not belong to the selected advertiser. Nothing was changed.');},verify:async()=>{
   const found=await pixel(a.advertiserId,a.pixelId);
   const differences=[['enable_expanded_data_sharing',a.expandedDataSharing],['enable_first_party_cookies',a.firstPartyCookies]].filter(([k,v])=>v!==undefined&&found?.[k as string]!==undefined&&found[k as string]!==v).map(([k])=>k);
   return {confirmed:Boolean(found)&&differences.length===0,differences,pixel:found?{pixel_id:found.pixel_id,pixel_code:found.pixel_code,enable_expanded_data_sharing:found.enable_expanded_data_sharing,enable_first_party_cookies:found.enable_first_party_cookies,automatic_advanced_matching_fields:found.automatic_advanced_matching_fields}:null};
  }};
 });
 // A CONVERT ad group names its event (optimization_event) and TikTok refuses
 // it with 40002 "This pixel event type does not exist" until the pixel has
 // that event: no rule, the site code sends it.
 register('tiktok_create_pixel_event','Add one standard event to a pixel of this advertiser, so a CONVERT or VALUE ad group can optimise for it (optimization_event). Developer mode: no rule is created, the website code sends the event. Sends no event and installs no code. TikTok lists new pixel events 2 to 4 hours later.',{
  pixelId:id.describe('pixel_id of a pixel owned by this advertiser (tiktok_get_pixels), not the pixel_code.'),
  eventType:z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/).describe('Standard event, as the optimization_event the ad group will use, for example ON_WEB_REGISTER (CompleteRegistration), FORM (Lead) or SHOPPING (Purchase).'),
  eventName:z.string().trim().min(1).max(40).refine(v=>!/\p{Extended_Pictographic}/u.test(v),'No emoji in an event name.').optional().describe('Event name shown in Events Manager, 40 characters at most.'),
  statisticType:z.enum(['EVERY_TIME','ONCE']).optional().describe('Count every conversion, or once per user. TikTok default: EVERY_TIME.'),
 },a=>{
  const listed=(found:Row|undefined)=>(found?.events??[]).filter((e:Row)=>e.optimization_event===a.eventType||e.event_type===a.eventType);
  return {path:'pixel/event/create/',payload:{pixel_id:a.pixelId,pixel_events:[{event_type:a.eventType,...(a.eventName?{event_name:a.eventName}:{}),...(a.statisticType?{statistic_type:a.statisticType}:{})}]},
   scope:async()=>{
    const found=await pixel(a.advertiserId,a.pixelId);
    if(!found)throw new Error('This pixel does not belong to the selected advertiser. Nothing was changed.');
    const existing=listed(found);
    if(existing.length)throw new Error(`This pixel already has a ${a.eventType} event (${existing.map((e:Row)=>e.event_id).join(', ')}): use it as optimization_event. Nothing was changed.`);
   },
   verify:async()=>{
    const events=listed(await pixel(a.advertiserId,a.pixelId));
    return events.length?{confirmed:true,events:events.map((e:Row)=>({event_id:e.event_id,event_type:e.event_type,optimization_event:e.optimization_event,name:e.name}))}
     :{confirmed:false,pending:true,message:'TikTok acknowledged the event; its pixel list shows new events 2 to 4 hours later. Read tiktok_get_pixels then; do not create it again.'};
   }};
 });
 register('tiktok_create_cta_portfolio','Create a dynamic CTA portfolio from the exact approved recommendations returned by creative/cta/recommend for this advertiser. Use its result.creative_portfolio_id as ad_configuration.call_to_action_id for Smart+ Spark website/app ads. Creates no ad and changes no delivery status.',{
  portfolioContent:z.array(z.object({asset_content:z.string().min(1).max(200).describe('Exact recommended CTA text, such as Learn More.'),asset_ids:z.array(id).min(1).max(100).describe('Exact asset_ids returned with this CTA text for this advertiser.')}).strict()).min(1).max(20).describe('Reviewed CTA texts and their advertiser-specific IDs. Obtain them through tiktok_get_read_endpoint at creative/cta/recommend; never substitute generic CTA enums.'),
 },a=>({path:'creative/portfolio/create/',payload:{creative_portfolio_type:'CTA',portfolio_content:a.portfolioContent}}));
 register('tiktok_create_custom_identity','Create an advertiser-owned CUSTOMIZED_USER advertising identity for Pangle or Global App Bundle. Does not create a public TikTok profile or enable delivery. Custom identities cannot be used for new TikTok-placement ads. Uses TikTok’s default avatar.',{
  displayName:z.string().trim().min(1).max(100).describe('Exact public-facing advertising identity name approved by the user. This is not an ad or campaign name.'),
 },a=>({path:'identity/create/',payload:{display_name:a.displayName},verify:async data=>{
  // identity/get lists a new identity a few seconds after identity/create
  // acknowledges it: read again, briefly, before
  // leaving an acknowledged creation unconfirmed.
  let identity:Row|undefined;
  for(let read=0;read<(data?.identity_id?3:1)&&!identity;read++){
   if(read)await new Promise(resolve=>setTimeout(resolve,2000));
   const result=await api.call('identity/get/','GET',{advertiser_id:a.advertiserId,identity_type:'CUSTOMIZED_USER',page_size:100});
   identity=(result.data?.identity_list??[]).find((v:Row)=>v.identity_id===data.identity_id);
  }
  return {confirmed:Boolean(identity&&identity.display_name===a.displayName),identity:identity??null};
 }}));
 // An advertiser's own music for image and carousel ads (portal/docs?id=1740052650395650, Create Carousel Ads
 // portal/docs?id=1766217791987713): MP3, 10 MB at most, at least 2 s (carousel specifications, TikTok Ads
 // help centre). Uploaded music plays on TikTok and Pangle placements; library tracks only on TikTok.
 const musicReadback=async(advertiserId:string,scene:string,musicId:string):Promise<Row|undefined>=>{
  let found:Row|undefined;
  try{const byId=await api.call('file/music/get/','GET',{advertiser_id:advertiserId,music_scene:scene,search_type:'SEARCH_BY_MUSIC_ID',filtering:{music_ids:[musicId]}});found=(byId.data?.musics??[]).find((m:Row)=>String(m.music_id)===musicId);}catch{found=undefined;}
  for(let page=1;page<=5&&!found;page++){
   const r=await api.call('file/music/get/','GET',{advertiser_id:advertiserId,music_scene:scene,search_type:'SEARCH_BY_SOURCE',filtering:{sources:['USER']},page,page_size:1000});
   found=(r.data?.musics??[]).find((m:Row)=>String(m.music_id)===musicId);
   if(Number(r.data?.page_info?.total_page??1)<=page)break;
  }
  return found;
 };
 register('tiktok_upload_music','Upload the advertiser’s own music for TikTok image and carousel ads, classic or Smart+: an MP3 the advertiser holds the rights to, at least 2 seconds and 10 MB at most. Returns its music_id at media.id, to set as music_id (Smart+: music_info.music_id). Uploaded music also plays on Pangle, where library music is silent. Creates no ad.',{
  bytesBase64:z.string().min(4).max(13_333_336).regex(/^[A-Za-z0-9+/]+={0,2}$/).describe('Base64 MP3 bytes without a data-URL prefix, 10 MB at most once decoded. The MD5 signature TikTok verifies is computed here; bytes never appear in previews.'),
  fileName:z.string().trim().min(1).max(100).describe('Name TikTok shows for this music in the account, 1 to 100 characters, separate from ad names.'),
  musicScene:z.enum(['CAROUSEL_ADS','CATALOG_CAROUSEL']).optional().describe('CAROUSEL_ADS (default) for image and carousel ads; CATALOG_CAROUSEL only for catalog carousels.'),
 },a=>{
  let bytes:Uint8Array;try{bytes=Uint8Array.from(atob(a.bytesBase64),c=>c.charCodeAt(0));}catch{throw new Error('Invalid base64 file.');}
  if(bytes.length>MP3_MAX_BYTES)throw new Error('TikTok takes music files of 10 MB at most. Shorten or re-encode it.');
  const info=mp3Info(bytes);
  if(!info)throw new Error('TikTok takes the advertiser’s music as MP3 only. Convert the file to MP3.');
  if(info.durationSeconds<MP3_MIN_SECONDS)throw new Error(`TikTok needs at least ${MP3_MIN_SECONDS} seconds of music; this file plays ${info.durationSeconds.toFixed(1)} s.`);
  const scene=a.musicScene??'CAROUSEL_ADS',signature=createHash('md5').update(bytes).digest('hex');
  const name=/\.mp3$/i.test(a.fileName)?a.fileName:a.fileName+'.mp3';
  return {path:'file/music/upload/',mediaKind:'music',payload:{music_scene:scene,upload_type:'UPLOAD_BY_FILE',music_signature:signature,file_name:a.fileName},file:{field:'music_file',name,bytes,mime:'audio/mpeg'},
   verify:async data=>{
    const musicId=data?.music_id===undefined||data?.music_id===null?'':String(data.music_id);
    if(!musicId)return {confirmed:false,message:'No music_id returned. Reconcile the advertiser music before uploading again.'};
    const music=await musicReadback(a.advertiserId,scene,musicId);
    return {confirmed:Boolean(music&&(!Array.isArray(music.sources)||music.sources.includes('USER'))&&(!music.signature||music.signature===signature)),musicId,durationSeconds:Math.round(info.durationSeconds*10)/10,
     music:music?{music_id:music.music_id,file_name:music.file_name??music.name,sources:music.sources,signature:music.signature,copyright:music.copyright}:null};
   }};
 });
 const SMART_CREATIVE_OBJECTIVES=['APP_PROMOTION','WEB_CONVERSIONS','TRAFFIC','LEAD_GENERATION'];
 const emoji=/\p{Extended_Pictographic}/u;
 const materialKey=(m:Row|undefined)=>m?.video_info?.video_id??m?.tiktok_item_id??m?.image_info?.[0]?.web_uri;
 const materialsOf=(record:Row|undefined):Row[]=>[...(record?.media_info_list??[]),...(record?.title_list??[])];
 const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
 const mediaInfo=z.object({
  video_info:z.object({video_id:z.string().min(1).max(200),file_name:z.string().max(100).optional()}).strict().optional().describe('Uploaded video (/media/id of tiktok_upload_ad_video). Needs its cover in image_info.'),
  image_info:z.array(z.object({web_uri:z.string().min(1).max(300).describe('Uploaded image ID (/media/id of tiktok_upload_ad_image).'),file_name:z.string().max(100).optional()}).strict()).length(1).optional().describe('One image: the visual itself, or the cover of video_info in its ratio.'),
  tiktok_item_id:z.string().regex(/^\d+$/).optional().describe('Authorized TikTok post (Spark Ads) instead of uploaded media, with its identity_id and identity_type.'),
  identity_id:z.string().min(1).max(200).optional(),identity_type:z.enum(['AUTH_CODE','TT_USER']).optional(),
  aigc_disclosure_type:z.enum(['SELF_DISCLOSURE','NOT_DECLARED']).optional(),
 }).strict();
 register('tiktok_create_smart_creative_ads','Create Smart Creative ads in one paused classic ad group: TikTok combines up to 30 visuals, 5 texts and 3 calls to action into ads itself. This replaces Automated Creative Optimization, which TikTok no longer supports. The ad group must be new and without ads, in a TRAFFIC, WEB_CONVERSIONS, APP_PROMOTION or LEAD_GENERATION campaign. Uploaded media need a CUSTOMIZED_USER identity; Spark posts bring their own. No music field: TikTok picks the sound of image ads. Every ad TikTok generates is read back and paused if it is active.',{
  configuration:z.object({
   adgroup_id:id.describe('Paused classic ad group (creative_material_mode CUSTOM) with no ads yet. Not a Smart+ group.'),
   media_info_list:z.array(z.object({media_info:mediaInfo}).strict()).min(1).max(30).describe('1 to 30 distinct materials: one image, one video with its cover, or one Spark post each.'),
   title_list:z.array(z.object({title:z.string().trim().min(1).max(40)}).strict()).min(1).max(5).optional().describe('1 to 5 distinct ad texts, 12 to 40 characters per TikTok, no emoji. Required unless every material is a Spark post.'),
   call_to_action_list:z.array(z.object({call_to_action:z.string().regex(/^[A-Z_]{2,40}$/)}).strict()).min(1).max(3).optional().describe('1 to 3 distinct native CTA enums. TikTok placement needs this or common_material.call_to_action_id.'),
   landing_page_urls:z.array(z.object({landing_page_url:z.string().url().startsWith('https://').max(2000)}).strict()).min(1).max(5).optional().describe('Landing pages; cannot be updated after creation.'),
   page_list:z.array(z.object({page_id:id}).strict()).min(1).max(3).optional().describe('1 to 3 instant page IDs from page/get.'),
   deeplink_list:z.array(z.object({deeplink:z.string().min(1).max(2000),deeplink_type:z.enum(['NORMAL','DEFERRED_DEEPLINK']).optional()}).strict()).max(1).optional(),
   display_name_list:z.array(z.object({app_name:z.string().min(1).max(40).optional(),landing_page_name:z.string().min(1).max(40).optional()}).strict()).min(1).max(5).optional().describe('App or landing page display names, one per object.'),
   card_list:z.array(z.object({card_id:id}).strict()).max(1).optional(),
   common_material:z.object({
    ad_name:z.string().trim().min(1).max(512).describe('Business ad name; TikTok numbers the generated ads after it (name_001).'),
    identity_id:z.string().min(1).max(200).optional().describe('CUSTOMIZED_USER identity, required for uploaded media.'),
    identity_type:z.literal('CUSTOMIZED_USER').optional(),
    call_to_action_id:id.optional().describe('Dynamic CTA portfolio (tiktok_create_cta_portfolio); replaces call_to_action_list.'),
    creative_authorized:z.boolean().optional(),playable_url:z.string().url().startsWith('https://').optional(),fallback_type:z.enum(['APP_INSTALL','WEBSITE']).optional(),
    tracking_info:z.object({impression_tracking_urls:z.array(z.string().url()).max(1).optional(),click_tracking_urls:z.array(z.string().url()).max(1).optional(),tracking_pixel_id:id.optional(),tracking_app_id:id.optional(),tracking_offline_event_set_ids:z.array(id).max(50).optional()}).strict().optional(),
   }).strict(),
  }).strict().describe('Native /ad/aco/create/ settings. is_smart_creative is set by the tool.'),
 },a=>{
  const c:Row=structuredClone(a.configuration);guard(c);
  const media=c.media_info_list.map((x:Row)=>x.media_info as Row);
  for(const m of media){
   const spark=Boolean(m.tiktok_item_id),video=Boolean(m.video_info),image=!video&&Boolean(m.image_info?.length);
   if(spark&&(video||m.image_info))throw new Error('A Spark post brings its own media: pass tiktok_item_id alone, with its identity.');
   if(spark&&(!m.identity_id||!m.identity_type))throw new Error('A Spark post needs its identity_id and identity_type (TT_USER or AUTH_CODE).');
   if(!spark&&(m.identity_id||m.identity_type))throw new Error('Uploaded media use the CUSTOMIZED_USER identity of common_material, not their own.');
   if(video&&m.image_info?.length!==1)throw new Error('Each Smart Creative video needs its cover: one image_info web_uri in the video ratio.');
   if(!spark&&!video&&!image)throw new Error('Each material is one image, one video with its cover, or one Spark post.');
  }
  const keys=media.map(materialKey),titles=(c.title_list??[]).map((t:Row)=>t.title),ctas=(c.call_to_action_list??[]).map((t:Row)=>t.call_to_action);
  for(const list of [keys,titles,ctas])if(new Set(list).size!==list.length)throw new Error('TikTok refuses duplicated materials, texts or calls to action in Smart Creative ads.');
  if(titles.some((t:string)=>emoji.test(t)))throw new Error('Smart Creative ad texts cannot contain emoji.');
  const uploaded=media.some((m:Row)=>!m.tiktok_item_id);
  if(uploaded&&!titles.length)throw new Error('Uploaded visuals need at least one ad text in title_list.');
  if(uploaded&&(!c.common_material.identity_id||c.common_material.identity_type!=='CUSTOMIZED_USER'))throw new Error('Uploaded visuals need a CUSTOMIZED_USER identity in common_material (tiktok_create_custom_identity). It serves Pangle and Global App Bundle; TikTok placement needs Spark posts.');
  c.common_material={...c.common_material,is_smart_creative:true};
  const adgroupId:string=c.adgroup_id;
  return {path:'ad/aco/create/',payload:c,scope:async()=>{
   const group=await api.entity(a.advertiserId,'adgroup',adgroupId);
   if(group.creative_material_mode==='DYNAMIC')throw new Error('This ad group uses Automated Creative Optimization, which TikTok no longer supports. Create a new classic ad group.');
   if(group.operation_status!=='DISABLE')throw new Error('Smart Creative ads are created under a paused ad group, so nothing delivers before review. Pause the ad group first. Nothing was changed.');
   const campaign=await api.entity(a.advertiserId,'campaign',String(group.campaign_id));
   assertLegacyFlowOpen(campaign,`Campaign ${group.campaign_id}`);
   if(campaign.objective_type&&!SMART_CREATIVE_OBJECTIVES.includes(campaign.objective_type))throw new Error(`Smart Creative works with ${SMART_CREATIVE_OBJECTIVES.join(', ')} campaigns, not ${campaign.objective_type}. Nothing was changed.`);
  },verify:async()=>{
   // The create answer echoes the request; TikTok's own record follows 2 to 3 seconds later. GETs only.
   let record:Row|undefined;
   for(const delay of [0,2000,3000]){if(delay)await sleep(delay);record=await smartCreative(a.advertiserId,adgroupId);if(record&&keys.every((k:string)=>(record!.media_info_list??[]).some((x:Row)=>materialKey(x.media_info)===k)))break;}
   const have=(record?.media_info_list??[]).map((x:Row)=>materialKey(x.media_info)),said=(record?.title_list??[]).map((t:Row)=>t.title);
   const missing=[...keys.filter((k:string)=>!have.includes(k)),...titles.filter((t:string)=>!said.includes(t))];
   let ads=await groupAds(a.advertiserId,adgroupId);
   for(const delay of [2000,3000]){if(ads.length)break;await sleep(delay);ads=await groupAds(a.advertiserId,adgroupId);}
   // /ad/aco/create/ takes no status and TikTok makes the generated ads active.
   // They cannot be paused as ads: ad/status/update answers 40002 "We couldn't load your campaign". Pausing
   // every material of the group, visuals and texts, pauses them all (read back DISABLE the same day).
   const active=ads.filter(v=>v.operation_status!=='DISABLE').map(v=>String(v.ad_id));
   let pauseError:{code?:number,message:string,requestId?:string,materialId?:string}|undefined;const pausedMaterials:string[]=[];
   if(active.length){
    const open=materialsOf(record).filter(m=>m.material_id&&m.material_operation_status!=='DISABLE').map(m=>String(m.material_id));
    if(!open.length)pauseError={message:'TikTok did not list the Smart Creative materials of this ad group, so they could not be paused.'};
    for(const materialId of open){
     try{await api.call('ad/aco/material_status/update/','POST',{advertiser_id:a.advertiserId,ad_group_id:adgroupId,material_ids:[materialId],material_status:'DISABLE'});pausedMaterials.push(materialId);}
     catch(e){const err=e as Error&{code?:number,requestId?:string};pauseError={code:err.code,message:err.message.slice(0,200),requestId:err.requestId,materialId};break;}
    }
    // The ads follow their materials once TikTok has applied the change: GETs only.
    for(const delay of [0,2000,3000]){if(delay)await sleep(delay);ads=await groupAds(a.advertiserId,adgroupId);if(pauseError||ads.every(v=>v.operation_status==='DISABLE'))break;}
   }
   const paused=ads.length>0&&ads.every(v=>v.operation_status==='DISABLE');
   return {confirmed:Boolean(record)&&!missing.length&&paused,adgroupId,missing,pausedAfterCreation:active.filter(id=>ads.some(v=>String(v.ad_id)===id&&v.operation_status==='DISABLE')),pausedMaterials,
    ads:ads.map(v=>({ad_id:v.ad_id,ad_name:v.ad_name,operation_status:v.operation_status})),materials:materialsOf(record).map(m=>({material_id:m.material_id,material_operation_status:pausedMaterials.includes(String(m.material_id))?'DISABLE':m.material_operation_status,key:m.title??materialKey(m.media_info)})),
    ...(pauseError?{pauseError,message:`TikTok created the Smart Creative ads active; pausing their materials failed${pauseError.code!==undefined?` (TikTok ${pauseError.code})`:''}: ${pauseError.message} Their ad group and campaign stay paused. Pause the remaining materials with tiktok_update_smart_creative_material_status; do not recreate the ads.`}
     :!ads.length?{message:'TikTok has not listed the generated ads yet. Reconcile this step later; do not recreate them.'}
     :!paused?{message:'Every Smart Creative material is paused but TikTok still lists an active ad. Reconcile this step later; do not recreate the ads.'}:{})};
  }};
 });
 register('tiktok_update_smart_creative_material_status','Pause or reactivate one material (a visual or an ad text) of the Smart Creative ads in one classic ad group. Ad group, campaign and ad statuses are unchanged; the library asset is not modified.',{
  adgroupId:id.describe('Classic ad group that carries Smart Creative ads.'),
  materialId:id.describe('Exact material_id from tiktok_get_smart_creative_materials, never a video_id or image ID.'),
  status:z.enum(['ENABLE','DISABLE']).describe('ENABLE lets TikTok use this material again; it does not activate paused parents. DISABLE pauses it.'),
 },a=>({path:'ad/aco/material_status/update/',payload:{ad_group_id:a.adgroupId,material_ids:[a.materialId],material_status:a.status},
  scope:async()=>{if(!materialsOf(await smartCreative(a.advertiserId,a.adgroupId)).some(m=>String(m.material_id)===a.materialId))throw new Error('This material does not belong to the Smart Creative ads of the selected ad group. Nothing was changed.');},
  verify:async()=>{const m=materialsOf(await smartCreative(a.advertiserId,a.adgroupId)).find(x=>String(x.material_id)===a.materialId);return {confirmed:m?.material_operation_status===a.status,material:m?{material_id:m.material_id,material_operation_status:m.material_operation_status}:null};},
 }));
 // Audiences (dmp/custom_audience/*, v1.3): customer file,
 // rules (pixel, ad engagement, app, lead form, business account, shop, offline)
 // and lookalike. Ad groups include them with audience_ids and exclude them with
 // excluded_audience_ids. TikTok refuses an ad group targeting the EEA, CH or UK
 // whose audience has 1,000 people or fewer (40002).
 /** One audience of this advertiser, owned or shared to it, from dmp/custom_audience/get. */
 const audience=async(advertiserId:string,audienceId:string):Promise<Row|undefined>=>{
  const result=await api.call('dmp/custom_audience/get/','GET',{advertiser_id:advertiserId,custom_audience_ids:[audienceId]});
  return (result.data?.list??[]).map((v:Row)=>v.audience_details??v).find((v:Row)=>String(v.audience_id??v.custom_audience_id)===audienceId);
 };
 const audienceReadback=async(advertiserId:string,audienceId:unknown,name:string)=>{
  if(typeof audienceId!=='string'||!/^\d+$/.test(audienceId))return {confirmed:false,message:'TikTok returned no audience ID. Read tiktok_get_audiences before retrying; do not recreate.'};
  // A new audience is listed a few seconds after its creation: read again briefly.
  let found:Row|undefined;
  for(const delay of [0,2000,4000]){if(delay)await new Promise(resolve=>setTimeout(resolve,delay));found=await audience(advertiserId,audienceId);if(found)break;}
  return {confirmed:Boolean(found&&found.name===name&&found.is_creator!==false),audienceId,
   audience:found?{audience_id:found.audience_id,name:found.name,type:found.type,is_valid:found.is_valid,cover_num:found.cover_num,calculate_type:found.calculate_type,is_creator:found.is_creator,msg:found.msg,error_msg:found.error_msg,lookalike_spec:found.lookalike_spec}:null};
 };
 const audienceName=z.string().trim().min(1).max(128).describe('Exact audience name, 128 characters at most.');
 const retention=z.number().int().min(1).max(365).optional().describe('Fixed lifetime in days from creation, 1 to 365. Omitted: TikTok keeps the audience 365 days after its last use or change.');
 register('tiktok_upload_audience_file','Upload customer emails and phones (hashed by the server) or their digests to this advertiser as one TikTok customer file and return its file_path for tiktok_create_audience_from_file. Creates no audience. When every person has both digests the file uses MULTIPLE_TYPES (email_SHA256 and phone_SHA256 columns).',{
  members:hashedMembers('in E.164 with its leading + and country code, for example +15550100000',10000),
 },a=>{
  const people=toDigests(a.members);
  const both=people.every(m=>m.emailSha256&&m.phoneSha256),emails=people.every(m=>m.emailSha256&&!m.phoneSha256),phones=people.every(m=>!m.emailSha256&&m.phoneSha256);
  if(!both&&!emails&&!phones)throw new Error('Give every person the same identifiers: email and phone, email only or phone only. One file holds one layout.');
  const calculateType=both?'MULTIPLE_TYPES':emails?'EMAIL_SHA256':'PHONE_SHA256';
  const lines=both?['email_SHA256,phone_SHA256',...people.map(m=>`${m.emailSha256},${m.phoneSha256}`)]:people.map(m=>String(m.emailSha256??m.phoneSha256));
  const bytes=new TextEncoder().encode(lines.join('\n')+'\n');
  const signature=createHash('md5').update(bytes).digest('hex');
  return {path:'dmp/custom_audience/file/upload/',payload:{calculate_type:calculateType,file_signature:signature},file:{field:'file',name:`audience-${signature.slice(0,12)}.csv`,bytes,mime:'text/csv'},
   verify:async data=>({confirmed:typeof data?.file_path==='string'&&data.file_path.length>0,filePath:data?.file_path??null,calculateType,...memberCounts(people)})};
 });
 register('tiktok_create_audience_from_file','Create a TikTok customer file audience in this advertiser from the file_path values of tiktok_upload_audience_file. TikTok matches it within 48 hours; an ad group can use it once it is valid and large enough. Include it with audience_ids or exclude it with excluded_audience_ids on an ad group.',{
  name:audienceName,
  filePaths:z.array(z.string().trim().min(1).max(200)).min(1).max(50).describe('file_path values returned by tiktok_upload_audience_file for this same advertiser.'),
  calculateType:z.enum(['EMAIL_SHA256','PHONE_SHA256','MULTIPLE_TYPES']).describe('The calculateType returned with these files; every file must share it.'),
  retentionInDays:retention,
 },a=>({path:'dmp/custom_audience/create/',payload:{custom_audience_name:a.name,file_paths:a.filePaths,calculate_type:a.calculateType,...(a.retentionInDays?{retention_in_days:a.retentionInDays}:{})},verify:data=>audienceReadback(a.advertiserId,data?.custom_audience_id,a.name)}));
 const lookback=z.union([z.literal(7),z.literal(14),z.literal(30),z.literal(60),z.literal(90),z.literal(180)]).describe('Lookback window in days: 7, 14, 30, 60, 90 or 180.');
 const ruleSet=z.object({
  operator:z.literal('OR').describe('Rules combine with OR.'),
  rules:z.array(z.object({
   event_source_ids:z.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)).min(1).max(50).optional().describe('Pixel IDs (PIXEL), ad group IDs (ENGAGEMENT), app IDs (APP), post or live IDs, core user IDs (BUSINESS_ACCOUNT), shop or offline event set IDs. Omit for LEAD_GENERATION.'),
   retention_days:lookback,
   filter_set:z.object({operator:z.literal('OR'),filters:z.array(z.object({
    field:z.literal('EVENT'),operator:z.literal('EQ'),
    value:z.string().trim().min(1).max(100).describe('Native event, for example PAGE BROWSE or COMPLETE PAYMENT (pixel), CLICK or PLAY 6S (ad engagement).'),
    parameter_filters:z.array(json).max(11).optional().describe('Optional URL keyword (field URL) and pixel parameter filters: field, operator and the value TikTok documents.'),
   }).strict()).length(1)}).strict(),
  }).strict()).min(1).max(10),
 }).strict();
 const ruleTypes=['PIXEL','ENGAGEMENT','APP','LEAD_GENERATION','BUSINESS_ACCOUNT','TIKTOK_SHOP','OFFLINE','ENGAGEMENT_ORGANIC_VIDEO','ENGAGEMENT_LIVE_VIDEO'] as const;
 register('tiktok_create_rule_audience','Create a TikTok audience from rules: website visitors of a pixel (PIXEL), people who engaged with ad groups (ENGAGEMENT), app, lead form, business account, shop or offline activity. TikTok builds it within 48 hours. Include it with audience_ids or exclude it with excluded_audience_ids on an ad group.',{
  name:audienceName,
  audienceType:z.enum(ruleTypes).describe('Native audience_type.'),
  ruleSpec:z.object({inclusion_rule_set:ruleSet,exclusion_rule_set:ruleSet.optional()}).strict().describe('Native rule_spec: people matching an inclusion rule, minus those matching an exclusion rule.'),
  isAutoRefresh:z.boolean().optional().describe('Refresh daily with the lookback window. TikTok default: true.'),
  retentionInDays:retention,
  identityId:z.string().min(1).max(64).optional().describe('Required for ENGAGEMENT_ORGANIC_VIDEO and ENGAGEMENT_LIVE_VIDEO.'),
  identityType:z.enum(['TT_USER','BC_AUTH_TT']).optional().describe('Required for ENGAGEMENT_ORGANIC_VIDEO and ENGAGEMENT_LIVE_VIDEO.'),
  identityAuthorizedBcId:z.string().regex(/^\d+$/).optional().describe('Business Center ID, required with BC_AUTH_TT.'),
 },a=>{
  const sets=[a.ruleSpec.inclusion_rule_set,a.ruleSpec.exclusion_rule_set].filter(Boolean) as Row[];
  const rules:Row[]=sets.flatMap(s=>s.rules);
  if(a.audienceType==='LEAD_GENERATION'&&rules.some(r=>r.event_source_ids))throw new Error('A LEAD_GENERATION audience takes no event_source_ids.');
  if(!['ENGAGEMENT','LEAD_GENERATION'].includes(a.audienceType)&&rules.some(r=>!r.event_source_ids?.length))throw new Error(`Each ${a.audienceType} rule needs its event_source_ids.`);
  if(['ENGAGEMENT_ORGANIC_VIDEO','ENGAGEMENT_LIVE_VIDEO'].includes(a.audienceType)){
   if(!a.identityId||!a.identityType)throw new Error('Organic and live engagement audiences need identityId and identityType.');
   if(rules.some(r=>![7,14,30].includes(r.retention_days)||r.event_source_ids.length>10))throw new Error('Organic and live engagement rules look back 7, 14 or 30 days over at most 10 posts or lives.');
  }
  if(a.identityType==='BC_AUTH_TT'&&!a.identityAuthorizedBcId)throw new Error('BC_AUTH_TT needs identityAuthorizedBcId.');
  const sources=[...new Set(rules.flatMap(r=>r.event_source_ids??[]))] as string[];
  return {path:'dmp/custom_audience/rule/create/',payload:{custom_audience_name:a.name,audience_type:a.audienceType,rule_spec:a.ruleSpec,
   ...(a.isAutoRefresh!==undefined?{is_auto_refresh:a.isAutoRefresh}:{}),...(a.retentionInDays?{retention_in_days:a.retentionInDays}:{}),
   ...(a.identityId?{identity_id:a.identityId,identity_type:a.identityType}:{}),...(a.identityAuthorizedBcId?{identity_authorized_bc_id:a.identityAuthorizedBcId}:{})},
   scope:async()=>{
    // Pixels and ad groups are checked in this advertiser; other sources are checked by TikTok.
    if(a.audienceType==='PIXEL')for(const pixelId of sources)if(!await pixel(a.advertiserId,pixelId))throw new Error(`Pixel ${pixelId} does not belong to the selected advertiser. Nothing was changed.`);
    if(a.audienceType==='ENGAGEMENT')for(const groupId of sources){
     try{await api.entity(a.advertiserId,'adgroup',groupId);}catch{await api.entity(a.advertiserId,'adgroup',groupId,true);}
    }
   },
   verify:data=>audienceReadback(a.advertiserId,data?.custom_audience_id,a.name)};
 });
 register('tiktok_create_lookalike_audience','Create a TikTok lookalike audience from a source audience of this advertiser: at least 100 people and not itself a lookalike. TikTok builds it within 48 hours. Include it with audience_ids or exclude it with excluded_audience_ids on an ad group.',{
  name:audienceName,
  sourceAudienceId:id.describe('Source audience ID in this advertiser (customer file or rule audience).'),
  includeSource:z.boolean().describe('Whether the lookalike also contains the source audience.'),
  mobileOs:z.enum(['ALL','ANDROID','IOS']).describe('Devices of the lookalike.'),
  placements:z.array(z.string().regex(/^[A-Za-z][A-Za-z &]{1,39}$/)).min(1).max(3).describe('Native placements, for example ["TikTok"]; TikTok also documents Pangle.'),
  locationIds:z.array(z.string().regex(/^[A-Z]{2}$/)).min(1).max(40).describe('Lookalike country codes, for example ["FR"].'),
  audienceSize:z.enum(['NARROW','BALANCED','BROAD']).describe('Similarity against reach.'),
 },a=>({path:'dmp/custom_audience/lookalike/create/',payload:{custom_audience_name:a.name,lookalike_spec:{source_audience_id:a.sourceAudienceId,include_source:a.includeSource,mobile_os:a.mobileOs,placements:a.placements,location_ids:a.locationIds,audience_size:a.audienceSize}},
  scope:async()=>{
   const source=await audience(a.advertiserId,a.sourceAudienceId);
   if(!source)throw new Error('The source audience is not available to the selected advertiser. Nothing was changed.');
   if(/lookalike/i.test(String(source.type??'')))throw new Error('A lookalike cannot be the source of another lookalike. Nothing was changed.');
  },
  verify:data=>audienceReadback(a.advertiserId,data?.custom_audience_id,a.name)}));
 for(const smart of [false,true])for(const level of ['campaign','adgroup','ad'] as const)for(const create of [true,false]){
  const cap=level==='adgroup'?'Adgroup':level==='campaign'?'Campaign':'Ad';
  const model=`${smart?'SmartPlus':''}${cap}${create?'Create':'Update'}Body`;
  const name=smart?`tiktok_${create?'create':'update'}_smart_plus_${level}`:level==='campaign'?`tiktok_${create?'create_campaign_advanced':'update_campaign_configuration'}`:level==='adgroup'?`tiktok_${create?'create_adgroup':'update_adgroup_configuration'}`:`tiktok_${create?'create_ads':'update_ads'}`;
  const configSchema=modelSchema(model);
  register(name,`${create?'Create DISABLED':'Update'} ${smart?'upgraded Smart+':'classic'} TikTok ${level==='ad'?'ads (video, image, carousel or authorized Spark content)':level}. ${create?'No option to launch active.':'Status is unchanged.'} Native objective/format eligibility is enforced by TikTok.`,{configuration:capped(model,configSchema).describe('Native TikTok settings. Use tiktok_get_write_context before edits. Advertiser and status fields are controlled separately. Read the schema rather than guessing parameters.'),currency},a=>{
   const p:Row=structuredClone(a.configuration);
   if(smart&&create&&level==='campaign'){
    if(p.objective_type==='WEB_CONVERSIONS'&&!['WEBSITE','APP','WEB_AND_APP'].includes(p.sales_destination))throw new Error('Smart+ WEB_CONVERSIONS requires sales_destination: WEBSITE, APP or WEB_AND_APP.');
    if(p.objective_type==='APP_PROMOTION'&&!['APP_INSTALL','APP_RETARGETING','MINIS'].includes(p.app_promotion_type))throw new Error('Smart+ APP_PROMOTION requires app_promotion_type.');
    p.budget_optimize_on??=true;
    p.budget_mode??=p.budget_optimize_on?'BUDGET_MODE_DYNAMIC_DAILY_BUDGET':'BUDGET_MODE_INFINITE';
    if(p.is_search_campaign&&p.budget_optimize_on)throw new Error('Upgraded Smart+ Search requires budget_optimize_on:false and TikTok allowlisting.');
    const allowed=p.budget_optimize_on?['BUDGET_MODE_DYNAMIC_DAILY_BUDGET','BUDGET_MODE_TOTAL']:['BUDGET_MODE_INFINITE','BUDGET_MODE_DAY','BUDGET_MODE_TOTAL'];
    if(!allowed.includes(p.budget_mode))throw new Error('Budget mode is incompatible with the Smart+ CBO setting.');
    if(p.budget_mode!=='BUDGET_MODE_INFINITE'&&!(p.budget>0))throw new Error('An explicit positive Smart+ budget is required for this budget mode.');
   }
   if(!smart&&create&&level==='campaign')assertLegacyFlowOpen(p,'This campaign');
   if(smart&&level==='adgroup')smartPlusTargeting(p);
   // The schema promises these defaults; TikTok refuses a classic campaign without budget_mode ("Missing data for required field").
   if(!smart&&create&&level==='campaign')p.budget_mode??=p.budget_optimize_on?'BUDGET_MODE_DYNAMIC_DAILY_BUDGET':'BUDGET_MODE_INFINITE';
   // TikTok refuses a website ad group without promotion_type ("Invalid value for promotion_type").
   if(!smart&&create&&level==='adgroup'&&p.promotion_type==null&&p.app_id==null&&['CLICK','CONVERT','VALUE'].includes(p.optimization_goal))p.promotion_type='WEBSITE';
   // Without bid_type TikTok reads a custom bid with no amount ("Your target cost per result must be €0.00 or more"); lowest cost is the default.
   // A zero bid is no bid: TikTok refuses bid_price 0 the same way.
   if(!smart&&create&&level==='adgroup'&&p.bid_type==null&&bidKeys.every(k=>p[k]==null||Number(p[k])===0)){p.bid_type='BID_TYPE_NO_BID';for(const k of bidKeys)if(p[k]!=null)delete p[k];}
   validateSettings(p,a,create,level);
   if(create){if(level==='ad'&&!smart)p.creatives=p.creatives.map((x:Row)=>({...x,operation_status:'DISABLE'}));else p.operation_status='DISABLE';}
   if(!create&&level==='ad'&&!smart)p.patch_update=true;
   const nativeId=level==='campaign'?p.campaign_id:level==='adgroup'?p.adgroup_id:smart?p.smart_plus_ad_id:p.ad_id;
   return {path:`${smart?'smart_plus/':''}${level}/${create?'create':'update'}/`,payload:p,scope:async()=>{
    // TikTok refuses a classic video ad without a cover image ("You must upload an image"). As Ads Manager
    // does, the video's own cover is uploaded and used when none is given.
    if(create&&level==='ad'&&!smart)for(const cr of p.creatives as Row[]){
     if(cr.ad_format!=='SINGLE_VIDEO'||!cr.video_id||cr.tiktok_item_id||(Array.isArray(cr.image_ids)&&cr.image_ids.length))continue;
     const info=await api.call('file/video/ad/info/','GET',{advertiser_id:a.advertiserId,video_ids:[cr.video_id]});
     const url=((info.data?.list??[]) as Row[]).find(v=>String(v.video_id)===String(cr.video_id))?.video_cover_url;
     // TikTok gives the cover of a library video as http://; TikTok fetches it itself.
     if(typeof url!=='string'||!/^https?:\/\//.test(url))throw new Error(`TikTok gives no cover for video ${cr.video_id}. Add image_ids with a still of the video (tiktok_upload_ad_image).`);
     const up=await api.call('file/image/ad/upload/','POST',{advertiser_id:a.advertiserId,upload_type:'UPLOAD_BY_URL',image_url:url,file_name:`cover ${cr.video_id} ${Date.now()}`});
     const imageId=(Array.isArray(up.data)?up.data[0]:up.data)?.image_id;
     if(typeof imageId!=='string'||!imageId)throw new Error(`TikTok did not return the cover image of video ${cr.video_id}. Add image_ids with a still of the video (tiktok_upload_ad_image).`);
     cr.image_ids=[imageId];
    }
    // An ad group refuses a pixel named by its code: "pixel_id: ... is not a valid integer string".
    // The code is read as its pixel_id before the POST.
    if(level==='adgroup'&&p.pixel_id!=null&&!/^\d+$/.test(String(p.pixel_id)))p.pixel_id=await pixelIdOf(a.advertiserId,String(p.pixel_id));
    if(p.campaign_id){const parent=await api.entity(a.advertiserId,'campaign',p.campaign_id,smart);if(!smart&&create&&level==='adgroup')assertLegacyFlowOpen(parent,`Campaign ${p.campaign_id}`);if(level==='adgroup'){
     if(p.budget_mode&&parent.budget_mode==='BUDGET_MODE_DAY'&&p.budget_mode==='BUDGET_MODE_TOTAL')throw new Error('A daily-budget campaign requires daily-budget ad groups.');
     if(parent.budget_optimize_on&&Number(p.budget)>0)throw new Error('Campaign budget optimization is enabled; omit the ad group budget.');
     if(create&&!parent.budget_optimize_on&&!(Number(p.budget)>0))throw new Error('An ad group budget is required when the campaign does not own its budget.');
    }}
    if(p.adgroup_id){const group=await api.entity(a.advertiserId,'adgroup',p.adgroup_id,smart);
     if(!smart&&create&&level==='ad'&&legacyCutoffPassed()&&group.campaign_id!=null)assertLegacyFlowOpen(await api.entity(a.advertiserId,'campaign',String(group.campaign_id),false),`Campaign ${group.campaign_id}`);
     if(!create&&level==='adgroup'){
      if(p.budget!==undefined||p.budget_mode!==undefined){const parent=await api.entity(a.advertiserId,'campaign',String(group.campaign_id),smart);if(parent.budget_optimize_on)throw new Error('Campaign budget optimization is enabled; edit the campaign budget instead.');if(parent.budget_mode==='BUDGET_MODE_DAY'&&p.budget_mode==='BUDGET_MODE_TOTAL')throw new Error('A daily-budget campaign requires daily-budget ad groups.');}
      const merged={...group,...p};if(merged.schedule_start_time&&merged.schedule_end_time&&merged.schedule_end_time<=merged.schedule_start_time)throw new Error('Resulting end time must follow the existing start time.');
      if(merged.schedule_type==='SCHEDULE_START_END'&&!merged.schedule_end_time)throw new Error('SCHEDULE_START_END requires an end time.');
      if(merged.budget_mode==='BUDGET_MODE_TOTAL'&&(!merged.schedule_end_time||merged.schedule_type!=='SCHEDULE_START_END'))throw new Error('An ad group lifetime budget requires a bounded SCHEDULE_START_END.');
      if(merged.bid_type==='BID_TYPE_NO_BID'&&Number(merged.bid_price)>0)throw new Error('Automatic bidding cannot retain a bid price.');
      if(p.targeting_spec){const mergedTarget={...group.targeting_spec,...p.targeting_spec};const excluded=new Set(mergedTarget.excluded_audience_ids??[]);if((mergedTarget.audience_ids??[]).some((id:string)=>excluded.has(id)))throw new Error('The resulting audience cannot be included and excluded.');}
      else if(p.audience_ids||p.excluded_audience_ids){const excluded=new Set(merged.excluded_audience_ids??[]);if((merged.audience_ids??[]).some((id:string)=>excluded.has(id)))throw new Error('The resulting audience cannot be included and excluded.');}}
    }
    if(!create&&level==='ad')for(const adId of smart?[p.smart_plus_ad_id]:(p.creatives||[]).map((x:Row)=>x.ad_id)){
     if(!adId)throw new Error('Every updated creative needs its ad_id.');const ad=await api.entity(a.advertiserId,'ad',adId,smart);if(p.adgroup_id&&String(ad.adgroup_id)!==p.adgroup_id)throw new Error('Ad does not belong to the declared ad group.');
    }
   },verify:async(data:Row)=>{
    const ids=create?(level==='ad'&&!smart?data.ad_ids:[data[`${smart&&level==='ad'?'smart_plus_ad':level}_id`]]):(nativeId?[nativeId]:(p.creatives||[]).map((x:Row)=>x.ad_id));
    if(!ids?.length||ids.some((v:unknown)=>!v))return {confirmed:false,message:'No readable object ID returned. Reconcile the advertiser before retrying.'};
    // Every returned ID is read back (batched GETs) and the step is confirmed only when all of them are: one call creates up to 20 ads.
    const rows=await api.entities(a.advertiserId,level,ids.map(String),smart,create),entities:Row[]=rows.filter(Boolean),missing=ids.map(String).filter((_:string,i:number)=>!rows[i]);
    const short=create&&level==='ad'&&!smart&&ids.length!==p.creatives.length;
    const notApplied=level==='ad'?[]:Object.entries(p).filter(([,v])=>typeof v==='boolean').flatMap(([k,v])=>entities.filter(x=>typeof x[k]==='boolean'&&x[k]!==v).map(x=>({id:String(x[`${level}_id`]??''),field:k,sent:v,readBack:x[k]})));
    return {confirmed:!missing.length&&!short&&!notApplied.length&&(!create||entities.every(x=>x.operation_status==='DISABLE')),checked:entities.length,total:ids.length,entities,
     ...(notApplied.length?{notApplied,message:`TikTok accepted the call but did not apply ${notApplied.map(n=>n.field).join(', ')}: the read-back still shows the old value. Change it again on its own, or check it in Ads Manager.`}:{}),
     ...(missing.length?{missing,message:`${missing.length} of ${ids.length} objects were not read back. Reconcile these IDs before continuing; do not recreate them.`}:short?{message:`TikTok returned ${ids.length} ad IDs for ${p.creatives.length} creatives. Reconcile the ad group before continuing; do not recreate them.`}:{})};
   }};
  });
 }
 for(const smart of [false,true])for(const level of ['campaign','adgroup','ad'] as const){
  if(!smart&&level!=='ad')continue;
  register(`tiktok_update_${smart?'smart_plus_':''}${level}_status`,`Pause or reactivate exactly one ${smart?'Smart+':'classic'} ${level}.`,{entityId:id,status:z.enum(['ENABLE','DISABLE']).describe('ENABLE reactivates; DISABLE pauses. No deletion.')},a=>({path:`${smart?'smart_plus/':''}${level}/status/update/`,payload:{[`${smart&&level==='ad'?'smart_plus_ad':level}_ids`]:[a.entityId],operation_status:a.status},scope:async()=>{await api.entity(a.advertiserId,level,a.entityId,smart);},verify:()=>api.entity(a.advertiserId,level,a.entityId,smart)}));
 }
 // TikTok deletes through the status endpoints, operation_status DELETE (/campaign/status/update/,
 // /adgroup/status/update/, /ad/status/update/ and their smart_plus/ twins, Business API v1.3):
 // permanent, TikTok restores nothing. Explicit tools only; the
 // status tools above keep ENABLE and DISABLE.
 // A deleted object keeps operation_status DISABLE; TikTok says it in secondary_status (CAMPAIGN_STATUS_DELETE,
 // or ADGROUP_STATUS_CAMPAIGN_DELETE under a deleted campaign).
 const deleted=(row:Row)=>row.operation_status==='DELETE'||/(^|_)DELETE$/.test(String(row.secondary_status??''));
 for(const level of ['campaign','adgroup','ad'] as const)register(`tiktok_delete_${level}`,`Delete exactly one TikTok ${level==='adgroup'?'ad group':level} of this advertiser (operation_status DELETE). TikTok cannot restore it${level==='ad'?'':' and deletes what it contains'}; pausing (DISABLE) is the reversible choice. Ownership is read first. Apply only after the person explicitly asked for this deletion.`,{entityId:id,smartPlus:z.boolean().default(false).describe(`True for an upgraded Smart+ ${level}${level==='ad'?' (its smart_plus_ad_id)':''}; false for a classic one.`)},a=>{
  const smart=Boolean(a.smartPlus),key=`${smart&&level==='ad'?'smart_plus_ad':level}_ids`;
  return {path:`${smart?'smart_plus/':''}${level}/status/update/`,payload:{[key]:[a.entityId],operation_status:'DELETE'},
   scope:async()=>{const current=await api.entity(a.advertiserId,level,a.entityId,smart);if(deleted(current))throw new Error(`This ${level} is already deleted. Nothing was sent.`);},
   // Deleted objects leave the STATUS_ALL listing that entity() reads.
   verify:async()=>{const[row]=await api.entities(a.advertiserId,level,[String(a.entityId)],smart);return {confirmed:!row||deleted(row),...(row?{operation_status:row.operation_status,...(row.secondary_status?{secondary_status:row.secondary_status}:{})}:{listed:false})};}};
 });
 register('tiktok_update_smart_plus_material_status','Pause or reactivate selected creative materials inside one upgraded Smart+ ad. Parent campaign, ad group and ad statuses are unchanged; the shared library asset is not modified.',{
  smartPlusAdId:id.describe('The parent smart_plus_ad_id, not the generated creative/ad ID.'),
  materialIds:z.array(id).min(1).max(20).refine(v=>new Set(v).size===v.length,'Material IDs must be unique.').describe('Exact ad_material_ids from this ad creative_list; never video_id, image ID or smart_plus_creative_id.'),
  status:z.enum(['ENABLE','DISABLE']).describe('ENABLE enables these materials only; it does not activate paused parents. DISABLE pauses them.')
 },a=>({
  path:'smart_plus/ad/material_status/update/',payload:{smart_plus_ad_id:a.smartPlusAdId,ad_material_ids:a.materialIds,operation_status:a.status},
  scope:async()=>{const ad=await api.entity(a.advertiserId,'ad',a.smartPlusAdId,true);const own=new Set((ad.creative_list||[]).map((x:Row)=>String(x.ad_material_id)));if(a.materialIds.some((v:string)=>!own.has(v)))throw new Error('Every material must belong to the selected Smart+ ad. Nothing was changed.');},
  verify:async()=>{const ad=await api.entity(a.advertiserId,'ad',a.smartPlusAdId,true);const materials=(ad.creative_list||[]).filter((x:Row)=>a.materialIds.includes(String(x.ad_material_id)));return {confirmed:materials.length===a.materialIds.length&&materials.every((x:Row)=>x.material_operation_status===a.status),checked:materials.length,total:a.materialIds.length,smartPlusAdId:a.smartPlusAdId,parentAdStatus:ad.operation_status,materials:materials.map((x:Row)=>({ad_material_id:x.ad_material_id,material_operation_status:x.material_operation_status}))};}
 }));
 for(const level of ['campaign','adgroup','ad'] as const)register(`tiktok_rename_${level}`,`Rename one classic TikTok ${level}. Does not change its budget, creative content or status.`,{entityId:id,name:z.string().trim().min(1).max(100).describe('Exact new business name.')},a=>{
  const p:Row=level==='ad'?{creatives:[{ad_id:a.entityId,ad_name:a.name}],patch_update:true}:{[`${level}_id`]:a.entityId,[`${level}_name`]:a.name};
  return {path:`${level}/update/`,payload:p,scope:async()=>{const current=await api.entity(a.advertiserId,level,a.entityId);if(level==='ad')p.adgroup_id=String(current.adgroup_id);},verify:()=>api.entity(a.advertiserId,level,a.entityId)};
 });
 // Only Business Center ad accounts, renamed by a Business Center admin; TikTok refuses the others.
 register('tiktok_rename_advertiser','Rename the TikTok ad account (advertiser) itself. Works for ad accounts created in a Business Center, by a Business Center admin. Does not change billing, company details or delivery.',{name:z.string().trim().min(1).max(255).describe('Exact new ad account name.')},a=>({
  path:'advertiser/update/',payload:{advertiser_name:a.name},verify:async()=>{const account=await api.info(a.advertiserId);return {confirmed:account.name===a.name,name:account.name};}
 }));
 for(const kind of ['image','video'] as const)register(`tiktok_upload_ad_${kind}`,`Import a ${kind} from a public HTTPS media URL or base64 file (up to 5 MiB). A single returned media ID is exposed at media.id, with the native receipt preserved in result. TikTok may process it asynchronously; acceptance is not proof the media is ready.`,{
  fileUrl:z.string().url().startsWith('https://').optional().describe('Public URL of the actual media file, not a landing page. Mutually exclusive with bytesBase64.'),
  bytesBase64:z.string().min(4).max(7_000_000).regex(/^[A-Za-z0-9+/]+={0,2}$/).optional().describe('Base64 media bytes without a data-URL prefix. Maximum decoded 5 MiB. The required file checksum is calculated automatically; bytes never appear in previews.'),
  fileName:z.string().min(1).max(100).describe('Advertiser-unique uploaded filename including extension, separate from the business ad name. Prefer a stable upload UUID suffix; preserve it on retries. If the material already exists, resolve and reuse its owned native ID instead of uploading the same filename again.'),
 },a=>{
  if(Number(!!a.fileUrl)+Number(!!a.bytesBase64)!==1)throw new Error('Supply exactly one of fileUrl or bytesBase64.');
  if(a.fileUrl)return {path:`file/${kind}/ad/upload/`,mediaKind:kind,payload:{upload_type:'UPLOAD_BY_URL',file_name:a.fileName,[`${kind}_url`]:a.fileUrl}};
  let bytes:Uint8Array;try{bytes=Uint8Array.from(atob(a.bytesBase64),c=>c.charCodeAt(0));}catch{throw new Error('Invalid base64 file.');}
  if(bytes.length>5*1024*1024)throw new Error('File exceeds 5 MiB. Use a public media URL for larger files.');
  const signature=createHash('md5').update(bytes).digest('hex');
  return {path:`file/${kind}/ad/upload/`,mediaKind:kind,payload:{upload_type:'UPLOAD_BY_FILE',file_name:a.fileName,[`${kind}_signature`]:signature},file:{field:`${kind}_file`,name:a.fileName,bytes,mime:kind==='video'?'video/mp4':a.fileName.toLowerCase().endsWith('.png')?'image/png':'image/jpeg'}};
 });
}
