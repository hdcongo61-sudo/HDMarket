import { describe, expect, it } from 'vitest';
import { resolveNotificationClickUrl } from './pushService.js';

const ORDER_ID = '507f1f77bcf86cd799439011';

describe('push order notification links', () => {
  it('repairs a legacy buyer order URL', () => {
    expect(resolveNotificationClickUrl({
      notification: {
        type: 'payment_validated',
        deepLink: `/orders/${ORDER_ID}`,
        metadata: { orderId: ORDER_ID }
      },
      orderId: ORDER_ID,
      productId: '',
      shopId: '',
      recipientUser: { role: 'user', accountType: 'individual' }
    })).toBe(`/orders/detail/${ORDER_ID}`);
  });

  it('repairs a legacy seller order URL using the seller route', () => {
    expect(resolveNotificationClickUrl({
      notification: {
        type: 'payment_validated',
        deepLink: `/orders/${ORDER_ID}`,
        metadata: { orderId: ORDER_ID }
      },
      orderId: ORDER_ID,
      productId: '',
      shopId: '',
      recipientUser: { role: 'seller', accountType: 'shop' }
    })).toBe(`/seller/orders/detail/${ORDER_ID}`);
  });
});

describe('notification destinations', () => {
  const productId = '123456789012345678901234';
  const questionId = 'abcdef123456789012345678';
  it.each(['product_question_asked', 'product_question_answered'])('targets the thread for %s', type => {
    const notification = { type, metadata: { productId, questionId }, deepLink: '/product/' + productId };
    const expected = '/product/' + productId + '?tab=questions&questionId=' + questionId + '#questions';
    expect(resolveNotificationClickUrl({ notification, productId })).toBe(expected);
    delete notification.metadata.questionId;
    expect(resolveNotificationClickUrl({ notification, productId })).toBe('/product/' + productId + '?tab=questions#questions');
  });

  it('opens the conversation even when the supplied link goes to the order', () => {
    const notification = { type: 'order_message', metadata: { conversationId: ORDER_ID }, deepLink: '/orders' };
    expect(resolveNotificationClickUrl({ notification, productId })).toBe('/orders/messages?conversationId=' + ORDER_ID);
  });
});
