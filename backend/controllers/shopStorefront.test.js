import { afterEach, expect, it, vi } from 'vitest';
import { setShopFeatured, setShopIntroVideo, upsertShopReview } from './shopController.js';
import ShopReview from '../models/shopReviewModel.js';
import * as cloud from '../utils/cloudinaryUploader.js';
import * as slugs from '../utils/shopSlugUtils.js';
import Product from '../models/productModel.js';
import ProductVideo from '../models/productVideoModel.js';
import User from '../models/userModel.js';

const user = { id: 'a'.repeat(24), accountType: 'shop' };
const id = 'b'.repeat(24);
const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn(), sendStatus: vi.fn() });
afterEach(() => vi.restoreAllMocks());

it('only features approved products owned by the signed-in shop', async () => {
  const write = vi.spyOn(Product, 'findOneAndUpdate').mockReturnValue({ select: async () => null });
  const res = response();
  await setShopFeatured({ user, params: { id }, body: { featured: true } }, res, error => { throw error; });
  expect(write.mock.calls[0][0]).toEqual({ _id: id, user: user.id, status: 'approved' });
  expect(res.status).toHaveBeenCalledWith(404);
});

it('rejects a video outside the shop’s approved videos', async () => {
  const lookup = vi.spyOn(ProductVideo, 'exists').mockResolvedValue(null);
  const save = vi.spyOn(User, 'updateOne').mockResolvedValue({});
  const res = response();
  await setShopIntroVideo({ user, body: { videoId: id } }, res, error => { throw error; });
  expect(lookup).toHaveBeenCalledWith({ _id: id, seller: user.id, status: 'approved' });
  expect(save).not.toHaveBeenCalled();
  expect(res.status).toHaveBeenCalledWith(400);
});

it('allows the seller to remove an intro', async () => {
  const save = vi.spyOn(User, 'updateOne').mockResolvedValue({});
  await setShopIntroVideo({ user, body: { videoId: null } }, response(), error => { throw error; });
  expect(save).toHaveBeenCalledWith({ _id: user.id, accountType: 'shop' }, { $set: { shopIntroVideo: null } });
});

it.each(['photo', 'video'])('replaces a review %s only after saving and keeps storage IDs private', async field => {
  vi.spyOn(slugs, 'ensureShopSlug').mockResolvedValue('shop');
  vi.spyOn(User, 'findOne').mockReturnValue({
    select: async () => ({ _id: { equals: () => false }, slug: 'shop', accountType: 'shop' })
  });
  const review = {
    rating: 3, media: { publicId: 'old', kind: 'image' },
    save: vi.fn(), populate: vi.fn(), toObject() { return this; }
  };
  vi.spyOn(ShopReview, 'findOne').mockResolvedValue(review);
  vi.spyOn(cloud, 'uploadToCloudinary').mockResolvedValue({ public_id: 'new', secure_url: 'https://example.com/test' });
  const remove = vi.spyOn(cloud, 'destroyCloudinaryAsset').mockResolvedValue({});
  const res = response();
  await upsertShopReview({
    user, params: { id }, body: { rating: 5 },
    files: { [field]: [{ fieldname: field, buffer: Buffer.from('fixture') }] }
  }, res, error => { throw error; });
  expect(remove).toHaveBeenCalledWith('old', { resourceType: 'image' });
  expect(review.save.mock.invocationCallOrder[0]).toBeLessThan(remove.mock.invocationCallOrder[0]);
  expect(res.json.mock.calls[0][0].media).toEqual({ kind: field === 'photo' ? 'image' : 'video', url: 'https://example.com/test' });
});
