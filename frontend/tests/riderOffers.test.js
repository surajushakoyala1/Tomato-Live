import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyOffersViewState,
  getOfferActionErrorMessage,
} from '../src/utils/riderOffers.js';

test('classifyOffersViewState distinguishes loading, error, empty array, and populated offers', () => {
  assert.deepEqual(classifyOffersViewState({ isLoading: true, isError: false, data: undefined }), {
    kind: 'loading',
    offers: [],
  });

  assert.deepEqual(classifyOffersViewState({ isLoading: false, isError: true, data: undefined }), {
    kind: 'error',
    offers: [],
  });

  // Empty { offers: [] } is a healthy empty state, never an error or missing endpoint.
  assert.deepEqual(
    classifyOffersViewState({ isLoading: false, isError: false, data: { offers: [] } }),
    { kind: 'empty', offers: [] }
  );

  const sample = [{ offer_id: 'off_1', order_id: 'ord_1' }];
  assert.deepEqual(
    classifyOffersViewState({ isLoading: false, isError: false, data: { offers: sample } }),
    { kind: 'list', offers: sample }
  );
});

test('getOfferActionErrorMessage maps OFFER_EXPIRED and RIDER_AT_CAPACITY clearly', () => {
  assert.equal(
    getOfferActionErrorMessage('OFFER_EXPIRED', 'Offer has expired'),
    'Offer expired before acceptance (HTTP 409).'
  );
  assert.equal(
    getOfferActionErrorMessage('RIDER_AT_CAPACITY', 'At capacity'),
    'You are currently at maximum delivery capacity.'
  );
  assert.equal(getOfferActionErrorMessage(null, 'Network down'), 'Network down');
});
