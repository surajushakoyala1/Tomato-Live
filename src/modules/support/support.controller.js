import { asyncHandler } from '../../utils/asyncHandler.js';
import { supportService as defaultSupportService } from './support.service.js';

export function createSupportController(service = defaultSupportService) {
  const ask = asyncHandler(async (req, res) => {
    const result = await service.askSupport({
      question: req.body.question,
      orderId: req.body.orderId,
      user: req.user,
    });

    return res.status(200).json(result);
  });

  return {
    ask,
  };
}
