import { asyncHandler } from '../../utils/asyncHandler.js';
import { evalService as defaultEvalService } from './eval.service.js';

export function createEvalController(service = defaultEvalService) {
  const createActors = asyncHandler(async (req, res) => {
    const result = await service.createActors(req.body);
    return res.status(200).json(result);
  });

  return {
    createActors,
  };
}
