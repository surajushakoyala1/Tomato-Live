export function classifyOffersViewState({ isLoading, isError, data }) {
  if (isLoading) {
    return { kind: 'loading', offers: [] };
  }
  if (isError) {
    return { kind: 'error', offers: [] };
  }
  const offers = Array.isArray(data?.offers) ? data.offers : [];
  if (offers.length === 0) {
    return { kind: 'empty', offers: [] };
  }
  return { kind: 'list', offers };
}

export function getOfferActionErrorMessage(code, fallbackMessage) {
  if (code === 'OFFER_EXPIRED') {
    return 'Offer expired before acceptance (HTTP 409).';
  }
  if (code === 'RIDER_AT_CAPACITY') {
    return 'You are currently at maximum delivery capacity.';
  }
  return fallbackMessage || 'Unable to process offer action.';
}
