import asyncHandler from 'express-async-handler';
import { getWorkQueueContext, summarizeWorkQueues, normalizeWorkQueuePage, listWorkQueue } from '../services/adminWorkQueueService.js';

export const getAdminWorkQueue = asyncHandler(async (req,res)=>{
  const {scope,sources,now}=await getWorkQueueContext(req);
  res.set('Cache-Control','private, no-store');
  res.json(await summarizeWorkQueues(sources,scope,now));
});

export const getAdminWorkQueueItems = asyncHandler(async (req,res)=>{
  const query=normalizeWorkQueuePage(req.query);
  const {scope,sources}=await getWorkQueueContext(req);
  res.set('Cache-Control','private, no-store');
  res.json(await listWorkQueue(sources,scope,query));
});
