/**
 * The current Tomato Live backend does not expose GET /api/restaurants or GET /api/restaurants/:id.
 * This service documents the gap honestly instead of returning fake restaurant data.
 */
export const restaurantService = {
  isListEndpointAvailable: false,
  unavailableReason:
    'The existing backend does not expose a restaurant listing endpoint (GET /api/restaurants). Enter a real Restaurant ID from MongoDB Atlas or the evaluation endpoint to place orders.',
};
