import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import User from './userModel.js';
import Product from './productModel.js';
import Bundle from './bundleModel.js';

it('rejects duplicate products in a bundle and normalizes distinct IDs', async () => {
  const first = new mongoose.Types.ObjectId();
  const second = new mongoose.Types.ObjectId();
  const bundle = new Bundle({ sellerId: first, productIds: [first, first] });
  await expect(bundle.validate()).rejects.toThrow(/au moins 2 produits/);
  bundle.productIds = [second, first, first];
  await bundle.validate();
  expect(bundle.productIdsKey).toBe([String(first), String(second)].sort().join(','));
});

const uri = process.env.MODEL_TEST_MONGO_URI;
describe.skipIf(!uri)('account and product persistence', () => {
  beforeAll(async () => {
    if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/hdmarket_model_test_[a-z0-9_]+$/i.test(uri)) {
      throw new Error('Use a disposable local model test database');
    }
    await mongoose.connect(uri, { autoIndex: false });
  });
  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it('runs account and listing hooks during real writes without rehashing an unchanged password', async () => {
    const password = 'SyntheticTestOnly123';
    const user = await User.create({ name: 'Test Buyer', phone: '+242060000001', email: 'BUYER@example.test', password });
    expect(user.email).toBe('buyer@example.test');
    expect(user.slug).toBeTruthy();
    expect(user.referralCode).toHaveLength(6);
    expect(user.password).not.toBe(password);
    expect(await user.matchPassword(password)).toBe(true);
    const hash = user.password;
    user.name = 'Test Seller';
    await user.save();
    expect((await User.findById(user._id)).password).toBe(hash);
    const product = await Product.create({
      title: 'Test chair', description: 'Sample listing', category: 'home',
      price: 10000, user: user._id, status: 'approved'
    });
    const saved = await Product.findById(product._id);
    expect(saved.slug).toBeTruthy();
    expect(saved.confirmationNumber).toBeTruthy();
    expect(saved.socialCode).toBeTruthy();
    expect(saved.validationDate).toBeInstanceOf(Date);
  });
});
