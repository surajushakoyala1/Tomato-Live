import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { dispatchService as defaultDispatchService } from './dispatch.service.js';

export function createDispatchController(service = defaultDispatchService) {
  const getOffers = asyncHandler(async (req, res) => {
    const riderId = req.params.id;
    if (String(req.user.id) !== String(riderId)) {
      throw ApiError.forbidden('You can only view your own offers', 'FORBIDDEN');
    }

    const result = await service.getPendingOffersForRider({ riderId });
    return res.status(200).json(result);
  });

  const acceptOffer = asyncHandler(async (req, res) => {
    const { id: riderId, offerId } = req.params;
    if (String(req.user.id) !== String(riderId)) {
      throw ApiError.forbidden('You can only accept offers assigned to you', 'FORBIDDEN');
    }

    const result = await service.acceptOffer({ riderId, offerId });
    return res.status(200).json(result);
  });

  const rejectOffer = asyncHandler(async (req, res) => {
    const { id: riderId, offerId } = req.params;
    if (String(req.user.id) !== String(riderId)) {
      throw ApiError.forbidden('You can only reject offers assigned to you', 'FORBIDDEN');
    }

    const result = await service.rejectOffer({ riderId, offerId });
    return res.status(200).json(result);
  });

  return {
    getOffers,
    acceptOffer,
    rejectOffer,
  };
}
