import { describe, expect, it } from 'vitest';
import { buildNotificationDedupeKey } from '../services/notificationTemplateService.js';
import { resolveNotificationTarget } from './notificationTargets.js';

const productId = '123456789012345678901234';
const id = 'abcdef123456789012345678';

describe('notification record IDs', () => {
  it('preserves the parent product and the specific question', () => {
    const target = resolveNotificationTarget({
      type: 'product_question_asked', productId, metadata: { questionId: id }
    });
    expect(target).toMatchObject({
      entityType: 'product', entityId: productId, metadata: { productId, questionId: id }
    });
  });
  it('preserves conversation identity alongside its order', () => {
    const target = resolveNotificationTarget({
      type: 'order_message', entityType: 'conversation', entityId: id, metadata: { orderId: productId }
    });
    expect(target.metadata).toMatchObject({ conversationId: id, orderId: productId });
  });
  it('does not invent a record for an announcement', () => {
    expect(resolveNotificationTarget({ type: 'admin_broadcast' }).entityId).toBe('');
  });
  it.each(['questionId', 'answerId', 'commentId', 'reviewId', 'ratingId', 'followerId'])(
    'keeps different records separate by %s while deduplicating retries', field => {
      const key = value => buildNotificationDedupeKey({
        userId: id, type: 'example', entityId: productId, metadata: { [field]: value }
      });
      expect(key(id)).not.toEqual(key(productId));
      expect(key(id)).toContain(id + ':example:entity:' + id);
    });
});
