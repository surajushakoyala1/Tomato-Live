import { useCallback, useEffect, useState } from 'react';
import { addSessionOrderId, getSessionOrderIds, removeSessionOrderId } from '../utils/storage';
import { useAuth } from './useAuth';

export function useSessionOrders() {
  const { user } = useAuth();
  const userId = user?.id;
  const [orderIds, setOrderIds] = useState(() => getSessionOrderIds(userId));

  useEffect(() => {
    setOrderIds(getSessionOrderIds(userId));
  }, [userId]);

  const addOrder = useCallback(
    (orderId) => {
      if (!userId || !orderId) return;
      addSessionOrderId(userId, orderId);
      setOrderIds(getSessionOrderIds(userId));
    },
    [userId]
  );

  const removeOrder = useCallback(
    (orderId) => {
      if (!userId || !orderId) return;
      removeSessionOrderId(userId, orderId);
      setOrderIds(getSessionOrderIds(userId));
    },
    [userId]
  );

  return { orderIds, addOrder, removeOrder };
}
