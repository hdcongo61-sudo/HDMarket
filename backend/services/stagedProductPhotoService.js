import crypto from 'crypto';
import StagedProductPhoto from '../models/stagedProductPhotoModel.js';
import Product from '../models/productModel.js';
import {getCloudinaryFolder,uploadToCloudinary,destroyCloudinaryAsset} from '../utils/cloudinaryUploader.js';
import imageStudioService from './imageStudioService.js';
export const STAGED_PHOTO_MAX_BYTES=15*1024*1024;
const RETENTION_MS=7*24*60*60*1000, UPLOAD_LEASE_MS=10*60*1000;
const later=ms=>new Date(Date.now()+ms);
const digestOf=data=>crypto.createHash('sha256').update(data).digest('hex');
const fail=(status,message,code)=>Object.assign(new Error(message),{status,code});
export const validateStageKey=key=>typeof key==='string'&&/^[a-f0-9]{32}$/.test(key);
export const stageId=({userId,countryId,key})=>digestOf(`${userId}:${countryId}:${key}`);
const identity=scope=>{
  if(!scope.userId||!scope.countryId||!validateStageKey(scope.key))throw fail(400,'Identifiant photo invalide.','PHOTO_STAGE_INVALID');
  return {_id:stageId(scope),user:scope.userId,countryId:scope.countryId,key:scope.key};
};
export function isSupportedStageImage(file){
  const b=file?.buffer;
  if(!Buffer.isBuffer(b)||b.length<24||b.length>STAGED_PHOTO_MAX_BYTES)return false;
  switch(file.mimetype){
    case 'image/jpeg':return b[0]===255&&b[1]===216&&b[2]===255;
    case 'image/png':return b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    case 'image/webp':return b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';
    case 'image/avif':case 'image/heic':case 'image/heif':
      return b.toString('ascii',4,8)==='ftyp'&&/^(?:avif|avis|heic|heix|hevc|heim|heis|mif1|msf1)$/.test(b.toString('ascii',8,12));
    default:return false;
  }
}
const readyRecord=filter=>StagedProductPhoto.findOneAndUpdate({...filter,state:{$in:['ready','attached']},url:{$exists:true}},{$set:{leaseUntil:later(RETENTION_MS)}},{new:true});
export async function findStagedPhoto(scope){return readyRecord(identity(scope));}
export async function stageProductPhoto(scope,file){
  const id=identity(scope);
  if(!isSupportedStageImage(file))throw fail(422,'Photo invalide ou supérieure à 15 Mo.','PHOTO_STAGE_INVALID_FILE');
  const digest=digestOf(file.buffer), folder=getCloudinaryFolder(['products','staged']), publicId=`${folder}/${id._id}`;
  let existing=await StagedProductPhoto.findOne(id);
  if(existing&&existing.digest!==digest)throw fail(409,'Une nouvelle version de la photo doit utiliser un nouvel identifiant.','PHOTO_STAGE_CONTENT_CHANGED');
  if(existing&&['ready','attached'].includes(existing.state)){const ready=await readyRecord({...id,digest});if(ready)return ready;}
  const leaseToken=crypto.randomUUID();let claim;
  if(!existing){
    if(await StagedProductPhoto.countDocuments({user:id.user,countryId:id.countryId,state:{$ne:'attached'}})>=80)throw fail(429,'Trop de photos provisoires. Réessayez plus tard.','PHOTO_STAGE_LIMIT');
    try{claim=await StagedProductPhoto.create({...id,digest,publicId,state:'uploading',leaseToken,leaseUntil:later(UPLOAD_LEASE_MS)});}
    catch(err){if(err?.code!==11000)throw err;existing=await StagedProductPhoto.findOne(id);}
  }
  if(!claim&&existing?.digest===digest){
    claim=await StagedProductPhoto.findOneAndUpdate({...id,digest,state:'uploading',leaseUntil:{$lte:new Date()}},{$set:{leaseToken,leaseUntil:later(UPLOAD_LEASE_MS)}},{new:true});
    if(!claim){const ready=await readyRecord({...id,digest});if(ready)return ready;}
  }
  if(!claim)throw fail(409,'Envoi déjà en cours. Réessayez dans un instant.','PHOTO_STAGE_BUSY');
  try{
    const result=await uploadToCloudinary({buffer:file.buffer,folder,resourceType:'image',options:{public_id:id._id,overwrite:true,timeout:120000,transformation:[{width:1600,height:1600,crop:'limit'},{quality:'auto:good',fetch_format:'auto',flags:'progressive'}]}});
    const url=result.secure_url||result.url;
    if(!url||result.public_id!==publicId||!(result.width>0&&result.height>0))throw fail(502,'La photo n’a pas pu être vérifiée.','PHOTO_STAGE_PROVIDER_INVALID');
    const ready=await StagedProductPhoto.findOneAndUpdate({...id,digest,state:'uploading',leaseToken},{$set:{state:'ready',url,width:result.width,height:result.height,editedCompliant:imageStudioService.analyze(file).compliance?.status!=='blocked',leaseUntil:later(RETENTION_MS)},$unset:{leaseToken:1}},{new:true});
    if(!ready)throw fail(409,'Réessayez l’envoi de cette photo.','PHOTO_STAGE_BUSY');return ready;
  }catch(err){
    await StagedProductPhoto.updateOne({...id,state:'uploading',leaseToken},{$set:{leaseUntil:new Date()},$unset:{leaseToken:1}}).catch(()=>{});
    if(err.status)throw err;throw fail(502,'L’envoi de la photo a échoué. Réessayez.','PHOTO_STAGE_UPLOAD_FAILED');
  }
}
export function parseStagedKeys(raw){
  if(raw===undefined)return[];let keys;try{keys=Array.isArray(raw)?raw:JSON.parse(raw);}catch{keys=null;}
  if(!Array.isArray(keys)||keys.length>20||!keys.every(validateStageKey)||new Set(keys).size!==keys.length)throw fail(400,'Références photos invalides.','PHOTO_STAGE_INVALID');
  return keys;
}
export async function resolveStagedPhotos({userId,countryId,keys,edited=false,photos}){
  const records=[];
  for(const key of keys){
    const record=await findStagedPhoto({userId,countryId,key});
    if(!record||(edited&&!record.editedCompliant))throw fail(409,'Une photo est manquante ou non conforme. Relancez son envoi.','PHOTO_STAGE_MISSING');
    photos?.record({url:record.url,width:record.width,height:record.height});records.push(record);
  }return records;
}
export async function markPhotosAttached(records){
  if(!records.length)return;
  await StagedProductPhoto.updateMany({_id:{$in:records.map(r=>r._id)},state:'ready'},{$set:{state:'attached'}}).catch(error=>console.warn('[staged-photos] attach bookkeeping:',error?.message));
}
// Attached photos never expire. If saving a product succeeded but its receipt
// was not marked, check the real product reference before destroying anything.
export async function cleanupStagedProductPhotos(){
  const stale=new Date(Date.now()-RETENTION_MS);
  const candidates=await StagedProductPhoto.find({$or:[{state:{$in:['ready','deleting']},leaseUntil:{$lte:new Date()}},{state:'uploading',leaseUntil:{$lte:stale}}]}).select('_id state leaseUntil').sort({leaseUntil:1}).limit(50).lean();
  for(const candidate of candidates){
    const record=await StagedProductPhoto.findOneAndUpdate({_id:candidate._id,state:candidate.state,leaseUntil:candidate.leaseUntil},{$set:{state:'deleting',leaseUntil:later(3600000)}},{new:true});
    if(!record)continue;
    try{
      if(record.url&&await Product.exists({images:record.url}))await StagedProductPhoto.updateOne({_id:record._id,state:'deleting'},{$set:{state:'attached'}});
      else{
        const result=await destroyCloudinaryAsset(record.publicId,{resourceType:'image'});
        if(!['ok','not found'].includes(result?.result))throw new Error('Provider delete not confirmed');
        await StagedProductPhoto.deleteOne({_id:record._id,state:'deleting'});
      }
    }catch(err){console.warn('[staged-photos] cleanup deferred:',err?.message);}
  }
}
