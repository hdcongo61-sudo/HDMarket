import {ensureDefaultCountry} from '../services/countryService.js';
import {findStagedPhoto,stageProductPhoto,validateStageKey} from '../services/stagedProductPhotoService.js';
import {getRestrictionMessage,isRestricted} from '../utils/restrictionCheck.js';
import {isCloudinaryConfigured} from '../utils/cloudinaryUploader.js';
const controller=operation=>async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  try{
    if(!validateStageKey(req.params.key))return res.status(400).json({message:'Identifiant photo invalide.'});
    if(isRestricted(req.user,'canUploadImages'))return res.status(403).json({message:getRestrictionMessage('canUploadImages')});
    const countryId=req.user.countryId||(await ensureDefaultCountry())._id;
    if(!countryId||(req.countryContext?.countryId&&String(countryId)!==String(req.countryContext.countryId)))return res.status(403).json({message:'Le marché de cette photo ne correspond pas à votre compte.'});
    const scope={userId:req.user.id||req.user._id,countryId,key:req.params.key};
    if(operation==='upload'&&!isCloudinaryConfigured())return res.status(503).json({message:'Service photo temporairement indisponible.'});
    const record=operation==='upload'?await stageProductPhoto(scope,req.file):await findStagedPhoto(scope);
    if(!record)return res.status(404).json({message:'Photo à envoyer.'});
    return res.json({key:scope.key,state:'ready'});
  }catch(error){
    if(error.status)return res.status(error.status).json({message:error.message,code:error.code});
    console.error('[staged-photos] request failed:',error?.message);return res.status(503).json({message:'Service photo temporairement indisponible.'});
  }
};
export const getStagedPhotoStatus=controller('status');
export const uploadStagedPhoto=controller('upload');
